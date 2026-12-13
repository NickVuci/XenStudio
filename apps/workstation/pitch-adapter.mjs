// Session-only view of a pitch reference collection: visible and target selections.
import {isPitchReferenceCollection,selectPitchReferenceMembers,projectPitchReferenceGuides} from '../../packages/xen-math/index.mjs';
const sessions=new WeakSet();
function selection(c,s){selectPitchReferenceMembers(c,s);return typeof s==='string'?s:Object.freeze(s.map(x=>Object.freeze({referenceId:x.referenceId,memberId:x.memberId})));}
export function createPitchAdapter(collection,{visible='all',targets='all',snapEnabled=false}={}){
 if(!isPitchReferenceCollection(collection)||typeof snapEnabled!=='boolean')throw new TypeError('Invalid pitch adapter.');
 const s=Object.freeze({collection,visible:selection(collection,visible),targets:selection(collection,targets),snapEnabled});sessions.add(s);return s;
}
function checked(s){if(!sessions.has(s))throw new TypeError('Expected validated pitch adapter.');return s;}
export function projectAdapterGuides(s,min,max,limit=128){
 checked(s);
 if(!Number.isFinite(min)||!Number.isFinite(max)||min>max||!Number.isSafeInteger(limit)||limit<1||limit>4096)throw new RangeError('Invalid pitch viewport.');
 try{return Object.freeze({guides:projectPitchReferenceGuides(s.collection,min,max,{selection:s.visible,maxGuides:limit}),dense:false});}
 catch(e){if(!/^Pitch projection: (guide|qualified member) count limit exceeded\.$/.test(e.message))throw e;return Object.freeze({guides:Object.freeze([]),dense:true});}
}
