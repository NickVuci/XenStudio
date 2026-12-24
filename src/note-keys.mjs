/* eslint-env browser */
// Editing notes on a phone. The roll's hand tool does it with a finger, so there are no tools to pick. With notes chosen,
// a row of keys takes the place of the rhythm row, and Move opens a second one above it. Looks are in phone.css.
import {isPhone} from './phone.mjs';
import {onToolTap} from './draw-tools.mjs';

const HOLD=420,REPEAT=130;
/** `lesson` keeps the tools that its text names. */
export function installNoteKeys({roll,lesson,phoneOnly}){
 const $=id=>document.getElementById(id),main=document.querySelector('main'),keys=$('note-keys'),pad=$('move-keys'),curve=$('curve-tool');
 const bare=()=>isPhone()&&!lesson;
 const act={
  shorter:()=>roll.stretch(-1),longer:()=>roll.stretch(1),several:()=>{roll.several=!roll.several;},copy:()=>roll.duplicate(),delete:()=>roll.delete(),
  move:()=>{pad.hidden=!pad.hidden;},done:()=>roll.select([]),
  up:()=>roll.nudge({steps:1}),down:()=>roll.nudge({steps:-1}),'octave-up':()=>roll.nudge({octaves:1}),'octave-down':()=>roll.nudge({octaves:-1}),
  earlier:()=>roll.nudge({lines:-1}),later:()=>roll.nudge({lines:1})
 };
 for(const b of keys.querySelectorAll('[data-key]')){
  const run=()=>{act[b.dataset.key]();sync();reveal();};
  let timer=0,held=false;const stop=()=>{clearTimeout(timer);clearInterval(timer);};
  if(b.hasAttribute('data-repeat'))b.onpointerdown=e=>{stop();held=false;if(!e.button)timer=setTimeout(()=>{held=true;timer=setInterval(run,REPEAT);},HOLD);};
  for(const end of ['pointerup','pointercancel','pointerleave'])b.addEventListener(end,stop);
  b.oncontextmenu=e=>e.preventDefault();
  onToolTap(b,()=>{if(held)held=false;else run();});
 }
 // The tap that chooses a note must not also press the key that appears under the finger.
 $('canvas').addEventListener('touchend',e=>{if(roll.tool==='hand'&&e.cancelable)e.preventDefault();},{passive:false});
 /** Bring the chosen notes above the keys, and on screen in time. */
 function reveal(){
  if(keys.hidden)return;
  const g=roll.geometry(),chosen=roll.selection,box=$('canvas').getBoundingClientRect(),{view,plot,pixel}=g;
  const line=[...$('canvas').querySelectorAll('.event.selected')].map(p=>p.getBoundingClientRect());
  if(!chosen.size||!line.length)return;
  const top=Math.min(...line.map(r=>r.top)),bottom=Math.max(...line.map(r=>r.bottom)),left=Math.min(...line.map(r=>r.left)),right=Math.max(...line.map(r=>r.right));
  const inside={top:box.top+plot.top/pixel.y+12,bottom:Math.min(box.top+plot.bottom/pixel.y,keys.getBoundingClientRect().top)-24,left:box.left+plot.left/pixel.x,right:box.left+plot.right/pixel.x};
  const down=bottom>inside.bottom?bottom-inside.bottom:top<inside.top?top-inside.top:0,along=left>inside.right-30?left-inside.right+90:right<inside.left+10?right-inside.left-90:0;
  if(down||along)roll.setView({...view,low:view.low-down*pixel.y/plot.height*view.range,start:Math.max(0,view.start+along*pixel.x/plot.width*view.span)},{explicit:true});
 }
 function sync(){
  const on=bare()&&roll.selection.size>0&&roll.tool==='hand',opened=on&&keys.hidden;
  keys.hidden=!on;if(!on)return;
  keys.querySelector('[data-key=several]').setAttribute('aria-pressed',String(roll.several));
  keys.querySelector('[data-key=move]').setAttribute('aria-expanded',String(!pad.hidden));
  if(opened&&!roll.busy)reveal();
 }
 roll.on('notes',()=>{if(!roll.busy)sync();});
 // One tool on a phone, with curves as the other thing to draw. The wider page has its own again.
 function settle({tool}={tool:roll.tool}){
  main.dataset.hands=String(bare());
  if(bare()&&['note','select'].includes(tool)){roll.setTool('hand');return;}
  if(!bare()&&tool==='hand'){roll.setTool('note');return;}
  curve.setAttribute('aria-pressed',String(tool==='curve'));sync();
 }
 roll.on('tool',settle);phoneOnly.addEventListener('change',()=>settle());
 onToolTap(curve,()=>roll.setTool(roll.tool==='hand'?'curve':'hand'));
 settle();
}
