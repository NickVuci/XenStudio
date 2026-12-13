import * as music from '../../packages/xen-music/index.mjs';
import {nativeEventId} from './native-canvas-edit.mjs';
import {nativeIdentityInfo,parseIdentityTarget,describeEventPreview} from './event-identity.mjs';
import {createIdentityTarget,identityDraft,el} from './identity-target.mjs';
const $=id=>document.getElementById(id);
const same=(a,b)=>a.length===b.length&&a.every((x,i)=>x===b[i]);
export function createEventIdentityEditor(host,{onCommit,onPreview,onError,onBegin}){
 let selection=[],lastRevision=-1,lastGeneration=-1,lastSettings=-1,preview=null,target=null,info=null;
 function notice(message,error=false){$('identity-error').textContent=message;$('identity-error').dataset.error=String(error);if(error)onError(message);}
 function clear(message=''){
  const had=!!preview;if(preview)host.cancel(preview.plan);preview=null;
  $('identity-preview').hidden=true;$('identity-preview-events').replaceChildren();
  if(had)onPreview(null);if(message)notice(message);
 }
 function prepare(kind){
  clear();try{
   onBegin();
   const before=host.snapshot();let op,ids;
   if(kind==='detach'){
    const selected=new Set(selection);ids=before.value.project.events.filter(e=>selected.has(nativeEventId(e))&&music.isPitchAnchoredContour(e)).map(nativeEventId);
    if(!ids.length)throw RangeError('No bound events selected.');
    op={kind:'detach',ids};
   }else{
    if(!info||selection.length!==1)throw RangeError('Select one event.');
    const identity=parseIdentityTarget(before.value.project.context,target.value()),mode=$('identity-mode').value;
    ids=[info.id];op=info.kind==='absolute'?{kind:'bind',id:info.id,identity,knotIndex:Number($('identity-knot').value),mode}:{kind:'reassign',id:info.id,identity,mode};
   }
   const plan=host.prepare(op),report=describeEventPreview(before,plan,ids.slice(0,32));
   preview={plan,before,ids,selection:[...selection]};
   $('identity-preview').hidden=false;
   $('identity-preview-summary').textContent=ids.length+' event(s) · '+(kind==='detach'?'Detach to absolute, preserve native sound':$('identity-mode').selectedOptions[0].textContent);
   const list=$('identity-preview-events');list.replaceChildren();
   for(const r of report)list.append(el('p',r.id+' · '+r.before+' → '+r.after+' · '+r.deltaCents.toFixed(6)+' cents sounding shift · '+r.anchor+' · duration change '+r.durationDelta.toFixed(6)+' s'+(r.anchorHz===null?'':' · anchor '+r.anchorHz.toFixed(4)+' Hz · '+(r.anchorDeltaCents===null?'':'anchor shift '+r.anchorDeltaCents.toFixed(6)+' cents · ')+'displacement '+r.displacementCents.toFixed(6)+' cents')));
   if(ids.length>32)list.append(el('p','… '+(ids.length-32)+' additional events validated.'));
   const set=new Set(ids);onPreview(plan.realized.events.filter(e=>set.has(e.id)).slice(0,128));notice('');
  }catch(e){notice(e.message,true);}
 }
 function sync(ids){
  const s=host.snapshot(),next=[...ids].sort(),changed=!same(next,selection)||s.revision!==lastRevision||s.generation!==lastGeneration,settingsChanged=s.settingsRevision!==lastSettings;
  if(!changed&&!settingsChanged)return;
  // Publish guards before clearing ghosts (which may synchronously redraw).
  selection=next;lastRevision=s.revision;lastGeneration=s.generation;lastSettings=s.settingsRevision;
  if(preview&&(changed||settingsChanged))clear('Preview stale; prepare again.');
  if(!changed)return;
  const set=new Set(selection),events=s.value.project.events.filter(e=>set.has(nativeEventId(e))),bound=events.filter(music.isPitchAnchoredContour);
  $('identity-panel').hidden=!events.length;
  $('identity-single').hidden=events.length!==1;
  $('identity-preview-detach').disabled=!bound.length;
  info=events.length===1?nativeIdentityInfo(events[0],s.value.project.context):null;
  if(info){
   $('identity-summary').textContent=info.description+' · '+info.knots[0].hz.toFixed(4)+' Hz · '+info.anchor+(info.anchorHz===null?'':' · anchor '+info.anchorHz.toFixed(4)+' Hz · knot '+(info.knotIndex+1)+' · displacement '+info.displacementCents.toFixed(4)+'¢');
   target=createIdentityTarget($('identity-target'),s.value.project.context,{prefix:'identity-target',initial:identityDraft(info.identity),onChange:()=>clear()});
   const select=$('identity-knot'),oversized=info.knots.length>4096;
   select.replaceChildren(...(oversized?[el('option','Contour exceeds binding limit (4096 native knots)',{value:''})]:info.knots.map(k=>el('option',(k.index+1)+' · '+k.offset+' '+(info.anchor==='beats'?'beats':'s')+' · '+k.hz.toFixed(4)+' Hz',{value:String(k.index)}))));
   select.value=String(info.knotIndex??0);select.disabled=info.kind!=='absolute'||oversized;
   $('identity-mode').replaceChildren(el('option','Preserve sound',{value:'preserve'}),el('option',info.kind==='absolute'?'Align knot':'Follow new anchor',{value:info.kind==='absolute'?'align':'follow'}));
   $('identity-preview-bind').textContent=info.kind==='absolute'?'Preview binding':'Preview reassignment';
   $('identity-preview-bind').disabled=!s.value.project.context?.roots.length||oversized;
  }else{
   const counts={absolute:events.length-bound.length,interval:bound.filter(e=>e.pitchAnchor.kind==='interval').length,degree:bound.filter(e=>e.pitchAnchor.kind==='degree').length};
   $('identity-summary').textContent=events.length+' events · '+counts.absolute+' absolute · '+counts.interval+' interval · '+counts.degree+' degree';
  }
 }
 $('identity-preview-bind').addEventListener('click',()=>prepare('bind'));
 $('identity-preview-detach').addEventListener('click',()=>prepare('detach'));
 for(const id of ['identity-knot','identity-mode'])$(id).addEventListener('change',()=>clear());
 $('identity-cancel').addEventListener('click',()=>clear('Preview cancelled.'));
 $('identity-apply').addEventListener('click',()=>{
  if(!preview)return;const p=preview;preview=null;$('identity-preview').hidden=true;onPreview(null);
  try{if(!same(selection,p.selection))throw RangeError('Selection changed; preview stale.');onCommit(p.plan,p.plan.kind==='bind'?'Bind pitch identity':p.plan.kind==='detach'?'Detach pitch identity':'Reassign pitch identity');notice('Identity transaction applied.');}
  catch(e){host.cancel(p.plan);notice(e.message,true);}
 });
 $('identity-controls').addEventListener('toggle',()=>{if(!$('identity-controls').open)clear();});
 $('identity-controls').addEventListener('keydown',e=>{if(e.key==='Escape'&&preview){e.stopPropagation();clear('Preview cancelled.');}});
 return Object.freeze({sync,cancel:clear});
}
