// Request the music category before XenSound creates or resumes its context.
// A user can press Play without ever going through Turn on sound.
export function requestPlayback(){
  try{if(navigator.audioSession)navigator.audioSession.type='playback';}catch{}
}

// XenCore schedules 250 ms ahead. A hidden page's regular timers can be a
// second apart. While hidden, also drive the same pump from the audio clock.
// Tap the existing mix with no output, so this cannot alter the sound.
const clockSource=`
registerProcessor('studio-clock',class extends AudioWorkletProcessor {
  constructor(){super();this.next=0;this.port.onmessage=()=>{this.done=true;};}
  process(){
    if(this.done)return false;
    if(currentTime>=this.next){
      this.next=currentTime+0.04;
      this.port.postMessage(0);
    }
    return true;
  }
});`;

export function playbackTimer(audio){
  const modules=new WeakMap();
  let pending,clock,revision=0;
  function clearTimer(ticket){
    clearTimeout(ticket.id);
    if(pending===ticket)pending=null;
  }
  function tick(ticket){
    if(!ticket||ticket!==pending)return;
    clearTimer(ticket);
    ticket.run();
  }
  function setTimer(run,ms){
    const ticket={run};
    // Keep a fallback if the worklet is unavailable or the context is interrupted.
    ticket.id=setTimeout(()=>tick(ticket),clock?150:ms);
    pending=ticket;
    return ticket;
  }
  function detach(){
    ++revision;
    if(!clock)return;
    const {node,input}=clock;
    clock=null;
    node.port.onmessage=null;
    node.port.postMessage('stop');
    node.port.close();
    input.disconnect(node);
  }
  async function prepare(){
    const mix=audio.getMixInput();
    if(!mix?.context.audioWorklet||clock)return;
    const {context,node:input}=mix,id=++revision;
    try{
      if(!modules.has(context)){
        const url='data:text/javascript;charset=utf-8,'+encodeURIComponent(clockSource);
        modules.set(context,context.audioWorklet.addModule(url));
      }
      await modules.get(context);
      // Load the module during Play, before a phone can suspend page loads.
      if(id!==revision||!document.hidden)return;
      const node=new AudioWorkletNode(context,'studio-clock',{numberOfOutputs:0});
      input.connect(node);
      clock={node,input};
      node.port.onmessage=()=>{if(clock?.node===node)tick(pending);};
    }catch{ /* The ordinary transport timer still runs. */ }
  }
  function sync(playing){
    if(!playing||!document.hidden)detach();
    if(playing)void prepare();
  }
  return {setTimer,clearTimer,sync,visibilityChanged(playing){
    sync(playing);
    // Don't wait for a timer already throttled before the visibility change.
    if(playing)tick(pending);
  }};
}

// Own remote controls only for a project the user has started. In particular,
// an old lock-screen Play action must never start a newly opened project.
export function projectMediaSession({play,pause,stop}){
  let owned=false;
  function action(name,handler){
    try{navigator.mediaSession.setActionHandler(name,handler);}catch{}
  }
  return function update({state,reason},recording){
    const session=navigator.mediaSession;
    if(!session)return;
    if(state==='starting'&&!recording&&!owned){
      owned=true;
      action('play',play);
      action('pause',pause);
      action('stop',stop);
      try{session.metadata=new MediaMetadata({title:'XenStudio'});}catch{}
    }
    if(!owned)return;
    const paused=reason==='paused'||reason==='interrupted';
    const active=state==='starting'||state==='playing';
    if(recording||(!active&&!paused)){
      owned=false;
      for(const name of ['play','pause','stop'])action(name,null);
      try{session.metadata=null;}catch{}
    }
    try{session.playbackState=!owned?'none':paused?'paused':'playing';}catch{}
  };
}
