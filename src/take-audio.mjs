// Capture mono PCM on Xen Audio's clock. Only silence leaves the processor.
// Batching avoids doing pitch analysis or UI work on the audio thread.
const moduleSource = `
class Capture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.samples = new Float32Array(512);
    this.offset = 0;
    this.port.onmessage = () => { this.closed = true; };
  }
  process(inputs) {
    if (this.closed) return false;
    const channel = inputs[0][0];
    if (channel) for (let i=0;i<channel.length;i++) {
      if (!this.offset) this.frame = currentFrame+i;
      this.samples[this.offset++] = channel[i];
      if (this.offset===this.samples.length) {
        this.port.postMessage({frame:this.frame,samples:this.samples});
        this.offset = 0;
      }
    }
    return true;
  }
}
registerProcessor('xen-mic',Capture);`;
const modules = new WeakMap();

export async function capture(context, stream, receive, ended) {
  if (!context.audioWorklet) throw Error('Microphone capture requires AudioWorklet on HTTPS or localhost.');
  if (!modules.has(context)) {
    const url = 'data:text/javascript;charset=utf-8,'+encodeURIComponent(moduleSource);
    modules.set(context,context.audioWorklet.addModule(url)
      .catch(e=>{modules.delete(context);throw e;}));
  }
  await modules.get(context);
  const input = context.createMediaStreamSource(stream);
  const tap = new AudioWorkletNode(context,'xen-mic',{channelCount:1,channelCountMode:'explicit'});
  const track = stream.getAudioTracks()[0];
  const close = () => {
    input.disconnect(); tap.disconnect();
    tap.port.onmessage = null; tap.port.postMessage('stop'); tap.port.close();
    tap.onprocessorerror = null;
    track.removeEventListener('ended',ended);
  };
  try {
    tap.port.onmessage = e=>receive(e.data);
    tap.onprocessorerror = ended;
    track.addEventListener('ended',ended);
    input.connect(tap).connect(context.destination);
    if (track.readyState!=='live') throw Error('Microphone disconnected.');
    return close;
  } catch(e) { close(); throw e; }
}

export function takeEnd(takes) {
  return takes.reduce((end,t)=>Math.max(end,t.start+t.samples.length/t.rate),0);
}

export function playTakes({context,node},takes,anchor,from,trackMix) {
  const route = trackMix?.open();
  const sources = [];
  const release = () => {
    route?.close();
    for (const src of sources) { src.stop(); src.disconnect(); }
  };
  try {
    for (const t of takes) {
      const offset = Math.max(0,from-t.start);
      if (offset>=t.samples.length/t.rate) continue;
      const buffer = context.createBuffer(1,t.samples.length,t.rate);
      buffer.copyToChannel(t.samples,0);
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(route ? route.input(t.track,node) : node);
      source.start(anchor+Math.max(0,t.start-from),offset);
      sources.push(source);
    }
    return release;
  } catch(e) { release(); throw e; }
}

export function monoWav(samples,rate) {
  const bytes = new Uint8Array(44+samples.length*2), view = new DataView(bytes.buffer);
  const label = (i,v)=>bytes.set(new TextEncoder().encode(v),i);
  const u32 = (i,v)=>view.setUint32(i,v,true), u16 = (i,v)=>view.setUint16(i,v,true);
  label(0,'RIFF'); u32(4,bytes.length-8); label(8,'WAVEfmt '); u32(16,16);
  u16(20,1); u16(22,1); u32(24,rate); u32(28,rate*2); u16(32,2); u16(34,16);
  label(36,'data'); u32(40,samples.length*2);
  for (let i=0;i<samples.length;i++)
    view.setInt16(44+i*2,Math.round(Math.max(-1,Math.min(1,samples[i]))*32767),true);
  return bytes;
}
