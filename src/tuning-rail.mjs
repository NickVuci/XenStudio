// Collapsible tuning rail at the piano roll's left edge. One place to choose
// root, period, tuning and scale. Each choice is applied immediately as one
// undoable reference transaction; notes bound to the old tuning are never
// moved without an explicit choice.
import {
  affectedDependencies,JI_PRESETS,TEMPERAMENT_PRESETS,NOTE_NAMES,PERIOD_PRESETS,periodName,EDO_CHIPS,readRail,planRail,
  railSelection,noteLabel,noteToHz,parsePeriod,MAX_RAIL_NOTES,presetMappingKey,namedScale,scaleIndices,mosOptions,mosModes,scaleLabel,RAIL_TUNING,
  RAIL_SCALE,describeTuning,planExtraTuning,memberName,centsOf,memberLabel,NAMED_SCALES_12,nearestNote,parseIntervalText,guideLabelFor
} from 'xencore/project';
import {installTuningTools} from './tuning-tools.mjs';
import {answerFor} from './guide-editor.mjs';
const $=id=>document.getElementById(id);
const el=(tag,text,attrs={})=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);return n;};
const FAMILIES=[['off','Off'],['equal','Equal'],['just','Just'],['temperament','Temperament']];

export function createTuningRail(host,{onBegin,onCommit,onSettings,onError,onToggle=()=>{}}){
 const rail=$('tuning-rail'),panel=$('tuning-rail-panel'),addButton=$('add-tuning');
 let lastContext,lastSettings=-1,pending=null,answer=null;
 const draft={rootHz:220,period:'2/1',customPeriod:false,family:'off',divisions:12,jiPreset:JI_PRESETS[0].id,ratios:JI_PRESETS[0].ratios,
  mappingKey:'meantone',temperamentPreset:TEMPERAMENT_PRESETS[0].id,generator:TEMPERAMENT_PRESETS[0].generator,count:TEMPERAMENT_PRESETS[0].count,down:TEMPERAMENT_PRESETS[0].down,scale:null};

 function message(text,error=false){$('rail-message').textContent=text;$('rail-message').dataset.error=String(error);if(error&&text)onError(text);}
 function expanded(){return rail.dataset.expanded==='true';}
 function setExpanded(open,{focus=false}={}){
  rail.dataset.expanded=String(open);panel.hidden=!open;
  if(open&&focus)$('tuning-rail-close').focus({preventScroll:true});
  if(!open&&focus)addButton.focus({preventScroll:true});
  if(!open)cancelPending();
  onToggle(open);
 }

 // ---- Static controls --------------------------------------------------
 $('rail-root-note').replaceChildren(...NOTE_NAMES.map((n,i)=>el('option',n,{value:String(i)})));
 function segmented(container,choices,name,onPick){
  container.replaceChildren(...choices.map(([value,label,title])=>{
   const b=el('button',label,{type:'button',role:'radio','aria-checked':'false','data-value':value,...(title?{title}:{})});
   b.addEventListener('click',()=>onPick(value));return b;
  }));
  container.setAttribute('aria-label',name);
 }
 function markSegment(container,value){for(const b of container.children){const on=b.dataset.value===value;b.setAttribute('aria-checked',String(on));b.tabIndex=on?0:-1;}}
 function arrowKeys(container){
  container.addEventListener('keydown',e=>{
   if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return;e.preventDefault();
   const items=[...container.children],i=items.indexOf(document.activeElement),d=['ArrowRight','ArrowDown'].includes(e.key)?1:-1;
   const next=items[(i+d+items.length)%items.length];next.focus();next.click();
  });
 }
 segmented($('rail-period-choices'),[...PERIOD_PRESETS.map(p=>[p.ratio,p.label,p.ratio]),['custom','Custom','Any exact ratio']],'Period',value=>{
  if(value==='custom'){draft.customPeriod=true;render();$('rail-period-custom').focus();return;}
  draft.customPeriod=false;draft.period=value;apply('Period '+periodName(value));
 });
 segmented($('rail-family'),FAMILIES,'Tuning type',value=>{
  if(value===draft.family)return;draft.family=value;
  apply(value==='off'?'Tuning off':'Tuning: '+{equal:'equal division',just:'just intonation',temperament:'temperament'}[value]);
 });
 arrowKeys($('rail-period-choices'));arrowKeys($('rail-family'));
 $('rail-edo-chips').replaceChildren(...EDO_CHIPS.map(n=>{
  const b=el('button',String(n),{type:'button','data-divisions':String(n),'aria-pressed':'false',title:n+' equal divisions'});
  b.addEventListener('click',()=>setDivisions(n));return b;
 }));
 $('rail-ji-preset').replaceChildren(...JI_PRESETS.map(p=>el('option',p.label,{value:p.id})),el('option','Custom ratios…',{value:''}));
 $('rail-temp-preset').replaceChildren(...TEMPERAMENT_PRESETS.map(p=>el('option',p.label,{value:p.id})),el('option','Custom generator…',{value:''}));

 // ---- Reading the document into the draft -------------------------------
 function adopt(){
  const c=host.snapshot().value.project.context,r=readRail(c);
  if(r.root)draft.rootHz=r.root.hz;
  const t=r.tuning;
  if(t){
   draft.period=t.period;draft.customPeriod=!PERIOD_PRESETS.some(p=>p.ratio===t.period);draft.family=t.family;
   if(t.family==='equal')draft.divisions=t.divisions;
   if(t.family==='just'){draft.ratios=t.ratios;draft.jiPreset=t.preset;}
   if(t.family==='temperament'){draft.generator=t.generator??'';draft.count=t.count;draft.down=t.down;draft.temperamentPreset=t.preset;draft.mappingKey=t.mappingKey;}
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
  // A first tuning turns snapping on so new notes land on it; the checkbox
  // below stays the single place to turn it off again.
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

 // ---- Control handlers -------------------------------------------------
 function setRoot(hz,label){
  if(!(hz>=15&&hz<=16000)){message('Root must be between 15 and 16000 Hz.',true);render();return;}
  draft.rootHz=Number(hz.toFixed(6));apply(label??'Root '+noteLabel(draft.rootHz));
 }
 $('rail-root-hz').addEventListener('change',()=>setRoot($('rail-root-hz').valueAsNumber));
 const fromNote=()=>setRoot(noteToHz(Number($('rail-root-note').value),Math.round($('rail-root-octave').valueAsNumber||0)));
 $('rail-root-note').addEventListener('change',fromNote);
 $('rail-root-octave').addEventListener('change',fromNote);
 for(const [id,factor] of [['rail-root-down',.5],['rail-root-up',2]])$(id).addEventListener('click',()=>setRoot(draft.rootHz*factor));
 $('rail-period-custom').addEventListener('change',()=>{
  const v=$('rail-period-custom').value.trim();if(!v)return;
  try{parsePeriod(v);}catch(e){message(e.message,true);return;}
  draft.period=v;draft.customPeriod=true;apply('Period '+v);
 });
 function setDivisions(n){
  n=Math.round(n);if(!(n>=1&&n<=MAX_RAIL_NOTES)){message('Divisions must be 1–'+MAX_RAIL_NOTES+'.',true);render();return;}
  draft.family='equal';draft.divisions=n;apply(n+' equal divisions');
 }
 $('rail-divisions').addEventListener('change',()=>setDivisions($('rail-divisions').valueAsNumber));
 $('rail-div-down').addEventListener('click',()=>setDivisions(Number(draft.divisions)-1));
 $('rail-div-up').addEventListener('click',()=>setDivisions(Number(draft.divisions)+1));
 $('rail-ji-preset').addEventListener('change',()=>{
  const p=JI_PRESETS.find(x=>x.id===$('rail-ji-preset').value);draft.jiPreset=p?.id??'';
  if(!p){render();$('rail-ji-ratios').focus();return;}
  draft.family='just';draft.ratios=p.ratios;if(p.period){draft.period=p.period;draft.customPeriod=false;}apply(p.label);
 });
 const applyRatios=()=>{draft.family='just';draft.ratios=$('rail-ji-ratios').value;draft.jiPreset='';apply('Just intonation ratios');};
 $('rail-ji-apply').addEventListener('click',applyRatios);
 $('rail-ji-ratios').addEventListener('keydown',e=>{if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();applyRatios();}});
 $('rail-temp-preset').addEventListener('change',()=>{
  const p=TEMPERAMENT_PRESETS.find(x=>x.id===$('rail-temp-preset').value);draft.temperamentPreset=p?.id??'';
  if(!p){render();$('rail-generator').focus();return;}
  Object.assign(draft,{family:'temperament',mappingKey:presetMappingKey(p.id),generator:p.generator,count:p.count,down:p.down});apply(p.label);
 });
 // A preset may have scales with names of their own, such as Blackjack in Miracle.
 const scaled=()=>TEMPERAMENT_PRESETS.find(x=>x.id===draft.temperamentPreset&&x.scales);
 $('rail-temp-scale').addEventListener('change',()=>{
  const p=scaled(),s=namedScale(p,Number($('rail-temp-scale').value));if(!s)return;
  Object.assign(draft,{family:'temperament',mappingKey:presetMappingKey(p.id),count:s.count,down:s.down});apply(s.name);
 });
 for(const [id,field] of [['rail-generator','generator'],['rail-temp-count','count'],['rail-temp-down','down']])
  $(id).addEventListener('change',()=>{if(field==='generator')draft.mappingKey='';draft[field]=field==='generator'?$(id).value.trim():Math.round($(id).valueAsNumber);draft.family='temperament';draft.temperamentPreset='';apply('Generator chain');});
 $('rail-scale').addEventListener('change',()=>{
  const v=$('rail-scale').value,t=readRail(host.snapshot().value.project.context).tuning;
  if(v==='all')draft.scale=null;
  else if(v==='custom')draft.scale={kind:'custom',indices:scaleIndices(draft.scale,t)??[0]};
  else if(v.startsWith('named:'))draft.scale={kind:'named',id:v.slice(6)};
  else if(v.startsWith('mos:')){const o=mosOptions(t.size).find(x=>x.id===v.slice(4));draft.scale={kind:'mos',a:o.a,b:o.b,L:o.L,s:o.s,rotation:mosModes(o.a,o.b)[0].rotation};}
  apply('Scale '+scaleLabel(draft.scale));
 });
 $('rail-mode').addEventListener('change',()=>{if(draft.scale?.kind!=='mos')return;draft.scale={...draft.scale,rotation:Number($('rail-mode').value)};apply('Mode '+scaleLabel(draft.scale));});
 $('rail-snap').addEventListener('change',()=>onSettings({snapSource:$('rail-snap').checked?'tonal':'off'}));
 // ---- More tunings: extra tunings drawn and snapped alongside the main one --
 function extraRefs(c){return (c?.collection.references??[]).filter(ref=>ref.id!==RAIL_TUNING&&ref.id!==RAIL_SCALE&&describeTuning(ref));}
 $('rail-extra-kind').addEventListener('change',()=>{
  const equal=$('rail-extra-kind').value==='equal';
  $('rail-extra-value').value=equal?'22':'1/1 9/8 5/4 4/3 3/2 5/3 15/8';
  $('rail-extra-value').setAttribute('aria-label',equal?'Number of equal divisions':'Just ratios');
 });
 $('rail-extra-add').addEventListener('submit',e=>{
  e.preventDefault();message('');
  const before=host.snapshot();
  try{
   const plan=planExtraTuning(before.value.project.context,{family:$('rail-extra-kind').value,value:$('rail-extra-value').value,period:draft.period});
   onBegin();
   onCommit(host.prepareReference(plan.context,plan.options),'Add tuning '+plan.referenceId);
   const now=host.snapshot();
   onSettings({pitchVisible:[...now.settings.pitchVisible,...plan.pairs],pitchTargets:[...now.settings.pitchTargets,...plan.pairs],snapSource:'tonal'});
   sync(true);
  }catch(err){message(err.message,true);}
 });
 $('tuning-rail-close').addEventListener('click',()=>setExpanded(false,{focus:true}));
 panel.addEventListener('keydown',e=>{if(e.key==='Escape'&&!e.target.matches('input,textarea,select')){e.preventDefault();e.stopPropagation();if(pending)cancelPending();else setExpanded(false,{focus:true});}});

 // ---- Rendering --------------------------------------------------------
 function degreeChips(r){
  const box=$('rail-degrees'),t=r.tuning;
  if(!t){box.replaceChildren();return;}
  const selected=new Set(r.scaleIndices??Array.from({length:t.size},(_,i)=>i));
  const members=r.tuningRef.members;
  // Note names such as vvBb need wider buttons than degree numbers.
  const long=t.family==='just'?0:Math.max(...members.map(x=>[...memberName(x)??''].length));
  box.style.setProperty('--rail-columns',String(t.size<=12||long>3?6:t.size<=24||long>2?8:10));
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
  const s=host.snapshot(),c=s.value.project.context,r=readRail(c);
  const summary=summaryText(r);
  $('tuning-rail-summary').textContent=summary;
  rail.dataset.tuned=String(!!r.tuning);
  $('rail-headline').textContent=r.tuning?r.tuning.label:'Off';
  // Root
  const hz=draft.rootHz,n=nearestNote(hz);
  if(document.activeElement!==$('rail-root-hz'))$('rail-root-hz').value=String(Number(hz.toFixed(3)));
  $('rail-root-note').value=String(n.note);$('rail-root-octave').value=String(n.octave);
  $('rail-root-readout').textContent=noteLabel(hz)+(r.root?'':' · applied when a tuning is chosen');
  // Period
  markSegment($('rail-period-choices'),draft.customPeriod?'custom':draft.period);
  $('rail-period-custom').hidden=!draft.customPeriod;if(draft.customPeriod&&document.activeElement!==$('rail-period-custom'))$('rail-period-custom').value=draft.period;
  let pc='';try{pc=centsOf(parsePeriod(draft.period)).toFixed(2)+'¢';}catch{}
  $('rail-period-readout').textContent=draft.period+(pc?' · '+pc:'');
  // Tuning
  markSegment($('rail-family'),draft.family);
  for(const box of document.querySelectorAll('[data-rail-family]'))box.hidden=box.dataset.railFamily!==draft.family;
  if(document.activeElement!==$('rail-divisions'))$('rail-divisions').value=String(draft.divisions);
  for(const b of $('rail-edo-chips').children)b.setAttribute('aria-pressed',String(draft.family==='equal'&&Number(b.dataset.divisions)===Number(draft.divisions)));
  $('rail-edo-name').textContent=r.tuning?.family==='equal'?r.tuning.label+' · '+r.tuning.stepCents.toFixed(2)+'¢ per step':'';
  $('rail-ji-preset').value=draft.jiPreset;
  if(document.activeElement!==$('rail-ji-ratios'))$('rail-ji-ratios').value=draft.ratios;
  $('rail-temp-preset').value=draft.temperamentPreset;
  const named=scaled();$('rail-temp-scale-row').hidden=!named;
  if(named){const own=namedScale(named,Number(draft.count));$('rail-temp-scale').replaceChildren(...named.scales.map(s=>el('option',s.name+(s.name.includes('[')?'':' · '+s.count),{value:String(s.count)})),...(own?[]:[el('option',draft.count+' notes',{value:''})]));$('rail-temp-scale').value=own?String(own.count):'';}
  if(document.activeElement!==$('rail-generator'))$('rail-generator').value=draft.generator;
  $('rail-temp-count').value=String(draft.count);$('rail-temp-down').value=String(draft.down);
  let gc='';try{gc=centsOf(parseIntervalText(draft.generator)).toFixed(2)+'¢';}catch{}
  $('rail-generator-cents').textContent=gc;
  // Scale
  $('rail-scale-section').hidden=!r.tuning;
  if(r.tuning){scaleOptions(r);degreeChips(r);}
  $('rail-scale-size').textContent=r.tuning?(r.scaleIndices?.length??r.tuning.size)+' of '+r.tuning.size+' notes':'';
  // Snap and notes
  const extras=extraRefs(s.value.project.context).length;
  $('rail-snap').checked=s.settings.snapSource==='tonal';$('rail-snap').disabled=!r.tuning&&!extras;
  $('rail-snap-target').textContent=r.scaleRef?'scale':'tuning';
  $('rail-others').textContent=r.others?r.others+' other reference'+(r.others===1?'':'s')+' in this project':'';
  if(r.foreignTuning)message('This project has its own “tuning” reference; edit it under Advanced references.');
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
  Object.assign(draft,{family:'just',period:'2/1',customPeriod:false,jiPreset:'',ratios,scale:null});
  apply('Odd-limit diamond');
 }});
 // The same choices for the phone's card and panel, which have asked already what tied notes do: 'follow' or 'preserve'.
 function change(patch,mode){
  answer=mode;
  try{
   if(patch.rootHz)setRoot(patch.rootHz);
   else if(patch.tuning){
    const {period,...tuning}=patch.tuning;Object.assign(draft,tuning,{period,customPeriod:!PERIOD_PRESETS.some(p=>p.ratio===period)});apply(patch.label);
   }
   else if(patch.divisions)setDivisions(patch.divisions);
   else if(patch.preset){const list=$(draft.family==='just'?'rail-ji-preset':'rail-temp-preset');list.value=patch.preset;list.dispatchEvent(new Event('change'));}
   else if(patch.family)$('rail-family').querySelector('[data-value='+patch.family+']').click();
  }finally{answer=null;}
 }
 setExpanded(false);sync(true);
 return Object.freeze({change,sync:()=>sync(),cancel:cancelPending,toggle:()=>setExpanded(!expanded(),{focus:true}),expanded,
  addOctave(divisions){
   if(!readRail(host.snapshot().value.project.context).tuning){
    draft.family='equal';draft.period='2/1';draft.customPeriod=false;draft.divisions=divisions;draft.scale=null;
    apply('Add '+divisions+'edo');return;
   }
   const before=host.snapshot(),plan=planExtraTuning(before.value.project.context,{family:'equal',value:divisions,period:'2/1'});
   onBegin();onCommit(host.prepareReference(plan.context,plan.options),'Add '+divisions+'edo');
   const now=host.snapshot();
   onSettings({pitchVisible:[...now.settings.pitchVisible,...plan.pairs],pitchTargets:[...now.settings.pitchTargets,...plan.pairs],snapSource:'tonal'});
   sync(true);
  },
  labelFor:member=>guideLabelFor(host.snapshot().value.project.context,member)});
}
