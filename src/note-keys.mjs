/* eslint-env browser */
// Editing notes on a phone. Note is the roll's hand tool there: it adds, chooses, moves and resizes. With notes chosen,
// a row of keys takes the place of the rhythm row, and Move opens a second one above it. Looks are in phone.css.
import {isPhone} from './phone.mjs';
import {onToolTap} from './draw-tools.mjs';

const HOLD=420,REPEAT=130;
/** `lesson` keeps the tools that its text names. */
export function installNoteKeys({roll,lesson,phoneOnly,starts,snapTime,onPlacing}){
 const $=id=>document.getElementById(id),main=document.querySelector('main'),keys=$('note-keys'),pad=$('move-keys');
 const bare=()=>isPhone()&&!lesson;
 const act={
  shorter:()=>roll.stretch(-1),longer:()=>roll.stretch(1),
  // With Select, taps add to the chosen notes anyway. Turning that off goes back to Note.
  several:()=>{if(roll.tool==='select')roll.setTool('hand');else roll.several=!roll.several;},duplicate:()=>roll.duplicate(),
  copy:()=>{const ids=[...roll.selection];roll.copy();place(ids);},delete:()=>roll.delete(),
  move:()=>{pad.hidden=!pad.hidden;},done:()=>roll.select([]),
  up:()=>roll.nudge({steps:1}),down:()=>roll.nudge({steps:-1}),'octave-up':()=>roll.nudge({octaves:1}),'octave-down':()=>roll.nudge({octaves:-1}),
  earlier:()=>roll.nudge({lines:-1}),later:()=>roll.nudge({lines:1})
 };
 // After Copy, a tap on the notes says where the copy goes. Dragging still looks around, so the tool is Pan until then.
 let copied=null,from=null,ours=false;
 function place(ids){copied={...starts(ids),ids};ours=true;roll.select([]);roll.setTool('pan');ours=false;main.dataset.placing='true';onPlacing();}
 function leave(){if(!copied)return;copied=null;from=null;main.dataset.placing='false';if(roll.tool==='pan')roll.setTool('hand');onPlacing();}
 function putAt(time){leave();roll.setPlayhead(time);roll.paste();}
 /** Paste at the playhead. Where that would hide the copy under its original, it goes right after it. */
 function pasteHere(time,track){if(copied&&copied.track===track&&Math.abs(time-copied.start)<.02)time=copied.end;putAt(time);}
 const canvas=$('canvas');
 canvas.addEventListener('pointerdown',e=>{from=copied&&e.isPrimary&&e.button===0?{id:e.pointerId,x:e.clientX,y:e.clientY}:null;},true);
 canvas.addEventListener('pointermove',e=>{if(from&&e.pointerId===from.id&&Math.hypot(e.clientX-from.x,e.clientY-from.y)>10)from=null;},true);
 canvas.addEventListener('pointercancel',()=>{from=null;},true);
 canvas.addEventListener('pointerup',e=>{
  const tap=from;from=null;if(!copied||tap?.id!==e.pointerId)return;
  const at=roll.locate(e);if(at.inside)setTimeout(()=>{if(copied)putAt(snapTime(Math.max(0,at.time)));});
 });
 for(const b of keys.querySelectorAll('[data-key]')){
  const run=()=>{act[b.dataset.key]();sync();reveal();};
  let timer=0,held=false;const stop=()=>{clearTimeout(timer);clearInterval(timer);};
  if(b.hasAttribute('data-repeat'))b.onpointerdown=e=>{stop();held=false;if(!e.button)timer=setTimeout(()=>{held=true;timer=setInterval(run,REPEAT);},HOLD);};
  for(const end of ['pointerup','pointercancel','pointerleave'])b.addEventListener(end,stop);
  b.oncontextmenu=e=>e.preventDefault();
  onToolTap(b,()=>{if(held)held=false;else run();});
 }
 // The tap that chooses a note must not also press the key that appears under the finger.
 $('canvas').addEventListener('touchend',e=>{if(bare()&&['hand','select'].includes(roll.tool)&&e.cancelable||copied&&e.cancelable)e.preventDefault();},{passive:false});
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
  const on=bare()&&roll.selection.size>0,opened=on&&keys.hidden;
  keys.hidden=!on;if(!on)return;
  keys.querySelector('[data-key=several]').setAttribute('aria-pressed',String(roll.several||roll.tool==='select'));
  keys.querySelector('[data-key=move]').setAttribute('aria-expanded',String(!pad.hidden));
  if(opened&&!roll.busy)reveal();
 }
 roll.on('notes',()=>{if(!roll.busy)sync();});
 // On a phone Note does it all by hand. The wider page has the plain one.
 function settle({tool}={tool:roll.tool}){
  main.dataset.hands=String(bare());
  if(copied&&!ours&&(tool!=='pan'||!bare())){copied=null;from=null;main.dataset.placing='false';onPlacing();}
  if(bare()&&tool==='note'){roll.setTool('hand');return;}
  if(!bare()&&tool==='hand'){roll.setTool('note');return;}
  sync();
 }
 roll.on('tool',settle);phoneOnly.addEventListener('change',()=>settle());
 settle();
 return {pasteHere,leave,get placing(){return !!copied;}};
}
