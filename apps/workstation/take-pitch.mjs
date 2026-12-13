// One pitched source at a time. Work in Hz until the roll projects to its own
// pitch coordinates. A gap is unvoiced audio, never a zero-Hz note.
export const hopSeconds = .015;
export const maxTakeSeconds = 120;

export function detector(rate) {
  const step = Math.max(1, Math.floor(rate / 9000)), fs = rate / step;
  const lag = Math.ceil(fs / 55), size = 2 * lag * step;
  const wave = new Float64Array(2 * lag), diff = new Float64Array(lag + 1);
  function read(samples, offset = 0) {
    if (offset < 0 || offset + size > samples.length) return null;
    let sum = 0, energy = 0;
    for (let i = 0; i < wave.length; i++) {
      let a = 0;
      for (let k = 0; k < step; k++) a += samples[offset++];
      wave[i] = a / step;
      sum += wave[i];
      energy += wave[i] ** 2;
    }
    if (energy / wave.length - (sum / wave.length) ** 2 < .000004) return null;
    // YIN cumulative mean normalized difference. First confident minimum
    // prevents a multiple of the period from winning on a pure tone.
    let total = 0;
    diff[0] = 1;
    for (let t = 1; t <= lag; t++) {
      let d = 0;
      for (let i = 0; i < lag; i++) d += (wave[i] - wave[i + t]) ** 2;
      total += d;
      diff[t] = total ? d * t / total : 1;
      if (t < 3 || diff[t - 1] > .17 || diff[t] < diff[t - 1]) continue;
      // Refine in the original waveform, including high notes with few
      // decimated samples per cycle.
      const center = (t - 1) * step;
      const error = n => {
        let v = 0;
        const start = offset - size;
        for (let i = start; i < start + size / 2; i += step)
          v += (samples[i] - samples[i+n]) ** 2;
        return v;
      };
      let n = center, best = error(center);
      for (let j = center - step; j <= Math.min(center + step, size / 2 - 1); j++) {
        const value = error(j);
        if (value < best) { n = j; best = value; }
      }
      const left = error(n-1), right = error(n+1);
      const fraction = .5 * (left-right) / (left+right-2*best || 1);
      const hz = rate / (n + Math.max(-.5, Math.min(.5, fraction)));
      return hz >= 55 && hz <= 1500 ? hz : null;
    }
    return null;
  }
  return {size, read, hop:Math.round(rate * hopSeconds)};
}

export function analyse(samples, rate) {
  const d = detector(rate), result = [];
  for (let i=0; i+d.size<=samples.length; i+=d.hop)
    result.push({time:(i+d.size/2)/rate, hz:d.read(samples,i)});
  return result;
}

const distance = (a,b)=>Math.abs(1200*Math.log2(a/b));

// Causal display filter. Confirm large excursions before moving, coast across
// very short dropouts, then reacquire from scratch after a genuine breath.
export function pitchFollower() {
  let pitch=null, previous=null, voicedAt=-Infinity, time=null;
  return (hz,now)=>{
    const dt=time===null?hopSeconds:Math.max(0,now-time);
    time=now;
    if (now-voicedAt>.075) { pitch=null;previous=null; }
    if (!hz) return pitch;
    voicedAt=now;
    const confirmed=previous && distance(hz,previous)<100;
    previous=hz;
    if (pitch===null || distance(hz,pitch)>100) {
      if (confirmed) pitch=hz;
      return pitch;
    }
    const cents=distance(hz,pitch);
    // Damp sustained notes more strongly than intentional slides.
    const tau=.014+.051/(1+(cents/18)**2);
    pitch*=Math.pow(hz/pitch,1-Math.exp(-dt/tau));
    return pitch;
  };
}

// Centred smoothing keeps recorded events at the original timestamps.
// Never smooth through a rest or average across a distinct note change.
export function refineTrace(points) {
  const clean=points.map(({hz},i)=>{
    if (!hz) return null;
    const a=points[i-1]?.hz,b=points[i+1]?.hz;
    if (!a||!b||distance(a,b)>65) return hz;
    return Math.min(Math.max(a,b),Math.max(Math.min(a,b),hz));
  });
  return points.map(({time,hz},i)=>{
    if (!hz) return {time,hz};
    const center=clean[i];
    let offset=0, weight=3;
    for (const dir of [-1,1]) for (let n=1;n<=2;n++) {
      const next=clean[i+n*dir];
      if (!next || distance(next,center)>45) break;
      offset+=(3-n)*Math.log2(next/center);
      weight+=3-n;
    }
    return {time,hz:center*2**(offset/weight)};
  });
}

export function stableTarget(hz,target,last) {
  if (!target || !last || target===last) return target;
  const margin=Math.min(12,distance(last,target)*.3);
  return distance(hz,last)<distance(hz,target)+margin ? last : target;
}

// Keep the previous key near a boundary to prevent vibrato causing rapid
// switches in dense scales. Large jumps and gaps acquire a fresh target.
export function corrections(points, nearest, strength, trace=points) {
  let last = null;
  return points.map(({time,hz},i) => {
    const measured=trace[i].hz;
    const target = measured && stableTarget(measured,nearest(measured),last);
    last = target;
    return {time,hz:target ? hz * (target/hz) ** strength : hz};
  });
}

// Pitch-synchronous overlap/add. Advance synthesis centres by the target
// period; move each input window by whole source cycles. Attacks, breath
// and other unvoiced intervals pass through, with short edge crossfades.
export function retune(samples, rate, points, tuned) {
  const out = new Float32Array(samples), hop = Math.round(rate * hopSeconds);
  for (let i=0; i<points.length;) {
    if (!points[i].hz || !tuned[i].hz) { i++; continue; }
    const first = i++;
    while (i<points.length && points[i].hz && tuned[i].hz &&
      Math.abs(Math.log2(points[i].hz / points[i-1].hz)) < .25) i++;
    const start = first ? Math.round(points[first].time*rate-hop/2) : 0;
    const end = i<points.length ? Math.round(points[i].time*rate-hop/2) : samples.length;
    const signal = new Float32Array(end-start), weight = new Float32Array(end-start);
    let shift = 0;
    for (let pos=start; pos<end;) {
      const at = Math.min(i-1, Math.max(first, (pos-points[0].time*rate)/hop));
      const j = Math.floor(at), k = Math.min(i-1,j+1), f = at-j;
      const period = rate / (points[j].hz*(1-f)+points[k].hz*f);
      const output = rate / (tuned[j].hz*(1-f)+tuned[k].hz*f);
      const radius = Math.ceil(Math.max(period,output));
      const center = Math.round(pos), delta = Math.round(shift * period);
      for (let n=Math.max(start,center-radius); n<Math.min(end,center+radius); n++) {
        const source = n+delta;
        if (source<start || source>=end) continue;
        const w = .5 + .5*Math.cos(Math.PI*(n-center)/radius);
        signal[n-start] += samples[source]*w;
        weight[n-start] += w;
      }
      // Fractional residual after moving to the next aligned source pulse.
      shift += 1-output/period;
      shift -= Math.round(shift);
      pos += output;
    }
    for (let n=start; n<end; n++) {
      const w = weight[n-start];
      if (w<.01) continue;
      const mix = Math.min(1,(n-start)/(rate*.008),(end-n)/(rate*.008));
      out[n] += mix*(signal[n-start]/w - samples[n]);
    }
  }
  return out;
}
