/* eslint-env browser */
import {simpleRhythm} from './simple-rhythm.mjs';
import {readGuides,tonalStyleKeys,tonalStyleKey,readLane,signatureLabel,planAddLane} from 'xencore/project';
import {guideColor} from './guides-panel.mjs';
import {installMenu} from './menu.mjs';
import {isPhone} from './phone.mjs';
import {createPhoneCard} from './phone-card.mjs';
import {createRhythmBoard} from './rhythm-board.mjs';
import {createTuningPanel} from './tuning-panel.mjs';
import {createGuideEditor,describeSystem} from './guide-editor.mjs';

export function installSystems({host,choice,commit,edit,undo,settings,replay,pitch,rhythm,lanes,sound,focus,status}) {
 const $=id=>document.getElementById(id);
 let activePitch=null,activeBeat=null;
 const quick=simpleRhythm(host,rhythm,id=>openBeat(id,true));
 const editor=createGuideEditor({host,commit,onDone:openPitch,onAdvanced:id=>openPitch(id,true)});
 // On a phone a tuning opens the panel to choose it, and a rhythm the board with all of them. The rest have cards.
 const beside=createPhoneCard({host,commit,tuning:pitch,rhythm,openPitch,status,onChange:()=>refresh()});
 let showSheet=()=>{};
 const board=createRhythmBoard({host,rhythm,sound,openAll:id=>openBeat(id,true),closeSheet:()=>showSheet(''),status,onChange:()=>refresh()});
 const tunings=createTuningPanel({host,tuning:pitch,sound,commit,edit,undo,settings,replay,status,onChange:()=>refresh(),closeSheet:()=>showSheet(''),
  openCard:id=>{if(!beside.toggle('pitch',id))openPitch(id);},openMore:()=>$('new-pitch').showPopover()});
 const card=Object.freeze({...beside,
  close(){beside.close();board.close();tunings.close();},
  toggle(kind,id){
   if(kind!=='beat')board.close();
   if(kind==='beat'){beside.close();tunings.close();board.toggle(id);return true;}
   if(kind!=='pitch'){tunings.close();return beside.toggle(kind,id);}
   if(beside.shows('pitch')===id){beside.close();return true;}
   beside.close();return tunings.toggle(id);
  },
  shows:kind=>kind==='beat'?board.shows():kind==='pitch'?tunings.shows()??beside.shows(kind):beside.shows(kind),
  sync(){beside.sync();tunings.sync();},
  onSheet(show){showSheet=show;beside.onSheet(show);}
 });
 $('add-rhythm').addEventListener('click',e=>{if(!isPhone())return;e.preventDefault();beside.close();tunings.close();board.add();});
 $('add-tuning').addEventListener('click',e=>{if(!isPhone())return;e.preventDefault();beside.close();board.close();tunings.add();});
 function openPitch(id,advanced=false){
  card.close();
  editor.close();
  if(rhythm.expanded())rhythm.toggle();
  if(!pitch.expanded())pitch.toggle();
  activePitch=id;
  const ref=host.snapshot().value.project.context?.collection.references.find(r=>r.id===id);
  const info=describeSystem(ref);
  if(!advanced&&info&&ref.period)editor.show(info.family,ref);
  refresh();
  const panel=$('tuning-rail-panel');
  panel.scrollTop=0;
 }
 function openBeat(id,advanced=false){
  card.close();
  quick.close();
  if(pitch.expanded())pitch.toggle();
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
 function list(kind,entries,active,open,rail){
  const box=$(kind+'-list'),key=JSON.stringify([entries,active]);
  if(box.dataset.key===key)return;
  const prior=box.contains(document.activeElement)?document.activeElement.closest(".guide-card")?.dataset.id:null;
  const action=document.activeElement?.dataset.action;
  box.dataset.key=key;box.replaceChildren();
  for(const [index,{id,label,color,hidden,locked}] of entries.entries()){
   const b=document.createElement('button');
   b.type='button';b.dataset.id=id;b.className='system-tag';
   b.textContent=label.replace(/^(\d+)-EDO$/,'$1edo')+(entries.some((v,i)=>i<index&&v.label===label)?' · '+id:'');b.title=label+' · '+id+(hidden?' · hidden':'');
   b.style.setProperty('--swatch',color);
   b.setAttribute('aria-expanded',String(id===active));
   b.setAttribute('aria-label',b.title);
   b.dataset.muted=String(hidden);
   b.onclick=()=>{if(isPhone()&&!rail.expanded()&&card.toggle(kind,id))return;if(id===active)rail.toggle();else open(id);};
   const chip=document.createElement('div');
   chip.className='guide-card';chip.dataset.id=id;chip.style.setProperty('--swatch',color);
   chip.append(b,control(kind,id,label,'show',!hidden),control(kind,id,label,'snap',locked));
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
   return {id,label:describeSystem(ref)?.label??id,color:guideColor(style,i,'tonal'),
    locked:settings.snapSource==='tonal'&&settings.pitchTargets.some(belongs),
    hidden:!!style?.hidden||!settings.pitchVisible.some(belongs)};
  });
  const beats=(d.rhythm?.grids??[]).map(({id,grid},i)=>{
   const lane=readLane(grid),style=g.rhythm[id];
   const visible=settings.rhythmVisible.some(p=>p.gridId===id);
   return {id,locked:$('rhythm-snap').checked&&settings.rhythmTargets.some(p=>p.gridId===id),label:lane?signatureLabel(lane):id,color:guideColor(style,i,'rhythm'),hidden:!$('rhythm-show').checked||!visible||!!style?.hidden};
  });
  if(!pitch.expanded())editor.close();
  else if(editor.editing()&&!c?.collection.references.includes(editor.editing())){
   const ref=c?.collection.references.find(r=>r.id===activePitch),info=describeSystem(ref);
   if(info&&ref.period)editor.show(info.family,ref);else editor.close();
  }
  const a=pitch.expanded()?activePitch:null;
  const selected=tones.find(t=>t.id===a);
  const extra=!!selected&&a!=='tuning';
  $('tuning-rail-panel').classList.toggle('extra-only',extra);
  $('extra-headline').hidden=!extra;
  $('extra-headline').textContent=extra?selected.label:'';
  if(!pitch.expanded()||!selected)activePitch=null;
  if(!rhythm.expanded()||!beats.some(b=>b.id===activeBeat))activeBeat=null;
  for(const row of $('guides-tonal').children)row.classList.toggle('current-guide',!!a&&row.dataset.guideId===a);
  list('pitch',tones,a??card.shows('pitch'),openPitch,pitch);
  list('beat',beats,rhythm.expanded()?activeBeat:card.shows('beat'),openBeat,rhythm);
  card.sync();
 }
 const watch=new MutationObserver(refresh);
 for(const id of ['rhythm-panel','tuning-rail'])watch.observe($(id),{attributes:true,attributeFilter:['data-expanded']});
 watch.observe($('guides-tonal'),{childList:true});
 $('rhythm-show').addEventListener('change',refresh);
 $('rhythm-targets').addEventListener('click',()=>{activeBeat=$('rhythm-grid-id').value;refresh();});
 function addPitch(n){
  $('new-pitch').hidePopover();
  try{
   const previous=host.snapshot().value.project.context;
   pitch.addOctave(n);
   const next=host.snapshot().value.project.context;
   if(next===previous)openPitch(null);
   else if(pitch.expanded())openPitch(tonalStyleKeys(next).find(id=>!tonalStyleKeys(previous).includes(id)));
  }catch(err){status(err.message,true);}
  refresh();
 }
 for(const b of document.querySelectorAll('[data-div]'))b.onclick=()=>addPitch(Number(b.dataset.div));
 $('quick-edo').onsubmit=e=>{e.preventDefault();addPitch(e.target.querySelector('input').valueAsNumber);};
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
 for(const button of $('new-pitch').querySelectorAll('[data-family]'))button.onclick=()=>{
  $('new-pitch').hidePopover();openPitch(null);editor.show(button.dataset.family);
  $('reference-editor').querySelector('input')?.focus({preventScroll:true});
 };
 $('pitch-settings').onclick=()=>{$('new-pitch').hidePopover();openPitch(null);};
 $('more-beat').onclick=()=>{$('new-beat').hidePopover();openBeat(null);};
 const menu=installMenu({isPhone});
 // Use the actual toolbar and footer heights across font sizes and wraps.
 const layout=document.querySelector('.canvas-layout'),footer=document.querySelector('.roll-controls');
 function fit(){
  menu.resize();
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
 return {refresh,card};
}
