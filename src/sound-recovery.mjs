// Check the existing output on return. Leave a running transport alone and never restart a paused one.
export function soundRecovery(audio, syncButton, schedule=setTimeout) {
  let pending=false, revision=0, needsTap=false;
  const current=()=>audio.getMixInput()?.context;
  function leave(){
    ++revision;
    pending=!!current();
  }
  function check(ctx){
    const id=++revision, time=ctx.currentTime;
    schedule(()=>{
      if(id!==revision||current()!==ctx)return;
      // Some interruptions leave a nominally running context with a frozen clock.
      if(ctx.state==='running'&&ctx.currentTime>time){
        needsTap=false;
      }else{
        needsTap=true;
        // XenSound rebuilds a closed graph synchronously on the next gesture.
        if(ctx.state!=='closed'){
          audio.stopAll();
          try{void ctx.close().catch(()=>{});}catch{}
        }
      }
      syncButton();
    },750);
  }
  function enter(){
    if(!pending)return;
    pending=false;
    const ctx=current();
    if(!ctx)return;
    if(ctx.state==='closed'){
      needsTap=true;
    }else{
      check(ctx);
      if(ctx.state!=='running'){
        needsTap=true;
        void audio.prepare({retryResume:true}).catch(()=>{});
      }
    }
    syncButton();
  }
  return {leave,enter,needsTap:()=>needsTap,
    started(){needsTap=false;const ctx=current();if(ctx)check(ctx);}};
}
