// Collapsible rhythm rail docked below the piano roll (B.07.2). It mirrors the
// tuning rail: quick choices apply immediately as one undoable edit through the
// host's single commit path, and opening, closing or resizing is view-only.
// The rail owns grid `main` only; all other references are edited in place.
import {METRES, SUBDIVISIONS, planTempo, planMetre, isConstantMap, formatExact, readMain, feltPulse} from 'xencore/project';
import {DEFAULT_VIEW, RAIL_HEIGHT, clampRailHeight, reconcileView} from './rhythm-view.mjs';
import {summaryText, stateText} from './rhythm-wording.mjs';
const $=id=>document.getElementById(id);
const el=(tag,text,attrs={})=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);return n;};
const SECTIONS=['references','tempo','editing','metronome'];

export function createRhythmRail(host,{onCommit,onFunctions=()=>{},onLayout=()=>{},onError=()=>{},onEditMain=()=>{},onToggle=()=>{},onSection=()=>{}}){
 const rail=$('rhythm-panel'),body=$('rhythm-rail-body'),addButton=$('add-rhythm'),handle=$('rhythm-rail-resize'),layout=rail.closest('.canvas-layout');
 const bpm=$('rhythm-bpm'),metre=$('rhythm-metre'),sub=$('rhythm-subdivision');
 let view={...DEFAULT_VIEW},section='references',height=RAIL_HEIGHT.initial,pending=null,lastDoc=null;

 metre.replaceChildren(...METRES.map(m=>el('option',m.label,{value:m.id})),el('option','Custom',{value:'custom',disabled:''}));
 sub.replaceChildren(...SUBDIVISIONS.map(s=>el('option',s.label,{value:s.id})));

 function message(text,error=false){$('rhythm-message').textContent=text;$('rhythm-message').dataset.error=String(error);if(error&&text)onError(text);}
 const doc=()=>host.snapshot().value;

 // ---- Expansion, sections and height (view state only) ------------------
 function expanded(){return rail.dataset.expanded==='true';}
 function applyHeight(){
  height=clampRailHeight(height,innerHeight);
  layout.style.setProperty('--rhythm-rail-height',height+'px');
  handle.setAttribute('aria-valuenow',String(height));handle.setAttribute('aria-valuemin',String(RAIL_HEIGHT.min));
  handle.setAttribute('aria-valuemax',String(clampRailHeight(Infinity,innerHeight)));handle.setAttribute('aria-valuetext',height+' pixels');
 }
 function setExpanded(open,{focus=false}={}){
  if(open===expanded())return;
  onLayout();
  rail.dataset.expanded=String(open);layout.dataset.rhythmExpanded=String(open);
  body.hidden=!open;handle.hidden=!open;
  if(open)applyHeight();
  if(!open)cancelPending();
  onToggle(open);
  if(focus)(open?rail.querySelector('[data-rhythm-section="'+section+'"]'):addButton.offsetParent?addButton:$('guides-menu-tab')).focus({preventScroll:true});
 }
 function showSection(name,{focus=false}={}){
  section=name;
  for(const b of rail.querySelectorAll('[data-rhythm-section]'))b.setAttribute('aria-current',String(b.dataset.rhythmSection===name));
  for(const s of SECTIONS){
   const panel=$('rhythm-section-'+s);
   panel.hidden=s!==name;
   panel.dataset.current=String(s===name);
  }
  onSection(name);
  if(focus)$('rhythm-section-'+name).focus({preventScroll:true});
 }
 for(const b of rail.querySelectorAll('[data-rhythm-section]'))b.addEventListener('click',()=>{if(!expanded())setExpanded(true);showSection(b.dataset.rhythmSection,{focus:true});});
 rail.querySelector('.rhythm-sections').addEventListener('keydown',e=>{
  if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key)||!e.target.dataset.rhythmSection)return;
  e.preventDefault();const i=SECTIONS.indexOf(e.target.dataset.rhythmSection);
  const next=e.key==='Home'?0:e.key==='End'?SECTIONS.length-1:(i+(e.key==='ArrowRight'?1:-1)+SECTIONS.length)%SECTIONS.length;
  showSection(SECTIONS[next]);rail.querySelector('[data-rhythm-section="'+SECTIONS[next]+'"]').focus();
 });
 $('rhythm-rail-close').addEventListener('click',()=>setExpanded(false,{focus:true}));
 let drag=null;
 handle.addEventListener('pointerdown',e=>{if(e.button!==0)return;e.preventDefault();onLayout();drag={id:e.pointerId,y:e.clientY,start:height};handle.setPointerCapture(e.pointerId);});
 handle.addEventListener('pointermove',e=>{if(drag?.id!==e.pointerId)return;height=drag.start+e.clientY-drag.y;applyHeight();});
 for(const type of ['pointerup','pointercancel','lostpointercapture'])handle.addEventListener(type,e=>{if(drag?.id===e.pointerId)drag=null;});
 handle.addEventListener('keydown',e=>{
  const step=RAIL_HEIGHT.step,map={ArrowUp:-step,ArrowDown:step,PageUp:-step*4,PageDown:step*4};
  if(e.key in map)height+=map[e.key];else if(e.key==='Home')height=RAIL_HEIGHT.min;else if(e.key==='End')height=Infinity;else return;
  e.preventDefault();onLayout();applyHeight();
 });
 addEventListener('resize',()=>{if(expanded())applyHeight();});
 rail.addEventListener('keydown',e=>{
  if(e.key!=='Escape'||e.isComposing)return;
  if(e.target===bpm){e.preventDefault();e.stopPropagation();bpm.removeAttribute('aria-invalid');syncTempoField(true);message('');return;}
  if(e.target.matches('input,textarea,select'))return;
  if(pending){e.preventDefault();e.stopPropagation();cancelPending(true);return;}
  if(expanded()){e.preventDefault();e.stopPropagation();setExpanded(false,{focus:true});}
 });

 // ---- Confirmed edits ----------------------------------------------------
 function stale(before){const s=host.snapshot();return s.revision!==before.revision||s.generation!==before.generation;}
 function run(plan,afterCommit=()=>{}){
  if(!plan){render();return;}
  if(plan.confirm){
   pending={plan,before:host.snapshot(),afterCommit};
   $('rhythm-confirm-text').textContent=plan.confirm;$('rhythm-confirm').hidden=false;$('rhythm-confirm-apply').focus({preventScroll:true});return;
  }
  if(onCommit(plan.command,plan.label))afterCommit();
  render();
 }
 function cancelPending(announce=false){
  if(!pending)return;const focus=$('rhythm-confirm').contains(document.activeElement);pending=null;$('rhythm-confirm').hidden=true;
  if(announce)message('Change cancelled.');render();if(focus)addButton.focus({preventScroll:true});
 }
 $('rhythm-confirm-apply').addEventListener('click',()=>{
  const p=pending;if(!p)return;pending=null;$('rhythm-confirm').hidden=true;
  if(stale(p.before)){message('The project changed; choose again.',true);render();return;}
  if(onCommit(p.plan.command,p.plan.label))p.afterCommit();render();addButton.focus({preventScroll:true});
 });
 $('rhythm-confirm-cancel').addEventListener('click',()=>cancelPending(true));
 function open(name){if(!expanded())setExpanded(true);showSection(name);}
 $('rhythm-edit-main').addEventListener('click',()=>{open('references');onEditMain();});

 // ---- Quick tempo --------------------------------------------------------
 function commitTempo(){
  cancelPending();message('');
  let plan;
  try{plan=planTempo(doc(),bpm.value);}catch(e){bpm.setAttribute('aria-invalid','true');message(e.message,true);return;}
  bpm.removeAttribute('aria-invalid');run(plan);
 }
 bpm.addEventListener('change',commitTempo);
 bpm.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();commitTempo();}});
 $('rhythm-tempo-apply').addEventListener('click',commitTempo);

 // ---- Quick metre and subdivision ----------------------------------------
 function setFunctions(patch){
  const before=view;view=Object.freeze({...view,...patch});writeInputs();
  for(const kind of ['guides','snap','click'])if(before[kind]!==view[kind])onFunctions(kind);
  if(before.clickOnly!==view.clickOnly)onFunctions('clickOnly');
 }
 function chooseMetre(metreId,subId){
  cancelPending();message('');
  if(metreId==='free'){setFunctions({guides:false,snap:false,click:false,clickOnly:false});render();return;}
  let plan;
  try{plan=planMetre(doc(),metreId,subId,bpm.value);}catch(e){message(e.message,true);render();return;}
  // A chosen metre is visible and snappable straight away (like a first tuning).
  const enable=()=>{if(!view.guides&&!view.snap&&!view.click)setFunctions({guides:true,snap:true});};
  if(!plan){enable();render();return;}
  run(plan,()=>{reconcile();enable();});
 }
 metre.addEventListener('change',()=>chooseMetre(metre.value,sub.value));
 sub.addEventListener('change',()=>chooseMetre(metre.value==='free'||metre.value==='custom'?'4/4':metre.value,sub.value));

 // ---- Session functions and playback options (B07-D14) -------------------
 const inputs={guides:'rhythm-show',snap:'rhythm-snap',click:'rhythm-click',clickOnly:'rhythm-click-only'};
 for(const [kind,id] of Object.entries(inputs))$(id).addEventListener('change',()=>{
  const patch={[kind]:$(id).checked};if(kind==='click'&&!$(id).checked)patch.clickOnly=false;
  const before=view;view=Object.freeze({...view,...patch});writeInputs();render();
  onFunctions(kind);if(before.clickOnly!==view.clickOnly&&kind!=='clickOnly')onFunctions('clickOnly');
 });
 $('rhythm-new-anchor').addEventListener('change',()=>{view=Object.freeze({...view,newAnchor:$('rhythm-new-anchor').value});render();onFunctions('newAnchor');});
 $('rhythm-anchor-chip').addEventListener('click',()=>{open('editing');$('rhythm-new-anchor').focus({preventScroll:true});});
 $('rhythm-coincidence').addEventListener('change',()=>{view=Object.freeze({...view,coincidence:$('rhythm-coincidence').value});onFunctions('coincidence');});
 $('metronome').onclick=()=>$('rhythm-click').click();
 $('rhythm-click-end').addEventListener('change',()=>{view=Object.freeze({...view,clickEnd:$('rhythm-click-end').valueAsNumber});onFunctions('clickEnd');});
 function writeInputs(){
  const d=doc(),grids=(d.rhythm?.grids.length??0)>0,mapped=!!d.project.tempoMap;
  for(const [kind,id] of Object.entries({guides:'rhythm-show',snap:'rhythm-snap',click:'rhythm-click'})){$(id).checked=view[kind];$(id).disabled=!grids;}
  $('metronome').setAttribute('aria-pressed',String(view.click));$('metronome').disabled=!grids;
  $('rhythm-coincidence').disabled=!grids;$('rhythm-coincidence').value=view.coincidence;
  $('rhythm-new-anchor').disabled=!mapped;$('rhythm-new-anchor').value=view.newAnchor;
  $('rhythm-click-only').disabled=!view.click;$('rhythm-click-only').checked=view.clickOnly;
  $('rhythm-click-end').disabled=!(view.click&&view.clickOnly);
 }
 function reconcile(){const next=reconcileView(view,doc());const changed=Object.keys(next).filter(k=>next[k]!==view[k]);view=next;writeInputs();return changed;}

 // ---- Rendering ----------------------------------------------------------
 function syncTempoField(force=false){
  const m=doc().project.tempoMap;
  if(!force&&document.activeElement===bpm)return;
  if(isConstantMap(m)){bpm.value=formatExact(m.points[0].bpm);bpm.placeholder='';}
  else if(m){bpm.value='';bpm.placeholder='variable';}
 }
 function render(){
  const d=doc(),read=readMain(d.rhythm),active=view.guides||view.snap||view.click,m=d.project.tempoMap;
  const summary=summaryText(d,view);
  $('rhythm-rail-summary').textContent=summary;
  rail.dataset.active=String(!!m&&(d.rhythm?.grids.length??0)>0&&active);
  $('rhythm-state').textContent=stateText(d);
  metre.value=read?.custom?'custom':read&&active?read.metre:'free';
  sub.value=read&&!read.custom?read.subdivision:'none';
  sub.disabled=!!read?.custom;$('rhythm-edit-main').hidden=!read?.custom;
  $('rhythm-anchor-chip').hidden=!(m&&view.newAnchor==='beats');
  $('rhythm-felt').textContent=read&&!read.custom?feltPulse(read.metre,m):'';
  const c=d.rhythm?.grids??[];
  $('rhythm-streams').textContent=c.length?'Click streams: '+c.map((e,i)=>e.id+' '+Math.min(3000,660+i*110)+' Hz (accent '+Math.min(4500,990+i*165)+' Hz)').join(' · '):'No click streams: add a reference first.';
 }
 function sync(){
  const d=doc();
  if(pending&&stale(pending.before))cancelPending();
  const changed=reconcile();
  for(const kind of changed)if(['guides','snap','click','clickOnly'].includes(kind))onFunctions(kind,{silent:true});
  if(d!==lastDoc){lastDoc=d;syncTempoField();}
  render();
 }
 /** Whole-project replacement: functions off, playback options reset (current behaviour). */
 function reset({functions=false}={}){
  cancelPending();message('');bpm.removeAttribute('aria-invalid');
  view=Object.freeze({...view,clickOnly:false,...(functions?{guides:false,snap:false,click:false}:{})});lastDoc=null;sync();
 }
 showSection('references');applyHeight();sync();
 /** Grow the expanded body to at least `px` (view state only, clamped like a drag). */
 function ensureHeight(px){if(height<px){height=px;applyHeight();}}
 return Object.freeze({sync,reset,render,view:()=>view,expanded,ensureHeight,
  toggle:()=>setExpanded(!expanded(),{focus:true}),cancel:()=>cancelPending(),
  /** Commit a plan, asking inline first when it carries a confirmation. */run:(plan,after)=>{cancelPending();message('');run(plan,after);},open});
}
