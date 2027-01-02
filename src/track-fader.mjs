/* eslint-env browser */
// A track's level: a slider that stands up, under the mute button. It goes right along with the finger or the mouse, from
// wherever it is taken hold of, and a tap sets it to that height. While it is held, the upper right corner of the screen
// shows the level large, as it shows the note that a finger carries (note-zoom.mjs). Looks are in style.css.
const STILL=3,LINGER=700;   // CSS pixels of a tap, and how long a level set from the keyboard stays up, in ms
let box=null,timer=0;
function show(name,level,muted){
 clearTimeout(timer);
 if(!box){box=document.createElement('div');box.id='level-zoom';box.setAttribute('aria-hidden','true');box.append(document.createElement('b'),document.createElement('small'));document.querySelector('main').append(box);}
 box.firstChild.textContent=level+'%';box.lastChild.textContent=name+(muted?' · muted':'');
}
function hide(after=0){clearTimeout(timer);timer=setTimeout(()=>{box?.remove();box=null;},after);}

/** `read()` gives `{volume,muted}`, and `write(volume)` sets it, from 0 to 100. */
export function createFader({name,read,write}){
 const fader=document.createElement('div'),input=document.createElement('input');let held=null;
 fader.className='track-fader';
 for(const [k,v] of Object.entries({type:'range',min:0,max:100,'aria-label':'Volume of '+name,'aria-orientation':'vertical'}))input.setAttribute(k,v);
 fader.append(input);
 function paint(){const {volume}=read();input.value=volume;input.setAttribute('aria-valuetext',volume+'%');fader.style.setProperty('--level',volume/100);}
 function set(volume){const to=Math.round(Math.max(0,Math.min(100,volume)));if(to!==read().volume){write(to);paint();}show(name,to,read().muted);}
 const inside=()=>{const r=fader.getBoundingClientRect(),edge=parseFloat(getComputedStyle(fader).getPropertyValue('--edge'))||0;return {bottom:r.bottom-edge,height:r.height-2*edge};};
 fader.addEventListener('pointerdown',e=>{
  if(e.button||!e.isPrimary)return;
  e.preventDefault();fader.setPointerCapture(e.pointerId);held={id:e.pointerId,y:e.clientY,from:read().volume,moved:false};show(name,held.from,read().muted);
 });
 fader.addEventListener('pointermove',e=>{
  if(held?.id!==e.pointerId)return;
  if(!held.moved&&Math.abs(e.clientY-held.y)<=STILL)return;
  held.moved=true;set(held.from+(held.y-e.clientY)/inside().height*100);
 });
 const end=e=>{
  if(held?.id!==e.pointerId)return;
  const tap=e.type==='pointerup'&&!held.moved;held=null;
  if(tap){const {bottom,height}=inside();set((bottom-e.clientY)/height*100);}
  hide(tap?LINGER:0);
 };
 for(const type of ['pointerup','pointercancel','lostpointercapture'])fader.addEventListener(type,end);
 input.addEventListener('input',()=>{set(input.valueAsNumber);hide(LINGER);});
 paint();
 return {fader,paint};
}
