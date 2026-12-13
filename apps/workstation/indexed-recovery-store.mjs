// IndexedDB compare-and-swap. Compare the complete stored wire value inside
// one readwrite transaction. A tombstone prevents generation reset on discard.
export const RECOVERY_DATABASE='xen-workstation-recovery',RECOVERY_STORE='working-copy',RECOVERY_SLOT='active';
export function openRecoveryDatabase({indexedDB=globalThis.indexedDB,name=RECOVERY_DATABASE}={}){
 return new Promise((resolve,reject)=>{
  if(!indexedDB){reject(new Error('IndexedDB unavailable.'));return;}
  let request;try{request=indexedDB.open(name,1);}catch(e){reject(e);return;}
  let settled=false;
  request.onupgradeneeded=()=>{if(!request.result.objectStoreNames.contains(RECOVERY_STORE))request.result.createObjectStore(RECOVERY_STORE);};
  request.onblocked=()=>{settled=true;reject(new Error('Recovery database upgrade blocked.'));};
  request.onerror=()=>{settled=true;reject(request.error);};
  request.onsuccess=()=>{const db=request.result;if(settled){db.close();return;}settled=true;
   db.onversionchange=()=>db.close();resolve(db);};
 });
}
export function createIndexedRecoveryStore(db,{slot=RECOVERY_SLOT}={}){
 function transaction(mode,operation){
  return new Promise((resolve,reject)=>{
   let tx;try{tx=db.transaction(RECOVERY_STORE,mode);}catch(e){reject(e);return;}
   let result,problem;
   tx.oncomplete=()=>resolve(result);
   tx.onabort=()=>reject(problem??tx.error??new Error('Recovery transaction aborted.'));
   tx.onerror=()=>{}; // Abort reports the actual failure; never resolve early.
   try{const store=tx.objectStore(RECOVERY_STORE),request=store.get(slot);
    request.onsuccess=()=>{try{result=operation(request.result===undefined?null:request.result,store);}catch(e){problem=e;tx.abort();}};
   }catch(e){problem=e;tx.abort();}
  });
 }
 function read(){return transaction('readonly',raw=>raw);}
 function compareAndSwap(expected,next){
  if(expected!==null&&typeof expected!=='string'||typeof next!=='string')return Promise.reject(new TypeError('Expected recovery wire strings.'));
  return transaction('readwrite',(raw,store)=>{
   if(raw!==expected)return false;
   store.put(next,slot);return true;
  });
 }
 return Object.freeze({read,compareAndSwap,close:()=>db.close()});
}
