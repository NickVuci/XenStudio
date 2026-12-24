// Keep the transport authoritative. Smooth short bursts of audio-clock quantization
// only while drawing, never while scheduling, pausing, recording or seeking.
export function createPlayheadClock(){
  let last, shown, changedAt, sampledAt, moving;
  function reset(start){
    last=shown=start;
    changedAt=sampledAt=undefined;
    moving=false;
  }
  function read({position,duration},now,loop,advanceMs=0){
    const dt=(now-sampledAt)/1000;
    sampledAt=now;
    const wrap=position<last;
    if(position!==last){moving=true;changedAt=now;}
    last=position;
    if(!moving||!duration)return position;
    const predicted=shown+dt;
    // Re-anchor on wraps, long frames, large corrections and the end of a song.
    // Never coast more than 20 ms beyond a stationary output clock.
    if(!wrap && position<duration && (!loop||predicted<duration) && dt>0 && dt<.05 &&
       Math.abs(predicted-position)<=.04 && now-changedAt<40){
      shown=Math.max(shown,Math.min(position+.020,predicted+.25*(position-predicted)));
    }else if(wrap||position>=shown)shown=position;
    const display=shown+advanceMs/1000;
    return loop?display%duration:Math.min(duration,display);
  }
  return {reset,read};
}
