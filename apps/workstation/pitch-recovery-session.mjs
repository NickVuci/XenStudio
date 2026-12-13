// Orchestrate recovery with a revision-checked document session.
// IDB acknowledgment is deliberately AFTER document commit. A storage
// conflict cannot undo a valid in-memory restore or overwrite another tab.
export async function restorePitchRecovery(session,recovery,source,{discardDirty=false}={}){
 const token=session.beginLoad();
 let ticket,candidate,after;
 try{
  ticket=await recovery.read(source);
  if(ticket===null){session.cancelLoad(token);return Object.freeze({restored:false,acknowledged:false});}
  candidate=session.prepareValidatedLoad(token,ticket.value,{dirty:ticket.dirty});
  after=session.commitLoad(candidate,{discardDirty});
 }catch(e){session.cancelLoad(candidate??token);throw e;}
 let acknowledged=false,error=null;
 try{acknowledged=await recovery.acknowledge(ticket);}catch(e){error=e;}
 // If the host edited during asynchronous acknowledgment, queue the current
 // snapshot rather than the restored (now obsolete) candidate.
 const current=session.snapshot();
 if(acknowledged&&(current.revision!==after.revision||current.dirty!==after.dirty)){try{queuePitchRecovery(session,recovery);}catch(e){error=e;}}
 return Object.freeze({restored:true,acknowledged,snapshot:after,error});
}
export function queuePitchRecovery(session,recovery){
 const s=session.snapshot();recovery.queue(s.value,s.dirty);return s;
}
