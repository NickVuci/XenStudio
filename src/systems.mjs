/* eslint-env browser */
import {simpleRhythm} from './simple-rhythm.mjs';
import {readGuides,tonalStyleKeys,tonalStyleKey,readLane,signatureLabel,planAddLane} from 'xencore/project';
import {guideColor} from './guides-panel.mjs';
import {installMenu} from './menu.mjs';
import {isPhone} from './phone.mjs';
import {createPhoneCard} from './phone-card.mjs';
import {createRhythmBoard} from './rhythm-board.mjs';
import {createTuningPanel} from './tuning-panel.mjs';
import {identifyTuning} from 'xencore/project';
import {describeSystem} from './guide-editor.mjs';
/** 31-EDO as 31edo. */
export const shortName=label=>label.replace(/^(\d+)-EDO$/,'$1edo');
// A scale and its tuning, as short as they can be said: Blackjack · 31edo, Orwell[22] · CWE.
const tunedName=(label,tuned)=>{const [name,scale]=label.split(' · ');return (/^\d+$/.test(scale)?name+'['+scale+']':scale)+(tuned.divisions?' · '+tuned.divisions+'edo':tuned.id==='own'?'':tuned.group==='pure'?' · pure '+tuned.label:' · '+tuned.label);};

export function installSystems({host,progression,choice,commit,edit,undo,settings,replay,pitch,rhythm,lanes,sound,focus,status,onTuned,tracks}) {
 const $=id=>document.getElementById(id);
 let activeBeat=null,now={pitch:[],beat:[]};   // the tunings and rhythms of the project, as the rows show them
 const quick=simpleRhythm(host,rhythm,id=>openBeat(id,true));
 // A tuning opens the panel to choose it. On a phone a rhythm opens the board with all of them, and the rest have cards.
 const beside=createPhoneCard({host,rhythm,status,tracks,guides:()=>now,onChange:()=>refresh()});
 let showSheet=()=>{};
 const board=createRhythmBoard({host,rhythm,sound,openAll:id=>openBeat(id,true),closeSheet:()=>showSheet(''),status,onChange:()=>refresh()});
 const tunings=createTuningPanel({host,progression,tuning:pitch,sound,commit,edit,undo,settings,replay,status,onChange:()=>refresh(),
  closeSheet:()=>{if(isPhone())showSheet('');else if(rhythm.expanded())rhythm.toggle();},onClose:()=>queueMicrotask(()=>{if(!tunings.isOpen())onTuned();})});
 const card=Object.freeze({...beside,
  close(){beside.close();board.close();tunings.close();},
  toggle(kind,id){
   if(kind!=='beat')board.close();
   if(kind==='beat'){beside.close();tunings.close();board.toggle(id);return true;}
   if(kind!=='pitch'){if(!tunings.docked())tunings.close();return beside.toggle(kind,id);}
   beside.close();tunings.toggle(id);return true;
  },
  shows:kind=>kind==='beat'?board.shows():kind==='pitch'?tunings.shows():beside.shows(kind),
  toggleTuning(){beside.close();board.close();tunings.toggleFirst();},
  tuningOpen:tunings.isOpen,tuningDocked:tunings.docked,
  sync(){beside.sync();tunings.sync();},
  onSheet(show){showSheet=show;beside.onSheet(show);}
 });
 const add=$('studio-add'),options=$('add-options');
 function placeAdd(){
  if(!options.matches(':popover-open'))return;
  const r=add.getBoundingClientRect();
  options.style.left=Math.max(4,Math.min(r.left,innerWidth-options.offsetWidth-4))+'px';
  options.style.top=Math.max(4,Math.min(r.bottom+3,innerHeight-options.offsetHeight-4))+'px';
 }
 options.addEventListener('toggle',placeAdd);
 // Close before the selected action opens its own panel or popover.
 options.addEventListener('click',e=>{if(e.target.closest('button'))options.hidePopover();},true);
 options.addEventListener('keydown',e=>{
  if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return;
  e.preventDefault();e.stopPropagation();
  const items=[...options.children],i=items.indexOf(e.target),n=items.length;
  items[e.key==='Home'?0:e.key==='End'?n-1:(i+(e.key==='ArrowDown'?1:-1)+n)%n].focus();
 });
 add.addEventListener('keydown',e=>{
  if(!['ArrowDown','ArrowUp'].includes(e.key))return;
  e.preventDefault();e.stopPropagation();
  if(!options.matches(':popover-open'))options.showPopover({source:add});
  (e.key==='ArrowDown'?options.firstElementChild:options.lastElementChild).focus();
 });
 $('add-rhythm').addEventListener('click',e=>{if(!isPhone())return;e.preventDefault();beside.close();tunings.close();board.add();});
 $('add-tuning').addEventListener('click',()=>{beside.close();board.close();tunings.add();});
 function openBeat(id,advanced=false){
  card.close();
  quick.close();
  rhythm.open('references');
  activeBeat=id;
  if(id){
   lanes.select(id,{focus:false});
   if(!advanced&&quick.open(id)){refresh();return;}
   lanes.focusLevels(id);
   $('rhythm-targets').querySelector('[data-selected=true]')?.scrollIntoView({block:'nearest'});
  }
  refresh();
 }
 function control(kind,id,label,action,pressed){
  const b=document.createElement('button');
  b.type='button';b.dataset.action=action;
  b.title=(action==='show'?(pressed?'Hide ':'Show '):(pressed?'Unlock ':'Lock notes to '))+label;
  b.setAttribute('aria-label',(action==='show'?'Show ':'Lock to ')+label+' · '+id);
  b.setAttribute('aria-pressed',String(pressed));
  const path=action==='show'
    ?'<path d="M2 12Q12 -3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3"/>'+(pressed?'':'<path d="M4 3L20 21"/>')
    :'<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0'+(pressed?'v3':'')+'"/>';
  b.innerHTML='<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">'+path+'</svg>';
  b.onclick=()=>{try{choice(kind,id,action,!pressed);refresh();}catch(err){status(err.message,true);}};
  return b;
 }
 function list(kind,entries,active,open){
  const box=$(kind+'-list'),key=JSON.stringify([entries,active]);
  if(box.dataset.key===key)return;
  const prior=box.contains(document.activeElement)?document.activeElement.closest(".guide-card")?.dataset.id:null;
  const action=document.activeElement?.dataset.action;
  box.dataset.key=key;box.replaceChildren();
  for(const [index,{id,label,color,hidden,locked}] of entries.entries()){
   const b=document.createElement('button');
   b.type='button';b.dataset.id=id;b.className='system-tag';
   b.textContent=shortName(label)+(entries.some((v,i)=>i<index&&v.label===label)?' · '+id:'');b.title=label+' · '+id+(hidden?' · hidden':'');
   b.style.setProperty('--swatch',color);
   b.setAttribute('aria-expanded',String(id===active));
   b.setAttribute('aria-label',b.title);
   b.dataset.muted=String(hidden);
   b.onclick=()=>open(id,id===active);
   const chip=document.createElement('div');
   chip.className='guide-card';chip.dataset.id=id;chip.style.setProperty('--swatch',color);
   chip.dataset.locked=String(locked);chip.append(b,control(kind,id,label,'show',!hidden),control(kind,id,label,'snap',locked));
   box.append(chip);
   if(prior===id)(action?chip.querySelector('[data-action='+action+']'):b).focus({preventScroll:true});
   if(id===active||(!active&&index===entries.length-1&&!prior))box.scrollLeft=chip.offsetLeft;
  }
 }
 function refresh(){
  quick.sync();
  const {value:d,settings}=host.snapshot(),c=d.project.context,g=readGuides(d.guides);
  const tones=tonalStyleKeys(c).map((id,i)=>{
   const ref=c.collection.references.find(r=>r.id===id),style=g.tonal[id];
   const belongs=p=>tonalStyleKey(p.referenceId,c)===id;
   const now=describeSystem(ref),tuned=now?.mappingKey?identifyTuning(now.mappingKey,now.period,now.generator):null;   // which tuning of its temperament
   return {id,label:tuned?tunedName(now.label,tuned):now?.label??id,color:guideColor(style,i,'tonal'),
    locked:settings.snapSource==='tonal'&&settings.pitchTargets.some(belongs),
    hidden:!!style?.hidden||!settings.pitchVisible.some(belongs)};
  });
  // In a temperament every note has its place, so it isn't marked on each of them.
  document.getElementById('canvas').toggleAttribute('data-placed',(c?.collection.references??[]).some(r=>describeSystem(r)?.mappingKey));
  const beats=(d.rhythm?.grids??[]).map(({id,grid},i)=>{
   const lane=readLane(grid),style=g.rhythm[id];
   const visible=settings.rhythmVisible.some(p=>p.gridId===id);
   return {id,locked:$('rhythm-snap').checked&&settings.rhythmTargets.some(p=>p.gridId===id),label:lane?signatureLabel(lane):id,color:guideColor(style,i,'rhythm'),hidden:!$('rhythm-show').checked||!visible||!!style?.hidden};
  });
  if(!rhythm.expanded()||!beats.some(b=>b.id===activeBeat))activeBeat=null;
  const about=tunings.subject();for(const row of $('guides-tonal').children)row.classList.toggle('current-guide',row.dataset.guideId===about);
  list('pitch',tones,card.shows('pitch'),id=>card.toggle('pitch',id));
  list('beat',beats,rhythm.expanded()?activeBeat:card.shows('beat'),(id,open)=>{if(isPhone()&&!rhythm.expanded())card.toggle('beat',id);else if(open)rhythm.toggle();else openBeat(id);});
  now={pitch:tones,beat:beats};tracks()?.describe((kind,id)=>{const e=now[kind].find(e=>e.id===id);return e?shortName(e.label):null;});
  card.sync();
 }
 const watch=new MutationObserver(refresh);
 watch.observe($('rhythm-panel'),{attributes:true,attributeFilter:['data-expanded']});
 watch.observe($('guides-tonal'),{childList:true});
 $('rhythm-show').addEventListener('change',refresh);
 $('rhythm-targets').addEventListener('click',()=>{activeBeat=$('rhythm-grid-id').value;refresh();});
 function addMetre(beats,denominator=4){
  $('new-beat').hidePopover();
  try{
   const plan=planAddLane(host.snapshot().value,{kind:'signature',beats,denominator});
   rhythm.run(plan,()=>{
    if(!$('rhythm-show').checked)$('rhythm-show').click();
    if(rhythm.expanded())openBeat(plan.gridId);
    else lanes.select(plan.gridId,{focus:false});
    refresh();
   });
  }catch(err){status(err.message,true);}
 }
 for(const b of document.querySelectorAll('[data-beats]'))b.onclick=()=>addMetre(Number(b.dataset.beats));
 $('new-metre').onsubmit=e=>{
  e.preventDefault();
  addMetre(e.target.querySelector('input').valueAsNumber,Number(e.target.querySelector('select').value));
 };
 $('more-beat').onclick=()=>{$('new-beat').hidePopover();openBeat(null);};
 const menu=installMenu({isPhone});
 // Use the actual toolbar and footer heights across font sizes and wraps.
 const layout=document.querySelector('.canvas-layout'),footer=document.querySelector('.roll-controls');
 function fit(){
  menu.resize();placeAdd();
  if(document.querySelector('main').classList.contains('canvas-focus'))return;
  const height=window.innerHeight-layout.getBoundingClientRect().top-window.scrollY-footer.offsetHeight-12;
  layout.style.setProperty('--roll-height',height+'px');
 }
 const observer=new ResizeObserver(fit);
 for(const part of [document.querySelector('.command-line'),document.querySelector('.mixer-row'),footer])observer.observe(part);
 addEventListener('resize',fit);fit();
 const focused=()=>document.querySelector('main').classList.contains('canvas-focus');
 document.addEventListener('keydown',e=>{
  if(!focused()||e.key!=='Escape')return;
  e.preventDefault();e.stopImmediatePropagation();focus();
 },true);
 let tap=0;
 $('canvas').addEventListener('pointerdown',e=>{
  if(!e.isPrimary){tap=0;return;}
  if(!focused()||e.clientY>34)return;
  const now=performance.now();
  if(tap&&now-tap<400){e.stopImmediatePropagation();e.preventDefault();focus();tap=0;}
  else tap=now;
 },true);
 refresh();
 // A track's card. An open panel about the track turns to the new one instead.
 const openTrack=()=>{if($('sound-wall')||$('sound-picker').open||$('track-settings').matches(':popover-open'))return;card.toggle('track');};
 return {refresh,card,openTrack};
}
