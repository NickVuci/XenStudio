// B.07.7 Lanes section of the Rhythm bar (was B.07.3 References). Every
// rhythmic reference grid is a lane: one row with its colour, name, time
// signature and subdivision chips, Show/Snap/Click toggles and a strip of its
// boundaries aligned with the piano roll. Click a beat in the strip to accent
// it; drag the strip to offset the lane. Per-level choices sit under the
// chevron. Show/Snap/Click and the lane's style are saved in the project's
// `guides` section (owner-approved schema extension, B.07.7d), so each change
// is one undoable edit. Signature, subdivision, offset, accents and lane
// additions are one `{kind:'rhythm'}` edit through the host's commit path.
// Changing a lane never moves notes. The exact grid form stays available
// under "Exact settings" for anything the chips cannot express.
import {withReferenceCollectionGrid,projectCollectionGuides,createReferenceCollection,secondsToBeat,canonicalBeat,nearestReferenceGuide} from 'xencore/rhythm';
import {
  gridLevels,strongestRole,formFromGrid,ID_PATTERN,planLevelAccents,planShiftGrid,planRotateGrid,planPolyrhythm,gridFromForm,planAddLevel,
  laneState,laneChoiceChange,laneChoiceLabel,readLane,signatureLabel,subdivisionLabel,planAddLane,planRemoveLane,LEVEL_NAMES,
  laneChoice,planRenameLane,subdivisionChoiceId,SUBDIVISION_CHOICES,planLane,MAX_METRE_TOP,METRE_BOTTOMS,groupingChoices,parsePulseGroups,
  planLaneOffset,accentLevel,laneDragStep,planLaneNudge,planAccentCycle,planAddPulses,withDefaultTempo,formatExact,readGuides,
  asReferenceCollection
} from 'xencore/project';
import {alignmentText,gridSummary,levelChain,REFINEMENT_MODES} from './rhythm-wording.mjs';
import {styleControls,guideColor} from './guides-panel.mjs';
const $=id=>document.getElementById(id);
const el=(tag,text,attrs={})=>{const n=document.createElement(tag);if(text!==undefined&&text!==null)n.textContent=text;for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);return n;};
const SVG='http://www.w3.org/2000/svg',svgEl=(tag,attrs)=>{const n=document.createElementNS(SVG,tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));return n;};
const TOGGLES=[['show','Show','Draw this lane’s lines'],['snap','Snap','Notes snap to this lane'],['click','Click','The metronome plays this lane']];
const TICK={cycle:1,meter:.78,group:.78,pulse:.58,subdivision:.32};
const STRIP_GUIDES=320,DRAG_PX=4;

/**
 * @param {object} o
 * @param {()=>object} o.snapshot host snapshot ({value, settings, settingsRevision})
 * @param {(label:string,fn:(doc)=>object)=>boolean} o.edit one undoable edit, errors reported by the host
 * @param {(plan:object,after?:()=>void)=>void} o.run commit a plan, through the rail's inline confirmation when it carries one
 * @param {(change:object,label:string)=>void} o.choose one undoable guides edit (lane choice or style)
 * @param {()=>({start:number,span:number,left:number,right:number}|null)} o.geometry plot time area in client px
 * @param {()=>boolean} o.expanded whether the Rhythm bar is open
 * @param {()=>{guides:boolean,snap:boolean,click:boolean}} o.functions the rail's master switches
 * @param {()=>void} o.onTempoLane toggle the tempo lane
 * @param {(text:string)=>void} o.onError
 */
export function createRhythmReferences({snapshot,edit,run,choose,geometry=()=>null,expanded=()=>true,functions=()=>({guides:true,snap:true,click:true}),onTempoLane=()=>{},onError=()=>{}}){
 const doc=()=>snapshot().value;
 const selected=()=>$('rhythm-grid-id').value.trim();
 let listKey=null,open=new Set(),pop=null,drag=null,loadedLaneId=null,loadedGrid=null;

 function message(text,error=false){$('rhythm-ref-message').textContent=text;$('rhythm-ref-message').dataset.error=String(error);if(error&&text)onError(text);}
 function attempt(make,after){
  message('');
  let plan;try{plan=make(doc());}catch(e){message(e.message,true);return;}
  if(!plan){message('No change.');return;}
  run(plan,after);
 }
 function popFocusTarget(){
   const active=document.activeElement,box=active?.closest('.rhythm-lane-pop');
  if(!box)return null;
  const sub=active.getAttribute('data-sub');
  if(sub!==null)return ()=>[...document.querySelectorAll('.rhythm-lane-pop [data-sub]')].find(n=>n.getAttribute('data-sub')===sub);
  const field=active.getAttribute('data-guide-field');
  if(field)return ()=>[...document.querySelectorAll('.rhythm-lane-pop [data-guide-field]')].find(n=>n.getAttribute('data-guide-field')===field);
  const label=active.getAttribute('aria-label');
  if(label)return ()=>[...document.querySelectorAll('.rhythm-lane-pop [aria-label]')].find(n=>n.getAttribute('aria-label')===label);
  const group=active.closest('[role="radiogroup"]');
  if(group&&active.getAttribute('role')==='radio'){
   const groupLabel=group.getAttribute('aria-label'),index=[...group.querySelectorAll('[role="radio"]')].indexOf(active);
   return ()=>[...document.querySelectorAll('.rhythm-lane-pop [role="radiogroup"]')].find(n=>n.getAttribute('aria-label')===groupLabel)?.querySelectorAll('[role="radio"]')[index];
  }
  if(active.classList.contains('rhythm-lane-done'))return ()=>document.querySelector('.rhythm-lane-pop .rhythm-lane-done');
  const controls=[...box.querySelectorAll('button,input,select,textarea')],index=controls.indexOf(active);
  return index<0?null:()=>document.querySelectorAll('.rhythm-lane-pop button,.rhythm-lane-pop input,.rhythm-lane-pop select,.rhythm-lane-pop textarea')[index];
 }
 function restorePopFocus(target){target?.()?.focus({preventScroll:true});}
 function chooseFromPop(change,label){
  const target=popFocusTarget();choose(change,label);restorePopFocus(target);
 }

 // ---- Lanes ------------------------------------------------------------------
 function laneColor(d,id,index){return guideColor(readGuides(d.guides).rhythm[id],index,'rhythm');}
 function toggle(d,e,kind,label,help){
  const state=laneState(d,e.id,kind);
  const b=el('button',label,{type:'button',class:'rhythm-lane-toggle','data-lane-toggle':kind,'data-grid':e.id,'aria-pressed':state==='mixed'?'mixed':String(state==='on'),
   'aria-label':label+' lane '+e.id+(state==='mixed'?' (some levels)':''),title:help+(state==='mixed'?' (some levels only)':'')});
  b.addEventListener('click',()=>{const on=state!=='on';message('');choose(laneChoiceChange(doc(),e.id,kind,on),laneChoiceLabel(e.id,kind,on));});
  return b;
 }
 function chip(text,kind,e,attrs={}){
  const isOpen=pop?.id===e.id&&pop.kind===kind;
  const b=el('button',text,{type:'button',class:'rhythm-chip rhythm-lane-chip','data-lane-chip':kind,'data-grid':e.id,'aria-expanded':String(isOpen),...attrs});
  b.addEventListener('click',()=>{pop=isOpen?null:{id:e.id,kind};if(!isOpen)select(e.id,{focus:false,keepPop:true});listKey=null;renderList();focusPop();});
  return b;
 }
 function renderList(){
  if($('rhythm-section-references').hidden){listKey=null;return;}
  const s=snapshot(),d=s.value,c=d.rhythm,f=functions(),key=[c,d.guides,s.settingsRevision,selected(),[...open].join(),pop&&pop.id+':'+pop.kind,f.guides,f.snap,f.click];
  if(listKey&&key.every((v,i)=>v===listKey[i]))return;
  listKey=key;
  const root=$('rhythm-targets'),rail=$('rhythm-panel');root.replaceChildren();
  rail.dataset.masterGuides=String(f.guides);rail.dataset.masterSnap=String(f.snap);rail.dataset.masterClick=String(f.click);
  // A master switch that is on while no lane uses it is flagged, not silently inert.
  const any=(c?.grids.length??0)>0,empty={Guides:!s.settings.rhythmVisible.length,Snap:!s.settings.rhythmTargets.length,Click:!s.settings.rhythmClick.length};
  for(const [word,id] of [['Guides','rhythm-show'],['Snap','rhythm-snap'],['Click','rhythm-click']]){
   const label=$(id).closest('label'),flag=any&&empty[word];label.dataset.empty=String(flag);
   label.title=flag?'No lane has '+word+' on: turn it on for a lane under Lanes.':'';
  }
  if(!c||!c.grids.length){root.append(el('p','No lanes yet. Choose a metre above, or add a lane below.',{class:'subtle'}));renderAdd();return;}
  const pick=selected();
  c.grids.forEach((e,index)=>{
   const lane=readLane(e.grid),color=laneColor(d,e.id,index),expandedLevels=open.has(e.id);
   const card=el('div',null,{class:'rhythm-grid-card rhythm-lane','data-grid':e.id,'data-selected':String(e.id===pick),role:'listitem',style:'--lane-color:'+color});
   const head=el('div',null,{class:'rhythm-grid-head rhythm-lane-head'});
   const chev=el('button',expandedLevels?'▾':'▸',{type:'button',class:'rhythm-lane-chevron','aria-expanded':String(expandedLevels),'aria-label':'Levels of lane '+e.id,title:'Show, Snap and Click for each level'});
   chev.addEventListener('click',()=>{open.has(e.id)?open.delete(e.id):open.add(e.id);listKey=null;renderList();});
   const swatch=el('button','',{type:'button',class:'rhythm-lane-swatch','data-lane-chip':'style','data-grid':e.id,'aria-expanded':String(pop?.id===e.id&&pop.kind==='style'),'aria-label':'Name and style of lane '+e.id,title:'Name, colour and line style'});
   swatch.addEventListener('click',()=>{const isOpen=pop?.id===e.id&&pop.kind==='style';pop=isOpen?null:{id:e.id,kind:'style'};listKey=null;renderList();focusPop();});
   const title=el('button',e.id,{type:'button',class:'rhythm-target-heading','data-grid-action':'edit','data-grid':e.id,'aria-pressed':String(e.id===pick),'aria-label':'Select lane '+e.id,title:gridSummary(e)});
   title.addEventListener('click',()=>select(e.id,{focus:false}));
   const sig=lane?chip(signatureLabel(lane),'signature',e,{'aria-label':'Time signature of lane '+e.id+': '+signatureLabel(lane)}):
    el('button','Custom',{type:'button',class:'rhythm-chip rhythm-lane-chip','data-lane-chip':'custom','data-grid':e.id,'aria-label':'Lane '+e.id+' is a custom grid: edit its exact settings'});
   if(!lane)sig.addEventListener('click',()=>{select(e.id,{focus:false});const x=$('rhythm-exact');x.open=true;x.scrollIntoView({block:'nearest'});});
   head.append(chev,swatch,title,sig);
   if(lane)head.append(chip(subdivisionLabel(lane.sub),'subdivision',e,{'aria-label':'Subdivision of lane '+e.id+': '+subdivisionLabel(lane.sub)}));
   const toggles=el('span',null,{class:'rhythm-lane-toggles',role:'group','aria-label':'Lane '+e.id+' functions'});
   for(const [kind,label,help] of TOGGLES)toggles.append(toggle(d,e,kind,label,help));
   const dup=el('button','⧉',{type:'button','data-grid-action':'duplicate','data-grid':e.id,'aria-label':'Duplicate grid '+e.id,title:'Duplicate lane'});
   dup.addEventListener('click',()=>attempt(x=>planAddLane(x,{kind:'duplicate',fromId:e.id}),()=>{}));
   const rm=el('button','✕',{type:'button','data-grid-action':'remove','data-grid':e.id,'aria-label':'Remove grid '+e.id,title:'Remove lane (notes never move)'});
   rm.addEventListener('click',()=>attempt(x=>planRemoveLane(x,e.id)));
   head.append(toggles,dup,rm);
   const strip=svgEl('svg',{class:'rhythm-lane-strip','data-grid':e.id,role:'img','aria-label':'Lane '+e.id+' over the visible time. Click a beat to accent it; drag to offset the lane.'});
   wireStrip(strip,e.id);
   card.append(head,strip);
   // Levels: per-level Show/Snap/Click (session selectors' qualified IDs are unchanged).
   const levels=el('div',null,{class:'rhythm-lane-levels'});levels.hidden=!expandedLevels;
   levels.append(el('div',levelChain(e.grid),{class:'rhythm-grid-chain subtle'}));
   for(const l of gridLevels(e.grid)){
    const row=el('div',null,{class:'rhythm-target-row','data-role':l.role});
    // Standard levels read musically (Bar, Beat, Group, Subdivision); others keep their ID.
    const standard=['cycle','pulse','group','subdivision'].includes(l.id),name=standard?LEVEL_NAMES[l.role]??l.id:l.id;
    row.append(el('span',name,{style:'--depth:'+l.depth,title:'Level '+l.id+' · '+l.count+(l.count===1?' step':' steps')+' per bar'}));
    for(const [kind,label] of TOGGLES){
     const wrap=el('label'),box=el('input',null,{type:'checkbox'});
     box.checked=laneChoice(d,e.id,l.id,kind);
     box.dataset.gridId=e.id;box.dataset.levelId=l.id;box.dataset.rhythmTarget=kind==='show'?'show':kind;box.setAttribute('aria-label',e.id+' '+l.id+' '+(kind==='show'?'View':label));
     wrap.append(box,document.createTextNode(label));row.append(wrap);
     box.addEventListener('change',()=>{message('');choose(laneChoiceChange(doc(),e.id,kind,box.checked,[l.id]),laneChoiceLabel(e.id,kind,box.checked,name));});
    }
    levels.append(row);
   }
   card.append(levels);
   if(pop?.id===e.id)card.append(renderPop(d,e,lane,index));
   root.append(card);
  });
  renderAdd();
  draw();
 }
 function focusPop(){queueMicrotask(()=>document.querySelector('.rhythm-lane-pop [data-autofocus]')?.focus({preventScroll:true}));}

 // ---- Popovers: signature, subdivision, name and style ------------------------------
 function apply(make){
  const target=popFocusTarget();
  attempt(make,()=>{listKey=null;renderList();restorePopFocus(target);});
 }
 function renderPop(d,e,lane,index){
  const box=el('div',null,{class:'rhythm-lane-pop','data-pop':pop.kind,role:'group','aria-label':(pop.kind==='style'?'Name and style':pop.kind==='signature'?'Time signature':'Subdivision')+' of lane '+e.id});
  const close=el('button','Done',{type:'button',class:'rhythm-lane-done'});close.addEventListener('click',()=>{const id=pop.id,kind=pop.kind;pop=null;listKey=null;renderList();document.querySelector('.rhythm-lane[data-grid="'+CSS.escape(id)+'"] [data-lane-chip="'+kind+'"]')?.focus();});
  box.addEventListener('keydown',ev=>{if(ev.key==='Escape'&&!ev.isComposing){ev.preventDefault();ev.stopPropagation();close.click();}});
  if(pop.kind==='style'){
   const nameRow=el('label',null,{class:'rhythm-pop-row'});nameRow.append(el('span','Name'));
   const name=el('input',null,{value:e.id,maxlength:'64',spellcheck:'false',autocomplete:'off','aria-label':'Name of lane '+e.id,'data-autofocus':''});name.value=e.id;
   const rename=()=>{if(name.value.trim()===e.id)return;let plan;attempt(x=>(plan=planRenameLane(x,e.id,name.value)),()=>{if(plan){pop={id:plan.gridId,kind:'style'};if(open.delete(e.id))open.add(plan.gridId);select(plan.gridId,{focus:false,keepPop:true});focusPop();}});};
   name.addEventListener('keydown',ev=>{if(ev.key==='Enter'&&!ev.isComposing){ev.preventDefault();rename();}});name.addEventListener('change',rename);
   nameRow.append(name);
   const style=el('div',null,{class:'guide-row rhythm-pop-row','data-guide-kind':'rhythm','data-guide-id':e.id});
   style.append(el('span','Look'),styleControls({kind:'rhythm',id:e.id,style:readGuides(d.guides).rhythm[e.id]??null,index,change:chooseFromPop}));
   box.append(nameRow,style,close);return box;
  }
  if(pop.kind==='subdivision'){
   const row=el('div',null,{class:'rhythm-pop-row rhythm-chip-row',role:'radiogroup','aria-label':'Subdivision'});
   const current=subdivisionChoiceId(lane.sub);
   for(const c of SUBDIVISION_CHOICES){
    const b=el('button',c.label,{type:'button',role:'radio','aria-checked':String(current===c.id),'data-sub':c.id});if(current===c.id)b.dataset.autofocus='';
    b.addEventListener('click',()=>apply(x=>planLane(x,e.id,{sub:c.count?{count:c.count}:c.weights?{weights:[...c.weights]}:null},'Subdivide lane '+e.id+' '+c.label)));
    row.append(b);
   }
   const custom=el('label',null,{class:'rhythm-pop-row'});custom.append(el('span','Custom weights'));
   const w=el('input',null,{placeholder:'3,2 or 1,1,2',spellcheck:'false',autocomplete:'off','aria-label':'Custom subdivision weights of lane '+e.id});
   if(current==='custom')w.value=lane.sub.weights?lane.sub.weights.join(','):'';
   w.addEventListener('keydown',ev=>{if(ev.key==='Enter'&&!ev.isComposing){ev.preventDefault();const parts=w.value.split(/[\s,:]+/).filter(Boolean);
    apply(x=>{if(!parts.length||parts.some(p=>!/^\d+(\/\d+)?$/.test(p)||/^0+(\/|$)/.test(p)))throw new RangeError('Enter positive whole-number weights, for example 3,2.');return planLane(x,e.id,{sub:{weights:parts}},'Subdivide lane '+e.id+' '+parts.join(':'));});}});
   custom.append(w);box.append(row,custom,close);return box;
  }
  // Signature: time signature or N pulses over a span; grouping; offset.
  const mode=el('div',null,{class:'rhythm-pop-row rhythm-chip-row',role:'radiogroup','aria-label':'Lane kind'});
  for(const [m,label] of [['signature','Time signature'],['span','Pulses in a span']]){
   const b=el('button',label,{type:'button',role:'radio','aria-checked':String(lane.mode===m)});
   b.addEventListener('click',()=>{if(lane.mode!==m)apply(x=>planLane(x,e.id,{mode:m},'Change lane '+e.id+' to '+label.toLowerCase()));});
   mode.append(b);
  }
  box.append(mode);
  if(lane.mode==='signature'){
   const top=el('div',null,{class:'rhythm-pop-row'});top.append(el('span','Top'));
   const minus=el('button','−',{type:'button','aria-label':'One fewer beat in the bar'}),plus=el('button','+',{type:'button','aria-label':'One more beat in the bar'});
   const n=el('input',null,{type:'number',min:'1',max:String(MAX_METRE_TOP),step:'1','aria-label':'Beats in the bar (top number) of lane '+e.id,'data-autofocus':''});n.value=String(lane.top);
   const setTop=v=>apply(x=>planLane(x,e.id,{top:v},'Time signature of '+e.id+' '+v+'/'+lane.bottom));
   minus.addEventListener('click',()=>lane.top>1&&setTop(lane.top-1));plus.addEventListener('click',()=>lane.top<MAX_METRE_TOP&&setTop(lane.top+1));
   n.addEventListener('change',()=>{const v=n.valueAsNumber;if(Number.isInteger(v)&&v>=1&&v<=MAX_METRE_TOP&&v!==lane.top)setTop(v);else n.value=String(lane.top);});
   top.append(minus,n,plus);
   const bottom=el('div',null,{class:'rhythm-pop-row rhythm-chip-row',role:'radiogroup','aria-label':'Beat unit (bottom number)'});bottom.append(el('span','Bottom'));
   for(const b of METRE_BOTTOMS){
    const x=el('button',String(b),{type:'button',role:'radio','aria-checked':String(lane.bottom===b),title:b===4?'♩ = one beat':b===8?'♪ = half a beat':b===16?'sixteenth = a quarter beat':b===2?'half note = two beats':'whole note = four beats'});
    x.addEventListener('click',()=>{if(lane.bottom!==b)apply(d=>planLane(d,e.id,{bottom:b},'Time signature of '+e.id+' '+lane.top+'/'+b));});
    bottom.append(x);
   }
   box.append(top,bottom);
   const choices=groupingChoices(lane.top),current=lane.groups?lane.groups.join('+'):'none';
   const grouping=el('div',null,{class:'rhythm-pop-row rhythm-chip-row',role:'radiogroup','aria-label':'Grouping of the beats'});grouping.append(el('span','Grouping'));
   for(const g of [null,...choices]){
    const text=g?g.join('+'):'none',b=el('button',text,{type:'button',role:'radio','aria-checked':String(current===text)});
    b.addEventListener('click',()=>{if(current!==text)apply(x=>planLane(x,e.id,{groups:g},'Group lane '+e.id+' '+text));});
    grouping.append(b);
   }
   const own=el('input',null,{placeholder:'3+3+2',spellcheck:'false',autocomplete:'off','aria-label':'Other grouping of lane '+e.id});
   if(lane.groups&&!choices.some(g=>g.join('+')===current))own.value=current;
   own.addEventListener('keydown',ev=>{if(ev.key==='Enter'&&!ev.isComposing){ev.preventDefault();apply(x=>planLane(x,e.id,{groups:parsePulseGroups(own.value,lane.top)},'Group lane '+e.id+' '+own.value.trim()));}});
   grouping.append(own);box.append(grouping);
   const felt=lane.bottom!==4?el('p',lane.top+'/'+lane.bottom+': one bar is '+formatExact(canonicalBeat(String(lane.top*4)+'/'+lane.bottom))+' ♩ beats.',{class:'subtle'}):null;
   if(felt)box.append(felt);
  }else{
   const row=el('div',null,{class:'rhythm-pop-row'});row.append(el('span','Pulses'));
   const n=el('input',null,{type:'number',min:'1',max:'4096',step:'1','aria-label':'Pulses in the span of lane '+e.id,'data-autofocus':''});n.value=String(lane.count);
   n.addEventListener('change',()=>{const v=n.valueAsNumber;if(Number.isInteger(v)&&v>=1&&v!==lane.count)apply(x=>planLane(x,e.id,{count:v},'Lane '+e.id+' '+v+' pulses'));else n.value=String(lane.count);});
   const span=el('input',null,{inputmode:'decimal',spellcheck:'false',autocomplete:'off','aria-label':'Span in beats of lane '+e.id});span.value=formatExact(lane.period);
   span.addEventListener('keydown',ev=>{if(ev.key==='Enter'&&!ev.isComposing){ev.preventDefault();apply(x=>planLane(x,e.id,{period:span.value.trim()},'Lane '+e.id+' span'));}});
   span.addEventListener('change',()=>{if(span.value.trim()!==formatExact(lane.period))apply(x=>planLane(x,e.id,{period:span.value.trim()},'Lane '+e.id+' span'));});
   row.append(n,el('span','over'),span,el('span','♩ beats'));
   const against=el('div',null,{class:'rhythm-pop-row rhythm-chip-row'});against.append(el('span','Fit to'));
   for(const o of d.rhythm.grids)if(o.id!==e.id){
    const b=el('button','bar of '+o.id+' ('+formatExact(o.grid.period)+')',{type:'button'});
    b.addEventListener('click',()=>apply(x=>planLane(x,e.id,{period:o.grid.period},'Fit lane '+e.id+' to '+o.id)));against.append(b);
   }
   box.append(row);if(against.children.length>1)box.append(against);
  }
  const start=el('label',null,{class:'rhythm-pop-row'});start.append(el('span','Starts at'));
  const origin=el('input',null,{inputmode:'decimal',spellcheck:'false',autocomplete:'off','aria-label':'Offset in beats of lane '+e.id});origin.value=formatExact(lane.origin);
  const setOrigin=()=>{if(origin.value.trim()!==formatExact(lane.origin))apply(x=>planLaneOffset(x,e.id,origin.value));};
  origin.addEventListener('keydown',ev=>{if(ev.key==='Enter'&&!ev.isComposing){ev.preventDefault();setOrigin();}});origin.addEventListener('change',setOrigin);
  start.append(origin,el('span','♩ beats · or drag the strip',{class:'subtle'}));
  box.append(start,close);
  return box;
 }

 // ---- Aligned strips --------------------------------------------------------
 function stripGeometry(svg){
  const g=geometry();if(!g)return null;
  const r=svg.getBoundingClientRect();if(!r.width||!r.height)return null;
  const left=g.left-r.left,right=g.right-r.left,width=right-left;if(!(width>1))return null;
  return {...g,width:r.width,height:r.height,x:t=>left+(t-g.start)/g.span*(right-left),t:px=>g.start+(px-left)/(right-left)*g.span,left,right};
 }
 function draw(){
  if(!expanded()||$('rhythm-section-references').hidden)return;
  const d=doc(),map=d.project.tempoMap;
  for(const svg of document.querySelectorAll('.rhythm-lane-strip')){
   const id=svg.dataset.grid,e=d.rhythm?.grids.find(x=>x.id===id);svg.replaceChildren();
   const g=stripGeometry(svg);if(!e||!map||!g)continue;
   svg.setAttribute('viewBox','0 0 '+g.width+' '+g.height);
   svg.append(svgEl('rect',{x:Math.max(0,g.left),y:0,width:Math.max(0,Math.min(g.width,g.right)-Math.max(0,g.left)),height:g.height,class:'rhythm-strip-bg'}));
   const group=svgEl('g',{class:'rhythm-strip-ticks'});
   if(drag?.id===id&&drag.dx)group.setAttribute('transform','translate('+drag.dx+' 0)');
   const one=createReferenceCollection([{id,grid:e.grid}]);
   let guides=[];
   const levels=['cycle',...e.grid.levels.map(l=>l.id)];
   for(let keep=levels.length;keep>=1;keep--){
    try{guides=projectCollectionGuides(one,map,g.start,g.start+g.span,{maxGuides:STRIP_GUIDES,selection:levels.slice(0,keep).map(levelId=>({gridId:id,levelId}))});break;}catch{guides=[];}
   }
   const accentId=accentLevel(e.grid)?.id;
   for(const guide of guides){
    const x=g.x(guide.seconds);if(x<g.left-1||x>g.right+1)continue;
    const role=strongestRole(guide.members.map(m=>m.role)),h=TICK[role]??.4,y0=g.height-2-(g.height-8)*h;
    const a=guide.members.find(m=>m.levelId===accentId);
    group.append(svgEl('line',{x1:x,x2:x,y1:y0,y2:g.height-2,class:'rhythm-strip-tick role-'+role,'data-beat':guide.beat}));
    if(a?.accent==='2/1')group.append(svgEl('circle',{cx:x+3.5,cy:Math.max(3.5,y0),r:2.6,class:'rhythm-strip-accent','data-beat':guide.beat}));
    else if(a?.accent==='0/1')group.append(svgEl('circle',{cx:x+3.5,cy:Math.max(3.5,y0),r:2.4,class:'rhythm-strip-silent','data-beat':guide.beat}));
   }
   svg.append(group);
  }
 }
 function wireStrip(svg,id){
  svg.addEventListener('pointerdown',ev=>{
   if(ev.button!==0)return;
   const g=stripGeometry(svg);if(!g)return;
   const r=svg.getBoundingClientRect();
   drag={id,pointer:ev.pointerId,svg,x:ev.clientX-r.left,dx:0,moved:false,start:g.t(ev.clientX-r.left),geometry:g,revision:snapshot().revision};
   svg.setPointerCapture(ev.pointerId);
   addEventListener('keydown',escape,true);
  });
  svg.addEventListener('pointermove',ev=>{
   if(drag?.pointer!==ev.pointerId)return;
   const r=svg.getBoundingClientRect(),dx=ev.clientX-r.left-drag.x;
   if(!drag.moved&&Math.abs(dx)<DRAG_PX)return;
   drag.moved=true;drag.dx=dx;draw();
  });
  const end=(ev,commit)=>{
   if(drag?.pointer!==ev.pointerId)return;
   const d0=drag;drag=null;removeEventListener('keydown',escape,true);
   if(d0.svg.hasPointerCapture(d0.pointer))d0.svg.releasePointerCapture(d0.pointer);
   if(!commit){draw();return;}
   const d=doc(),e=d.rhythm?.grids.find(x=>x.id===id),map=d.project.tempoMap;if(!e||!map){draw();return;}
   if(d0.moved){
    const t1=d0.geometry.t(d0.x+d0.dx),beats=secondsToBeat(map,t1)-secondsToBeat(map,d0.start);
    const step=laneDragStep(e.grid),[n,dd]=step.split('/').map(Number),steps=Math.round(beats/(n/dd));
    if(!steps){draw();message('Drag further to offset the lane by one step ('+formatExact(step)+' ♩).');return;}
    attempt(x=>planLaneNudge(x,id,step,steps));draw();return;
   }
   // A click: the nearest accentable tick within 6 px cycles its accent.
   const tick=nearestTick(svg,d0.x);
   if(!tick){draw();return;}
   const level=accentLevel(e.grid);if(!level){draw();return;}
   let member;
   try{
    const guide=nearestReferenceGuide(e.grid,tick,{levelIds:[level.id]});
    if(canonicalBeat(guide.beat)!==canonicalBeat(tick)){draw();return;}
    member=guide.members.find(m=>m.levelId===level.id);
   }catch(error){message(error.message,true);draw();return;}
   if(!member){draw();return;}
   select(id,{focus:false,keepPop:true});
   attempt(x=>planAccentCycle(x,id,level.id,member.stepIndex));
  };
  svg.addEventListener('pointerup',ev=>end(ev,true));
  for(const type of ['pointercancel','lostpointercapture'])svg.addEventListener(type,ev=>end(ev,false));
 }
 function escape(ev){
  if(ev.key!=='Escape'||ev.isComposing||!drag)return;
  ev.preventDefault();ev.stopPropagation();cancelGesture(true);
 }
 function cancelGesture(announce=false){
  const current=drag;if(!current)return;
  drag=null;removeEventListener('keydown',escape,true);
  if(current.svg.hasPointerCapture(current.pointer))current.svg.releasePointerCapture(current.pointer);
  draw();if(announce)message('Lane drag cancelled.');
 }
 function nearestTick(svg,x){
  let best=null,dist=6;
  for(const t of svg.querySelectorAll('.rhythm-strip-tick')){const dx=Math.abs(Number(t.getAttribute('x1'))-x);if(dx<=dist){dist=dx;best=t.dataset.beat;}}
  return best;
 }

 // ---- Add a lane -----------------------------------------------------------------
 function renderAdd(){
  const d=doc(),grids=d.rhythm?.grids??[],against=$('rhythm-poly-against'),was=against.value;
  against.replaceChildren(el('option','beats (enter below)',{value:''}),...grids.map(e=>el('option','bar of '+e.id+' ('+formatExact(e.grid.period)+' ♩)',{value:e.id})));
  against.value=grids.some(e=>e.id===was)?was:'';
  syncSpan();
  $('rhythm-add-duplicate').disabled=!grids.some(e=>e.id===selected());
  $('rhythm-add-signature').textContent=grids.length?'+ Time signature':'+ 4/4 lane';
 }
 function syncSpan(){
  const e=doc().rhythm?.grids.find(x=>x.id===$('rhythm-poly-against').value);
  if(e)$('rhythm-poly-span').value=formatExact(e.grid.period);
  $('rhythm-poly-span').readOnly=!!e;
 }
 $('rhythm-poly-against').addEventListener('change',syncSpan);
 $('rhythm-add-signature').addEventListener('click',()=>{let plan;attempt(d=>(plan=planAddLane(d,{kind:'signature',fromId:selected()||null})),()=>{select(plan.gridId,{focus:false});pop={id:plan.gridId,kind:'signature'};listKey=null;renderList();focusPop();});});
 $('rhythm-add-duplicate').addEventListener('click',()=>{let plan;attempt(d=>(plan=planAddLane(d,{kind:'duplicate',fromId:selected()})),()=>select(plan.gridId,{focus:false}));});
 $('rhythm-lanes-tempo').addEventListener('click',()=>onTempoLane());

 // ---- Selected lane: exact settings -----------------------------------------------
 // Selecting a lane always loads its fields (audit F3), so Replace never
 // rebuilds it from another lane's leftover values.
 function loadFields(){
  const id=selected(),e=doc().rhythm?.grids.find(g=>g.id===id);
  if(!e){loadedLaneId=id;loadedGrid=null;return;}
  loadedLaneId=id;loadedGrid=e.grid;
  const {fields,dropped,unsupported,unaccented}=formFromGrid(e);
  for(const [k,id] of Object.entries({period:'rhythm-period',origin:'rhythm-origin',weights:'rhythm-weights',groups:'rhythm-groups',subweights:'rhythm-subweights'}))$(id).value=fields[k];
  const lost=[dropped.length?'levels '+dropped.join(', ')+' would be dropped':'',unaccented.length?'accents on '+unaccented.join(', ')+' would be cleared':'',unsupported.length?'level roles or parent relationships on '+unsupported.join(', ')+' would change':''].filter(Boolean);
  $('rhythm-exact-note').textContent=lost.length?'These fields cannot express all of '+e.id+': '+lost.join('; ')+'. Replace would change it (Undo restores it).':'';
 }
 function renderEditor(){
  const d=doc(),c=d.rhythm,id=selected(),e=c?.grids.find(g=>g.id===id),mapped=!!d.project.tempoMap;
  $('rhythm-exact-lane').textContent=e?' · '+e.id+': '+formatExact(e.grid.period)+' ♩, '+levelChain(e.grid):ID_PATTERN.test(id)&&id!=='cycle'?' · new lane '+id:'';
  $('rhythm-grid-upsert').textContent=e?'Replace '+e.id:'Add lane';
  for(const b of ['rhythm-accent-apply','rhythm-shift-apply','rhythm-rotate-apply','rhythm-level-add'])$(b).disabled=!e||!mapped;
  $('rhythm-grid-upsert').disabled=!mapped;
  const levels=e?gridLevels(e.grid):[];
  $('rhythm-parent-options').replaceChildren(...levels.map(l=>el('option',null,{value:l.id})));
  const accentField=$('rhythm-accent-level'),was=accentField.value;
  accentField.replaceChildren(...levels.slice(1).map(l=>el('option',l.id+' ('+l.count+' steps)',{value:l.id})));
  if(levels.some(l=>l.id===was))accentField.value=was;
  accentField.disabled=!e||levels.length<2;
 }
 function select(id,{focus=true,keepPop=false}={}){
  if(!keepPop&&pop&&pop.id!==id)pop=null;
  $('rhythm-grid-id').value=id;listKey=null;message('');loadFields();renderList();renderEditor();loadAccents();
  if(focus)document.querySelector('#rhythm-targets [data-grid-action="edit"][data-grid="'+CSS.escape(id)+'"]')?.focus({preventScroll:false});
 }
 function loadAccents(){
  const e=doc().rhythm?.grids.find(g=>g.id===selected()),l=e?.grid.levels.find(x=>x.id===$('rhythm-accent-level').value);
  $('rhythm-accents').value=l?.accents?l.accents.map(formatExact).join(','):'';
 }
 $('rhythm-grid-id').addEventListener('input',()=>{listKey=null;message('');if(doc().rhythm?.grids.some(g=>g.id===selected()))loadFields();renderList();renderEditor();loadAccents();});
 $('rhythm-accent-level').addEventListener('change',loadAccents);
 $('rhythm-refinement-mode').replaceChildren(...REFINEMENT_MODES.map(m=>el('option',m.label,{value:m.id})));
 $('rhythm-refinement-mode').addEventListener('change',()=>{$('rhythm-refinement').placeholder=REFINEMENT_MODES.find(m=>m.id===$('rhythm-refinement-mode').value).placeholder;});
 $('rhythm-accent-apply').addEventListener('click',()=>attempt(d=>planLevelAccents(d,selected(),$('rhythm-accent-level').value,$('rhythm-accents').value)));
 $('rhythm-shift-apply').addEventListener('click',()=>attempt(d=>planShiftGrid(d,selected(),$('rhythm-shift').value)));
 $('rhythm-rotate-apply').addEventListener('click',()=>attempt(d=>planRotateGrid(d,selected(),$('rhythm-rotate').value)));
 // Pulses: a ratio (3:2) adds one lane per stream over the span; a single
 // number (3) adds one lane of that many pulses over the span.
 $('rhythm-poly-add').addEventListener('click',()=>{
  let plan;const ratio=$('rhythm-poly-ratio').value.trim(),against=$('rhythm-poly-against').value,span=$('rhythm-poly-span').value;
  if(/^\d+$/.test(ratio)){
   attempt(d=>(plan=against?planAddLane(d,{kind:'pulses',fromId:against,count:Number(ratio)}):planAddPulses(d,Number(ratio),span)),()=>select(plan.gridId,{focus:false}));
   return;
  }
  attempt(d=>(plan=withDefaultTempo(d,planPolyrhythm(d,ratio,span))),()=>select(plan.gridIds[0],{focus:false}));
 });
 for(const id of ['rhythm-poly-ratio','rhythm-poly-span','rhythm-accents','rhythm-shift','rhythm-rotate']){
  const button={'rhythm-poly-ratio':'rhythm-poly-add','rhythm-poly-span':'rhythm-poly-add','rhythm-accents':'rhythm-accent-apply','rhythm-shift':'rhythm-shift-apply','rhythm-rotate':'rhythm-rotate-apply'}[id];
  $(id).addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();$(button).click();}});
 }
 $('rhythm-grid-upsert').addEventListener('click',()=>edit(doc().rhythm?.grids.some(g=>g.id===selected())?'Add / replace rhythmic grid':'Add / replace rhythmic grid',d=>{
  const id=$('rhythm-grid-id').value.trim();
  const g=gridFromForm({period:$('rhythm-period').value.trim(),origin:$('rhythm-origin').value.trim(),weights:$('rhythm-weights').value,groups:$('rhythm-groups').value,subweights:$('rhythm-subweights').value});
  return {kind:'rhythm',rhythm:withReferenceCollectionGrid(asReferenceCollection(d.rhythm),id,g)};
 }));
 $('rhythm-level-add').addEventListener('click',()=>edit('Append rhythmic subdivision',d=>{
  const id=$('rhythm-grid-id').value.trim();
  if(!asReferenceCollection(d.rhythm).grids.some(e=>e.id===id))throw new RangeError('Unknown grid ID.');
  return planAddLevel(d,id,$('rhythm-parent').value,$('rhythm-level-id').value,$('rhythm-refinement-mode').value,$('rhythm-refinement').value).command;
 }));

 function sync(){
  const d=doc();
  if(pop&&!d.rhythm?.grids.some(e=>e.id===pop.id))pop=null;
  if(pop&&pop.kind!=='style'){
   const e=d.rhythm?.grids.find(x=>x.id===pop.id);
   if(!e||!readLane(e.grid))pop=null;
  }
  for(const id of [...open])if(!d.rhythm?.grids.some(e=>e.id===id))open.delete(id);
  const id=selected(),e=d.rhythm?.grids.find(g=>g.id===id);
  const gridChanged=loadedLaneId!==id||loadedGrid!==e?.grid;
  if(gridChanged)loadFields();
  renderList();renderEditor();
  if(gridChanged)loadAccents();
  $('rhythm-alignment').textContent=alignmentText(d.rhythm);
  $('rhythm-lanes-tempo').setAttribute('aria-pressed',String($('rhythm-tempo-lane-toggle').checked));
 }
 /** Whole-project replacement: forget the list cache and open panels. */
 function reset(){cancelGesture();listKey=null;pop=null;open.clear();loadedLaneId=null;loadedGrid=null;message('');sync();}
 /** Open the levels of a lane (per-level Show/Snap/Click). */
 function openLevels(id){open.add(id);listKey=null;renderList();}
 function activate(){listKey=null;renderList();draw();}
 return Object.freeze({sync,reset,select,draw,openLevels,focusLevels(id){open.clear();openLevels(id);},activate,cancelGesture,invalidate:()=>{listKey=null;}});
}
