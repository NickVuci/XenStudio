// Exact transformation drafts: no mutation, no projection-derived knots.
import * as m from '../../packages/xen-math/index.mjs';
import * as music from '../../packages/xen-music/index.mjs';
import {parseTonalInterval,exactIntervalLabel} from './tonal-reference.mjs';
import {nativeEventId} from './native-canvas-edit.mjs';
import {describeEventPreview} from './event-identity.mjs';
const freeze=Object.freeze;
function fail(message){throw RangeError('Pitch transformation: '+message);}
function signed(s,min,max){if(typeof s!=='string'||!/^[-]?(0|[1-9]\d*)$/.test(s)||s.length>12)fail('Expected signed integer.');const n=Number(s);if(!Number.isSafeInteger(n)||n<min||n>max)fail('Integer out of range.');return n;}
export function exactDivisionShift(period,divisions,steps){
 return m.withRationalDocumentBudget(()=>m.withSymbolicDocumentBudget(()=>{
  const p=parseTonalInterval(period),n=signed(divisions,1,512),k=signed(steps,-1000000,1000000);
  if(m.compareIntervalValues(p,parseTonalInterval('1/1'))<=0)fail('Period must exceed unison.');
  return m.powerIntervalValue(p,m.BigRational.from(BigInt(k),BigInt(n)));
 }));
}
function numeric(s){if(typeof s!=='string'||s.length>128||!/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?$/.test(s.trim()))fail('Enter finite numerical cents.');const n=Number(s);if(!Number.isFinite(n)||n===0&&/[1-9]/.test(s.split(/[eE]/)[0]))fail('Numerical value is not representable.');return n;}
export function transformationCommand(snapshot,ids,draft){
 const selected=new Set(ids),events=snapshot.value.project.events.filter(e=>selected.has(nativeEventId(e)));
 if(!ids.length||selected.size!==ids.length||events.length!==ids.length)fail('Select existing events.');
 const bound=events.filter(music.isPitchAnchoredContour),degrees=bound.filter(e=>e.pitchAnchor.kind==='degree');
 let command,label,warning='';
 if(draft.kind==='interval'||draft.kind==='ed'){
  const interval=draft.kind==='interval'?m.withRationalDocumentBudget(()=>m.withSymbolicDocumentBudget(()=>parseTonalInterval(draft.interval))):exactDivisionShift(draft.period,draft.divisions,draft.steps);
  if(interval.terms.length&&degrees.length&&draft.convert!==true)fail('Confirm explicit degree-to-interval conversion.');
  command={kind:'transpose',ids:[...ids],interval,degreePolicy:draft.convert===true?'to-interval':'reject'};
  label='Exact transpose · '+exactIntervalLabel(interval);
  if(interval.terms.length&&degrees.length)warning=degrees.length+' qualified degree identities will become exact intervals on their existing stable roots. Absolute events remain absolute.';
 }else if(draft.kind==='convert'){
  if(!degrees.length)fail('No qualified degree identities selected.');
  if(draft.convert!==true)fail('Confirm explicit degree-to-interval conversion.');
  command={kind:'convert-degrees',ids:[...ids],confirmed:true};label='Convert degree identities to exact intervals';warning=degrees.length+' degree identities change to exact intervals on their existing stable roots; all sound, displacement and native timing preserved.';
 }else if(draft.kind==='cents'){
  command={kind:'move',ids:[...ids],deltaCents:numeric(draft.cents)};label='Translate pitch numerically';warning='Preserves identity and contour; bound displacement changes.';
 }else if(draft.kind==='quantize'){
  const knotIndex=signed(draft.knotIndex,0,16383);
  if(!selected.has(draft.eventId))fail('Choose a native knot of a selected event.');
  if(snapshot.settings.snapSource==='off')fail('Turn on tonal pitch snapping first.');
  command={kind:'quantize-pitch',ids:[...ids],anchor:{eventId:draft.eventId,knotIndex}};label='Quantize group by native knot';warning='One common numerical shift; relative pitch geometry and identities retained.';
 }else if(draft.kind==='retune'){
  if(bound.length&&draft.detach!==true)fail('Confirm detach before shape-changing retune.');
  if(snapshot.settings.snapSource==='off')fail('Turn on tonal pitch snapping first.');
  command={kind:'retune-knots',ids:[...ids],detach:draft.detach===true};label='Retune each native knot';warning='Shape may change independently at each knot. '+(bound.length?bound.length+' bound events become absolute.':'All selected events remain absolute.');
 }else fail('Unknown operation.');
 return freeze({command:freeze(command),label,warning});
}
export function transformationReport(before,plan,ids){
 const old=new Map(before.value.project.events.map(e=>[nativeEventId(e),e])),next=new Map(plan.document.project.events.map(e=>[nativeEventId(e),e])),context=before.value.project.context;
 return freeze(describeEventPreview(before,plan,ids).map(row=>{
  const a=music.realizeNativePitchContour(old.get(row.id),context),b=music.realizeNativePitchContour(next.get(row.id),context),ac=(a.anchor==='seconds'?a.event:a).pitchCurve,bc=(b.anchor==='seconds'?b.event:b).pitchCurve;
  let min=Infinity,max=-Infinity;for(let i=0;i<ac.length;i++){const d=bc[i].pitch-ac[i].pitch;min=Math.min(min,d);max=Math.max(max,d);}
  return freeze({...row,minShiftCents:min,maxShiftCents:max});
 }));
}
