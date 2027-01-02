/* eslint-env browser */
import {simpleRhythm} from './simple-rhythm.mjs';
import {laneSelections,readGuides,tonalStyleKeys,tonalStyleKey,readLane,signatureLabel,planAddLane} from 'xencore/project';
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

export function installSystems({host,progression,choice,commit,edit,undo,settings,replay,pitch,rhythm,lanes,sound,focus,status,onTuned,tracks,editSong,followed,adopt}) {
 const $=id=>document.getElementById(id);
 let activeBeat=null,now={pitch:[],beat:[]};   // the tunings and rhythms of the project, as the rows show them
 /** The song's tuning ('pitch') or rhythm ('beat'): the one that was chosen, or else the first that is shown on tracks without their own. */
 const songs=kind=>{
  const {value:d}=host.snapshot(),id=d.song?.[kind==='pitch'?'tuning':'rhythm'],list=now[kind];if(list.some(e=>e.id===id))return id;
  const shown=kind==='pitch'?new Set(followed().pitchVisible.map(p=>tonalStyleKey(p.referenceId,d.project.context))):new Set($('rhythm-show').checked?laneSelections(d).rhythmVisible.map(p=>p.gridId):[]);
  return list.find(e=>shown.has(e.id)&&!e.off)?.id??null;
 };
 const quick=simpleRhythm(host,rhythm,id=>openBeat(id,true));
 // A tuning opens the panel to choose it. On a phone a rhythm opens the board with all of them, and the rest have cards.
 const beside=createPhoneCard({host,rhythm,status,tracks,editSong,guides:()=>now,songs,onAdd,onChange:()=>refresh()});
 let showSheet=()=>{};
 const board=createRhythmBoard({host,rhythm,sound,openAll:id=>openBeat(id,true),closeSheet:()=>showSheet(''),status,onChange:()=>refresh()});
 const tunings=createTuningPanel({host,progression,tuning:pitch,sound,commit,edit,undo,settings,replay,status,onChange:()=>refresh(),
  closeSheet:()=>{if(isPhone())showSheet('');else if(rhythm.expanded())rhythm.toggle();},onClose:()=>queueMicrotask(()=>{if(!tunings.isOpen()){adopt(null);onTuned();}})});
 const card=Object.freeze({...beside,
  close(){beside.close();board.close();tunings.close();},
  toggle(kind,id){
   adopt(null);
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
 /** A card asks for another tuning or rhythm: to the tab that has them, and on to adding one. It is taken up by the song, or by track `to`. */
 function onAdd(kind,to){
  const tab=$('guides-menu-tab');if(tab.getAttribute('aria-selected')!=='true')tab.click();
  adopt({kind,to});$(kind==='pitch'?'add-tuning':'add-rhythm').click();
 }
 // Adding one from the tab itself leaves the defaults as they are.
 for(const id of ['add-tuning','add-rhythm'])$(id).addEventListener('click',e=>{if(e.isTrusted)adopt(null);},true);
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
    off:!!style?.hidden,hidden:!!style?.hidden||!settings.pitchVisible.some(belongs)};
  });
  // In a temperament every note has its place, so it isn't marked on each of them.
  document.getElementById('canvas').toggleAttribute('data-placed',(c?.collection.references??[]).some(r=>describeSystem(r)?.mappingKey));
  const beats=(d.rhythm?.grids??[]).map(({id,grid},i)=>{
   const lane=readLane(grid),style=g.rhythm[id];
   const visible=settings.rhythmVisible.some(p=>p.gridId===id);
   return {id,locked:$('rhythm-snap').checked&&settings.rhythmTargets.some(p=>p.gridId===id),label:lane?signatureLabel(lane):id,color:guideColor(style,i,'rhythm'),off:!!style?.hidden,hidden:!$('rhythm-show').checked||!visible||!!style?.hidden};
  });
  if(!rhythm.expanded()||!beats.some(b=>b.id===activeBeat))activeBeat=null;
  const about=tunings.subject();for(const row of $('guides-tonal').children)row.classList.toggle('current-guide',row.dataset.guideId===about);
  list('pitch',tones,card.shows('pitch'),id=>card.toggle('pitch',id));
  list('beat',beats,rhythm.expanded()?activeBeat:card.shows('beat'),(id,open)=>{if(isPhone()&&!rhythm.expanded())card.toggle('beat',id);else if(open)rhythm.toggle();else openBeat(id);});
  now={pitch:tones,beat:beats};tracks()?.describe((kind,id)=>{const e=now[kind].find(e=>e.id===(id??songs(kind)));return e?shortName(e.label):null;});
  // The project on its button: the title, and what every track without its own goes by.
  const named=kind=>{const e=now[kind].find(e=>e.id===songs(kind));return e&&shortName(e.label);},button=$('project-button');
  const says=[d.song?.title??'Untitled',d.sound?.instruments[d.sound.defaultInstrument]?.name??'Default sound',named('pitch')??'No tuning',named('beat')??'No rhythm'];
  says.forEach((text,i)=>{if(button.children[i].textContent!==text)button.children[i].textContent=text;});
  button.title='Title and defaults of the project';button.setAttribute('aria-label','Project: '+says.join(', '));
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
 // The chooser of a new rhythm opens under its button.
 $('new-beat').addEventListener('toggle',e=>{
  if(e.newState!=='open')return;const r=$('add-rhythm').getBoundingClientRect(),box=$('new-beat');
  box.style.inset='auto';box.style.left=Math.max(8,Math.min(r.left,innerWidth-box.offsetWidth-8))+'px';box.style.top=r.bottom+4+'px';
 });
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
 $('project-button').onclick=()=>card.toggle('project');
 // A track's card. An open panel about the track turns to the new one instead.
 const openTrack=()=>{if($('sound-wall')||$('sound-picker').open||$('track-settings').matches(':popover-open'))return;card.toggle('track');};
 return {refresh,card,openTrack};
}
