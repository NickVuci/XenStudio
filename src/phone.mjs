/* eslint-env browser */
// The Studio on a phone: up to 600 px wide. Its looks are in phone.css. Nothing here has a control of its own that the
// wider page lacks. The same panels open as one sheet between the piano roll and the bottom bars, one at a time, and the
// menus are behind one button.
import {formatExact} from 'xencore/project';

const $=id=>document.getElementById(id);
// Tests read other modules, which import this one, without a window.
const narrow=globalThis.matchMedia?.('(max-width:600px)');
/** Is this the phone layout? Lessons and focus view keep their own arrangement inside it. */
export const isPhone=()=>!!narrow?.matches;
const BARS_KEY='nv:studio:phone-bars';
const number=text=>{const [a,b=1]=String(text).split('/').map(Number);return a/b;};

export function installPhone({roll,host,tuning,rhythm}){
 const main=document.querySelector('main'),sound=$('sound-picker'),tracks=$('track-settings'),view=$('view-tools');
 let menu=false,shown='';
 const panels={
  tuning:{open:tuning.expanded,set:on=>{if(tuning.expanded()!==on)tuning.toggle();}},
  rhythm:{open:rhythm.expanded,set:on=>{if(rhythm.expanded()!==on)rhythm.toggle();}},
  track:{open:()=>tracks.matches(':popover-open'),set:on=>on?tracks.showPopover():tracks.hidePopover()},
  sound:{open:()=>sound.open,set:on=>{sound.open=on;}},
  menu:{open:()=>menu,set:on=>{menu=on;}}
 };
 /** Show what is open. When a second one has just opened, it takes the place of the first. */
 function sync(){
  if(!isPhone()){main.removeAttribute('data-sheet');shown='';return;}
  const open=Object.keys(panels).filter(name=>panels[name].open());
  const next=open.find(name=>name!==shown)??open[0]??'';
  shown=next;
  for(const name of open)if(name!==next)panels[name].set(false);
  main.dataset.sheet=next;
  $('phone-menu').setAttribute('aria-expanded',String(next==='menu'));
  for(const b of $('sheet-tabs').querySelectorAll('[data-sheet-tab]'))b.setAttribute('aria-pressed',String(b.dataset.sheetTab===next));
  measure();
 }
 function show(name){
  if(name&&panels[name].open())return;
  if(!name){for(const p of Object.values(panels))if(p.open())p.set(false);}
  else panels[name].set(true);
  sync();
 }
 // The sheet stands on the rhythm row and the bottom bar, whatever their height is.
 function measure(){
  const rows=$('systems').offsetHeight+document.querySelector('.roll-controls').offsetHeight;
  main.style.setProperty('--below-sheet',rows+'px');
  main.style.setProperty('--bottom-bar',document.querySelector('.roll-controls').offsetHeight+'px');
  main.style.setProperty('--above-roll',document.querySelector('.canvas-layout').getBoundingClientRect().top+'px');
 }
 const watch=new MutationObserver(sync);
 for(const id of ['tuning-rail','rhythm-panel'])watch.observe($(id),{attributes:true,attributeFilter:['data-expanded']});
 for(const panel of [sound,tracks])panel.addEventListener('toggle',sync);
 const sizes=new ResizeObserver(measure);
 for(const part of [$('systems'),document.querySelector('.roll-controls'),document.querySelector('.mixer-row')])sizes.observe(part);
 // Track settings stay open while the roll is used, like the other sheets. Elsewhere a tap outside closes them.
 function arrange(){tracks.popover=isPhone()?'manual':'auto';menu=false;sync();}
 narrow.addEventListener('change',arrange);

 for(const b of $('sheet-tabs').querySelectorAll('[data-sheet-tab]'))b.onclick=()=>show(b.dataset.sheetTab);
 $('sheet-close').onclick=()=>{const back=shown==='menu'?$('phone-menu'):$('canvas');show('');back.focus({preventScroll:true});};
 $('phone-menu').onclick=()=>show(menu?'':'menu');
 $('phone-tempo').onclick=()=>show(rhythm.expanded()?'':'rhythm');
 $('quick-edit').onclick=()=>{show('menu');$('selection-menu').open=true;$('selection-menu').scrollIntoView({block:'nearest'});};
 // A command from the menu has done its work once it is tapped. What opens inside the menu stays.
 $('commands').addEventListener('click',e=>{
  if(isPhone()&&menu&&e.target.closest('#new-project,#save,#load,#select-all,#select-all-tracks,#delete'))show('');
 });
 view.addEventListener('beforetoggle',e=>{if(isPhone()&&e.newState==='open'&&menu)show('');});
 document.addEventListener('keydown',e=>{
  if(e.key!=='Escape'||e.defaultPrevented||!isPhone()||!menu)return;
  e.preventDefault();show('');$('phone-menu').focus({preventScroll:true});
 });

 // Two fingers pan and zoom, so the overview bars and the exact ends of the view are off until asked for.
 const bars=$('phone-bars');
 try{bars.checked=localStorage.getItem(BARS_KEY)==='true';}catch{}
 const showBars=()=>{main.dataset.bars=String(bars.checked);};
 bars.onchange=()=>{showBars();try{localStorage.setItem(BARS_KEY,String(bars.checked));}catch{}roll.render();};
 showBars();

 // The ruler numbers bars instead of seconds while the first rhythm shows its lines.
 roll.addOverlay((layer,{text,plot,pixel})=>{
  const grid=host.snapshot().value.rhythm?.grids[0];
  const lines=isPhone()&&grid?[...roll.element.querySelectorAll('.rhythm-guide.cycle-guide')].filter(l=>l.dataset.gridIds.split(' ').includes(grid.id)):[];
  roll.element.classList.toggle('bar-ruler',lines.length>0);
  if(!lines.length)return;
  const period=number(formatExact(grid.grid.period)),origin=number(formatExact(grid.grid.origin));
  let last=-Infinity;
  for(const line of lines){
   const x=Number(line.getAttribute('x1')),n=Math.round((number(line.dataset.beat)-origin)/period)+1;
   if(n<1||x-last<24*pixel.x||x>plot.right-8*pixel.x)continue;
   last=x;layer.append(text(x+3*pixel.x,18*pixel.y,n,{class:'bar-number'}));
  }
 },{place:'top',clip:false});
 roll.on('view',()=>{
  const map=host.snapshot().value.project.tempoMap,bpm=$('rhythm-bpm').value;
  $('phone-tempo').hidden=!map;
  $('phone-tempo').textContent='♩ = '+(bpm||'varies');
 });
 arrange();
}
