import * as music from '../../packages/xen-music/index.mjs';
import {nativeEventId} from './native-canvas-edit.mjs';
import {nativeIdentityInfo} from './event-identity.mjs';
import {transformationCommand,transformationReport} from './pitch-transform.mjs';
import {el} from './identity-target.mjs';
const $=id=>document.getElementById(id),same=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
export function createTransformEditor(host,{onBegin,onCommit,onPreview,onError}){
 let ids=[],revision=-1,generation=-1,settings=-1,preview=null,selected=[];
 function notice(message,error=false){$('transform-error').textContent=message;$('transform-error').dataset.error=String(error);if(error)onError(message);}
 function cancel(message=''){const had=!!preview;if(preview)host.cancel(preview.plan);preview=null;$('transform-preview').hidden=true;$('transform-report').replaceChildren();if(had)onPreview(null);if(message)notice(message);}
 function knots(){
  const event=selected.find(e=>nativeEventId(e)===$('transform-event').value),k=$('transform-knot');k.replaceChildren();
  if(!event)return;
  const info=nativeIdentityInfo(event,host.snapshot().value.project.context);
  // Native index is selected explicitly; bound and absolute time domains
  // are never converted through the displayed seconds curve.
  for(const p of info.knots)k.append(el('option',(p.index+1)+' · '+p.offset+' '+(info.anchor==='beats'?'beats':'s')+' · '+p.hz.toFixed(4)+' Hz',{value:String(p.index)}));
  k.value=String(info.knotIndex??0);
 }
 function eventChoices(){
  const ev=$('transform-event'),prior=ev.value;ev.replaceChildren(...selected.map(e=>el('option',nativeEventId(e)+' · '+e.anchor,{value:nativeEventId(e)})));if(selected.some(e=>nativeEventId(e)===prior))ev.value=prior;knots();
 }
 function fields(){const kind=$('transform-kind').value;for(const n of $('transform-controls').querySelectorAll('[data-transform-kind]'))n.hidden=!n.dataset.transformKind.split(' ').includes(kind);}
 function sync(selection){
  const s=host.snapshot(),next=[...selection].sort(),changed=!same(ids,next)||s.revision!==revision||s.generation!==generation,settingChanged=s.settingsRevision!==settings;
  if(!changed&&!settingChanged)return;
  ids=next;revision=s.revision;generation=s.generation;settings=s.settingsRevision;
  if(preview)cancel('Preview stale; prepare again.');
  $('transform-source-state').textContent='Pitch snapping: '+(s.settings.snapSource==='tonal'?'on':'off')+' · '+s.settings.pitchTargets.length+' tonal targets';
  if(!changed)return;
  const set=new Set(ids);selected=s.value.project.events.filter(e=>set.has(nativeEventId(e)));
  $('transform-panel').hidden=!selected.length;
  $('transform-count').textContent=selected.length+' selected events · '+selected.filter(music.isPitchAnchoredContour).length+' bound';
  $('transform-convert').checked=false;$('transform-detach').checked=false;
  if($('transform-controls').open&&$('transform-kind').value==='quantize')eventChoices();fields();
 }
 function prepare(){
  cancel();try{
   onBegin();const before=host.snapshot();
   const draft={kind:$('transform-kind').value,interval:$('transform-interval').value.trim(),period:$('transform-period').value.trim(),divisions:$('transform-divisions').value.trim(),steps:$('transform-steps').value.trim(),cents:$('transform-cents').value.trim(),convert:$('transform-convert').checked,detach:$('transform-detach').checked,eventId:$('transform-event').value,knotIndex:$('transform-knot').value};
   const spec=transformationCommand(before,ids,draft),plan=host.prepare(spec.command);
   const report=transformationReport(before,plan,ids.slice(0,32));
   preview={plan,spec,ids:[...ids]};$('transform-preview').hidden=false;
   const guide=plan.details?.guide;
   $('transform-summary').textContent=spec.label+' · '+ids.length+' events. '+spec.warning+(guide?' · target '+(guide.hz??(2**(guide.pitch/1200))).toFixed(4)+' Hz · '+plan.details.deltaCents.toFixed(6)+' cents'+(guide.members?.length?' · '+guide.members.length+' nominal positions (no binding)':''):'')+(plan.document===before.value?' · No musical change.':'');
   const list=$('transform-report');list.replaceChildren();
   for(const r of report)list.append(el('p',r.id+' · '+r.before+' → '+r.after+' · '+r.minShiftCents.toFixed(6)+' to '+r.maxShiftCents.toFixed(6)+' cents · '+r.anchor+' · duration change '+r.durationDelta.toFixed(6)+' s'));
   if(ids.length>32)list.append(el('p','… '+(ids.length-32)+' additional events validated.'));
   const set=new Set(ids);onPreview(plan.realized.events.filter(e=>set.has(e.id)).slice(0,128));notice('');
  }catch(e){notice(e.message,true);}
 }
 $('transform-kind').addEventListener('change',()=>{cancel();fields();if($('transform-kind').value==='quantize')eventChoices();});
 $('transform-event').addEventListener('change',knots);
 $('transform-fields').addEventListener('input',()=>cancel());$('transform-fields').addEventListener('change',()=>cancel());
 $('transform-prepare').addEventListener('click',prepare);
 $('transform-cancel').addEventListener('click',()=>cancel('Preview cancelled.'));
 $('transform-apply').addEventListener('click',()=>{if(!preview)return;const p=preview;preview=null;$('transform-preview').hidden=true;onPreview(null);
  try{if(!same(ids,p.ids))throw RangeError('Selection changed.');onCommit(p.plan,p.spec.label);notice('Transformation applied.');}
  catch(e){host.cancel(p.plan);notice(e.message,true);}
 });
 $('transform-controls').addEventListener('toggle',()=>{if(!$('transform-controls').open)cancel();else if($('transform-kind').value==='quantize')eventChoices();});
 $('transform-controls').addEventListener('keydown',e=>{if(e.key==='Escape'&&preview){e.stopPropagation();e.preventDefault();cancel('Preview cancelled.');$('transform-prepare').focus();}});
 return Object.freeze({sync,cancel});
}
