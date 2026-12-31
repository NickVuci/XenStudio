// The main tuning of a project and its scale, behind the tuning panel (tuning-panel.mjs). What that panel chooses comes in
// through change(). The scale and its mode, and the question about tied notes, have their controls here, in #tuning-more,
// which the panel shows under More. Each choice is applied at once as one undoable reference transaction; notes bound to the
// old tuning are never moved without an explicit choice.
import {
  affectedDependencies,readRail,planRail,railSelection,noteLabel,mosOptions,mosModes,MAX_RAIL_NOTES,scaleIndices,scaleLabel,
  memberName,memberLabel,centsOf,NAMED_SCALES_12,guideLabelFor
} from 'xencore/project';
import {installTuningTools} from './tuning-tools.mjs';
import {answerFor} from './guide-editor.mjs';
const $=id=>document.getElementById(id);
const el=(tag,text,attrs={})=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);return n;};

export function createTuningSettings(host,{onBegin,onCommit,onSettings,onError}){
 let lastContext,lastSettings=-1,pending=null,answer=null;
 const draft={rootHz:220,period:'2/1',family:'off',divisions:12,ratios:'1/1',mappingKey:'',generator:'',count:1,down:0,scale:null};

 function message(text,error=false){$('rail-message').textContent=text;$('rail-message').dataset.error=String(error);if(error&&text)onError(text);}

 // ---- Reading the document into the draft -------------------------------
 function adopt(){
  const r=readRail(host.snapshot().value.project.context),t=r.tuning;
  if(r.root)draft.rootHz=r.root.hz;
  if(t){
   draft.period=t.period;draft.family=t.family;
   if(t.family==='equal')draft.divisions=t.divisions;
   if(t.family==='just')draft.ratios=t.ratios;
   if(t.family==='temperament'){draft.generator=t.generator??'';draft.count=t.count;draft.down=t.down;draft.mappingKey=t.mappingKey;}
   draft.scale=r.scale;
  }else{draft.family='off';draft.scale=null;}
  return r;
 }
 function target(){
  const tuning=draft.family==='off'?null:draft.family==='equal'?{family:'equal',divisions:draft.divisions}:
   draft.family==='just'?{family:'just',ratios:draft.ratios}:{family:'temperament',mappingKey:draft.mappingKey,generator:draft.generator,count:draft.count,down:draft.down};
  return {rootHz:draft.rootHz,period:draft.period,tuning,scale:draft.scale};
 }

 // ---- Applying ---------------------------------------------------------
 function stale(before){const s=host.snapshot();return s.revision!==before.revision||s.generation!==before.generation;}
 function apply(label){
  cancelPending();message('');
  const before=host.snapshot(),context=before.value.project.context,now=readRail(context);
  let proposal;
  try{proposal=planRail(context,target());}catch(e){message(e.message,true);adopt();render();return;}
  if(!proposal){render();return;}
  try{
   onBegin();
   const affected=affectedDependencies(before.value.project,proposal);
   if(affected.length&&answer){commit(before,proposal,answerFor(before.value.project,proposal,answer),label+(answer==='follow'?' (notes follow)':' (notes keep pitch)'),!!now.tuningRef);return;}
   if(affected.length){pending={before,proposal,affected,label,wasTuned:!!now.tuningRef};showPending();return;}
   commit(before,proposal,proposal.options,label,!!now.tuningRef);
  }catch(e){message(e.message,true);adopt();render();}
 }
 function commit(before,proposal,options,label,wasTuned){
  if(stale(before))throw RangeError('The project changed; try again.');
  const plan=host.prepareReference(proposal.context,options);
  onCommit(plan,label);
  const s=host.snapshot(),patch=railSelection(s.value.project.context,s.settings);
  // A first tuning turns snapping on so new notes land on it; the lock
  // beside its name turns it off again.
  if(!wasTuned&&readRail(s.value.project.context).tuningRef)patch.snapSource='tonal';
  onSettings(patch);
  sync(true);
 }
 function showPending(){
  const p=pending,n=p.affected.length,lost=p.affected.filter(a=>!a.canRetain).length;
  $('rail-dependency-text').textContent=n+(n===1?' note is':' notes are')+' bound to the current tuning. Keep how '+(n===1?'it sounds':'they sound')+', or move '+(n===1?'it':'them')+' with the new tuning?'+(lost?' '+lost+' whose degree no longer exists will become free pitch.':'');
  $('rail-dependencies').hidden=false;$('rail-dependencies').scrollIntoView({block:'nearest'});$('rail-dep-follow').focus({preventScroll:true});
 }
 function cancelPending(){if(!pending)return;pending=null;$('rail-dependencies').hidden=true;adopt();render();}
 function resolvePending(mode){
  const p=pending;if(!p)return;pending=null;$('rail-dependencies').hidden=true;
  try{
   const options=answerFor(p.before.value.project,p.proposal,mode);
   commit(p.before,p.proposal,options,p.label+(mode==='follow'?' (notes follow)':' (notes keep pitch)'),p.wasTuned);
  }catch(e){message(e.message,true);adopt();render();}
 }
 $('rail-dep-preserve').addEventListener('click',()=>resolvePending('preserve'));
 $('rail-dep-follow').addEventListener('click',()=>resolvePending('follow'));
 $('rail-dep-cancel').addEventListener('click',()=>{cancelPending();message('Change cancelled.');});

 // ---- The scale ---------------------------------------------------------
 $('rail-scale').addEventListener('change',()=>{
  const v=$('rail-scale').value,t=readRail(host.snapshot().value.project.context).tuning;
  if(v==='all')draft.scale=null;
  else if(v==='custom')draft.scale={kind:'custom',indices:scaleIndices(draft.scale,t)??[0]};
  else if(v.startsWith('named:'))draft.scale={kind:'named',id:v.slice(6)};
  else if(v.startsWith('mos:')){const o=mosOptions(t.size).find(x=>x.id===v.slice(4));draft.scale={kind:'mos',a:o.a,b:o.b,L:o.L,s:o.s,rotation:mosModes(o.a,o.b)[0].rotation};}
  apply('Scale '+scaleLabel(draft.scale));
 });
 $('rail-mode').addEventListener('change',()=>{if(draft.scale?.kind!=='mos')return;draft.scale={...draft.scale,rotation:Number($('rail-mode').value)};apply('Mode '+scaleLabel(draft.scale));});
 function degreeChips(r){
  const box=$('rail-degrees'),t=r.tuning;
  if(!t){box.replaceChildren();return;}
  const selected=new Set(r.scaleIndices??Array.from({length:t.size},(_,i)=>i));
  const members=r.tuningRef.members;
  // Note names such as vvBb need wider buttons than degree numbers.
  const long=Math.max(...members.map(x=>[...memberName(x)??''].length));
  box.style.setProperty('--rail-columns',String(t.size<=12||long>3&&t.family!=='just'||long>4?6:t.size<=24||long>2?8:10));
  box.replaceChildren(...members.slice(0,MAX_RAIL_NOTES).map((member,i)=>{
   const cents=centsOf(member.interval),on=selected.has(i);
   const label=memberLabel(member),name=label??String(i);
   const b=el('button',name,{type:'button','aria-pressed':String(on),'data-degree':String(i),title:'Degree '+i+' · '+cents.toFixed(1)+'¢'+(label?' · '+label:'')+(i===0?' · root':'')});
   if(i===0)b.classList.add('root-degree');
   b.addEventListener('click',()=>{
    const now=new Set(readRail(host.snapshot().value.project.context).scaleIndices??members.map((_,k)=>k));
    if(i===0&&now.has(0)){message('The root degree stays in the scale.');return;}
    if(now.has(i))now.delete(i);else now.add(i);
    draft.scale=now.size===members.length?null:{kind:'custom',indices:[...now].sort((a,b)=>a-b)};
    apply(now.has(i)?'Add degree '+i:'Remove degree '+i);
   });
   return b;
  }));
 }
 function scaleOptions(r){
  const select=$('rail-scale'),t=r.tuning,opts=[el('option','All notes',{value:'all'})];
  if(t?.family==='equal'){
   const mos=mosOptions(t.size);
   if(mos.length){const g=el('optgroup',undefined,{label:'Moment-of-symmetry'});g.append(...mos.map(o=>el('option',o.label,{value:'mos:'+o.id})));opts.push(g);}
  }
  if(t?.size===12){const g=el('optgroup',undefined,{label:'Common 12-note'});g.append(...NAMED_SCALES_12.map(s=>el('option',s.label,{value:'named:'+s.id})));opts.push(g);}
  opts.push(el('option','Custom (pick degrees)',{value:'custom'}));
  select.replaceChildren(...opts);
  const s=r.scale;let value='all';
  if(s?.kind==='mos'){const o=mosOptions(t.size).find(x=>x.a===s.a&&x.b===s.b&&x.L===s.L&&x.s===s.s);value=o?'mos:'+o.id:'custom';}
  else if(s?.kind==='named')value='named:'+s.id;else if(s)value='custom';
  select.value=value;
  const modes=s?.kind==='mos'?mosModes(s.a,s.b):[];
  $('rail-mode-label').hidden=!modes.length;
  $('rail-mode').replaceChildren(...modes.map(m=>el('option',m.label,{value:String(m.rotation)})));
  if(modes.length)$('rail-mode').value=String(s.rotation);
 }
 function summaryText(r){
  if(!r.tuning)return r.foreignTuning?'Custom references':'Free pitch';
  return r.tuning.label+(r.scale?' · '+scaleLabel(r.scale):'')+' · '+noteLabel(r.root?.hz??draft.rootHz);
 }
 function render(){
  syncMath();
  const s=host.snapshot(),r=readRail(s.value.project.context);
  $('tuning-rail-summary').textContent=summaryText(r);
  $('rail-scale-section').hidden=!r.tuning;
  if(r.tuning){scaleOptions(r);degreeChips(r);}
  $('rail-scale-size').textContent=r.tuning?(r.scaleIndices?.length??r.tuning.size)+' of '+r.tuning.size+' notes':'';
 }
 function sync(force=false){
  const s=host.snapshot(),c=s.value.project.context;
  if(pending&&stale(pending.before))cancelPending();
  if(force||c!==lastContext){
   lastContext=c;const r=adopt();
   // After undo, redo or loading, re-show the rail's guides if none are visible.
   if(r.tuningRef&&!force){
    const active=r.scaleRef??r.tuningRef;
    if(!s.settings.pitchVisible.some(p=>p.referenceId===active.id))queueMicrotask(()=>{const now=host.snapshot();if(now.value.project.context===c)onSettings(railSelection(c,now.settings));});
   }
   render();
  }else if(lastSettings!==s.settingsRevision)render();
  lastSettings=s.settingsRevision;
 }
 const syncMath=installTuningTools({host,onBegin,onCommit,onSettings,applyDiamond:ratios=>{
  Object.assign(draft,{family:'just',period:'2/1',ratios,scale:null});
  apply('Odd-limit diamond');
 }});
 /** Another root, or another tuning. `mode` says what tied notes do: 'follow' or 'preserve'. */
 function change({rootHz,tuning,label},mode){
  answer=mode;
  try{
   if(rootHz){
    if(!(rootHz>=15&&rootHz<=16000)){message('Root must be between 15 and 16000 Hz.',true);return;}
    draft.rootHz=Number(rootHz.toFixed(6));apply('Root '+noteLabel(draft.rootHz));
   }else{Object.assign(draft,tuning);apply(label);}
  }finally{answer=null;}
 }
 sync(true);
 return Object.freeze({change,sync:()=>sync(),cancel:cancelPending,
  /** Notes tied to it keep their pitch. */
  remove(){answer='preserve';try{draft.family='off';draft.scale=null;apply('Remove tuning');}finally{answer=null;}},
  labelFor:member=>guideLabelFor(host.snapshot().value.project.context,member)});
}
