/* eslint-env browser */
// Chords on a phone, a choice of the drawing button. A tap beside the notes adds the chosen chord, over the note that the
// roll puts there. The menu of chords opens over the notes and folds away as soon as one is chosen: what stays is a line
// that says what a tap will do, with a place of its own below the roll. What a chord is, and the edit that makes one, are
// XenCore's. Looks are in phone.css.
import {pitchToHz} from 'xencore';
import {CHORD_KINDS,chordCents,chordPitches,nameChord,toggleChordNote,chordIntervals,stepsOver,chordOf,centsOf,eventsOf} from 'xencore/project';
import {describeSystem} from './guide-editor.mjs';

const el=(tag,cls,text,attributes={})=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;for(const k in attributes)n.setAttribute(k,attributes[k]);return n;};
const svg=(tag,attributes={},text)=>{const n=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const k in attributes)n.setAttribute(k,attributes[k]);if(text!=null)n.textContent=text;return n;};
const BUILD='build',SHORT=620,HOLD=850;

/**
 * `track()` is the active one, `edit(plan,label,options)` commits, `voice(hz)` starts a note of that track or is null
 * while sound is off, and `wake()` turns sound on from a tap.
 */
export function installChordTool({roll,host,track,edit,voice,wake,status}){
 const main=document.querySelector('main'),canvas=roll.element,keys=document.getElementById('note-keys');
 const choice=document.querySelector('#draw-choices [data-tool=chord]');
 let panel=null,folded=false,kind=CHORD_KINDS[0].id,name='4:5:6',shape=chordCents(name),root=null;
 // `current` is the chord that a choice changes, and `placed` the one that was added last.
 let current=[],placed=[],ghosts=[],lifted=0,busy=false,known=new Set();

 const state=()=>host.snapshot(),pitchOf=e=>e.pitchCurve[0].pitch;
 const snap=(...at)=>state().settings.snapSource==='tonal'?host.snap(...at):null;
 const events=()=>{const {realized,value}=state(),mine=new Set(eventsOf(value.tracks,track().id,realized.events.map(e=>e.id)));return realized.events.filter(e=>mine.has(e.id));};
 const found=ids=>events().filter(e=>ids.includes(e.id));
 const tonic=()=>root??1200*Math.log2(state().value.project.context?.roots[0]?.hz??220);
 const opened=()=>current.length>0&&roll.selection.size>0;

 // ---- On the roll ------------------------------------------------------------------
 /** Give these notes the chosen chord over `from`, the first of them. */
 function become(ids,from,label,options){
  const pitches=chordPitches(from,shape,snap);root=from;
  const plan=host.prepare({kind:'chord',ids,pitches,newIds:pitches.map(()=>'chord-'+crypto.randomUUID())});
  busy=true;try{edit(plan,label,options);}finally{busy=false;}
  return [...plan.details.ids];
 }
 const attempt=run=>{try{return run();}catch(e){status(e.message,true);return null;}};
 roll.on('editstart',()=>{if(!busy)known=new Set(state().realized.events.map(e=>e.id));});
 // The roll adds the root itself, by a tap, a drag or a finger that rests. The other notes join that edit.
 roll.on('edit',({kind:what,changed})=>{
  if(!panel||!changed||busy||what!=='draw')return;
  const made=state().realized.events.find(e=>!known.has(e.id));if(!made)return;
  placed=attempt(()=>become([made.id],pitchOf(made),'Add '+(name??'a chord'),{join:true}))??[];current=[];hear();
  setTimeout(()=>{roll.select([]);fold(true);});
 });
 /** Show the chord that is on the roll as the chosen one. A single note leaves the choice alone. */
 function read(){
  const notes=found(current);if(!notes.length)return;const pitches=notes.map(pitchOf).sort((a,b)=>a-b);root=pitches[0];if(notes.length<2)return;
  const known=nameChord(pitches,snap);name=known?.name??null;shape=known?chordCents(name):pitches.map(p=>p-root);if(kind!==BUILD||!known)kind=known?.kind??BUILD;
 }
 // A tap on a note chooses its whole chord.
 roll.on('notes',()=>queueMicrotask(()=>{
  if(!panel||busy)return;const chosen=[...roll.selection];
  if(chosen.length===current.length&&chosen.every(id=>current.includes(id)))return;
  const chord=chosen.length?chordOf(events(),chosen[0]).map(e=>e.id):[];
  if(chosen.length===1&&!roll.several){current=chord;if(chord.length>1)roll.select(chord);read();setTimeout(()=>fold(true));}
  else{current=chosen.length===chord.length&&chosen.every(id=>chord.includes(id))?chord:[];setTimeout(paint);}
 }));
 // Beside the chord that is open, a tap adds the next one at once.
 canvas.addEventListener('pointerdown',e=>{
  if(!panel||!e.isPrimary||!roll.selection.size||roll.several)return;
  const near=[...canvas.querySelectorAll('.event')].map(n=>n.getBoundingClientRect()).some(r=>e.clientX>r.left-26&&e.clientX<r.right+26&&e.clientY>r.top-14&&e.clientY<r.bottom+14);
  if(!near&&!e.target.closest?.('.handle')){current=[];roll.select([]);}
 },true);
 // While the root is under the finger, the others go along.
 const others=roll.addOverlay((layer,{path,visible,node})=>{layer.append(...ghosts.filter(visible).map(e=>node('path',{d:path(e),class:'chord-ghost'})));});
 const marks=roll.addOverlay((layer,{path,visible,node})=>{if(panel&&opened())layer.append(...found(current).filter(visible).map(e=>node('path',{d:path(e),class:'chord-now'})));},{place:'under'});
 function clear(){if(ghosts.length){ghosts=[];others.redraw();}}
 function follow(note){
  if(!panel||!note||state().realized.events.some(e=>e.id===note.id))return;const from=pitchOf(note);
  ghosts=chordPitches(from,shape,snap).filter(p=>p!==from).map((p,i)=>({...note,id:'ghost-'+i,pitchCurve:note.pitchCurve.map(k=>({...k,pitch:k.pitch+p-from}))}));others.redraw();
 }
 roll.on('pointer',({note})=>follow(note));
 roll.on('carry',({note,phase})=>{if(['end','cancel'].includes(phase))clear();else follow(note);});
 for(const end of ['pointerup','pointercancel'])addEventListener(end,()=>setTimeout(clear));

 // ---- Hearing it ---------------------------------------------------------------------
 let sounding=[],quiet=0;
 function hush(){clearTimeout(quiet);for(const v of sounding)v?.release();sounding=[];}
 function hear(cents=shape){hush();sounding=chordPitches(tonic(),cents,snap).map(p=>voice(pitchToHz(p)));quiet=setTimeout(hush,HOLD);}
 const tapped=async cents=>{try{await wake();}catch(e){status('Audio: '+e.message,true);return;}if(panel)hear(cents);};

 // ---- Choosing one -------------------------------------------------------------------
 /** The choice is made: change the chord that is open, or keep it for the next tap. */
 function apply(label){
  if(opened()){const notes=found(current).sort((a,b)=>pitchOf(a)-pitchOf(b)),first=notes.find(e=>Math.abs(pitchOf(e)-root)<.01)??notes[0];
   const ids=attempt(()=>become([first.id,...current.filter(id=>id!==first.id)],pitchOf(first),label));if(ids){current=ids;roll.select(ids);}
  }else placed=[];
  void tapped();
 }
 function menu(){
  const rail=el('div','rail',null,{role:'tablist','aria-label':'Kinds of chord'}),shown=CHORD_KINDS.find(k=>k.id===kind);
  for(const k of [...CHORD_KINDS,{id:BUILD,label:'Build'}]){const b=el('button','',k.label,{type:'button',role:'tab','aria-selected':String(k.id===kind)});b.onclick=()=>{kind=k.id;paint();};rail.append(b);}
  if(!shown)return [rail,build()];
  const tiles=el('div','tiles');
  for(const chord of shown.chords){
   const b=el('button','tile',null,{type:'button','aria-pressed':String(chord.name===name),'aria-label':chord.name+' '+chord.label});
   b.append(el('b',chord.name.length>11?'long':'',chord.name),el('small','',chord.label));
   b.onclick=()=>{name=chord.name;shape=chordCents(name);apply('Change to '+name);fold(true);};tiles.append(b);
  }
  return [rail,tiles];
 }
 function toggle(cents){shape=toggleChordNote(tonic(),shape,cents,snap);name=nameChord(chordPitches(tonic(),shape,snap),snap)?.name??null;apply('Change the chord');paint();}
 /** The steps of the tuning around a circle, to slide along, and the intervals over the root. */
 function build(){
  const box=el('div','build'),{settings,value}=state(),refs=value.project.context?.collection.references??[],ref=snapping(settings)?refs.find(r=>settings.pitchTargets.some(t=>t.referenceId===r.id)):null;
  const period=ref?.period?centsOf(ref.period):1200,from=tonic(),steps=stepsOver(from,period,snap),intervals=chordIntervals(from,shape,snap);
  const at=c=>{const a=2*Math.PI*c/period-Math.PI/2;return [100+84*Math.cos(a),100+84*Math.sin(a)];},inside=[...new Set(chordPitches(from,shape,snap).map(p=>((p-from)%period+period)%period))].sort((a,b)=>a-b);
  const picture=svg('svg',{viewBox:'0 0 200 200',role:'img','aria-label':'The chord on the steps over its root'});picture.append(svg('circle',{class:'ring',cx:100,cy:100,r:84}));
  if(inside.length>1)picture.append(svg('path',{class:'poly',d:'M'+inside.map(c=>at(c).map(x=>x.toFixed(1)).join(' ')).join('L')+'Z'}));
  const small=steps.length>45?2.6:steps.length>26?3.6:5;
  for(const c of steps){const [cx,cy]=at(c),on=inside.some(x=>Math.abs(x-c)<.05);picture.append(svg('circle',{class:c?on?'dot on':'dot':'root',cx,cy,r:on||!c?7:small}));}
  const aim=svg('circle',{class:'aim',r:11,cx:-50,cy:-50}),big=svg('text',{class:'big',x:100,y:100}),under=svg('text',{class:'small',x:100,y:124});picture.append(aim,big,under);
  // The middle says where the finger is. Letting go takes that step in or out.
  let held=null;const equal=describeSystem(ref)?.family==='equal';
  function move(e){
   const b=picture.getBoundingClientRect(),angle=(Math.atan2(e.clientY-b.top-b.height/2,e.clientX-b.left-b.width/2)/(2*Math.PI)+1.25)%1*period,far=c=>Math.min(Math.abs(c-angle),period-Math.abs(c-angle));
   const c=steps.reduce((a,b)=>far(b)<far(a)?b:a);if(c===held)return;held=c;const [x,y]=at(c),just=intervals.reduce((a,b)=>Math.abs(b.cents-c)<Math.abs(a.cents-c)?b:a);
   aim.setAttribute('cx',x);aim.setAttribute('cy',y);big.textContent=equal?steps.indexOf(c)+'\\'+steps.length:Math.round(c)+'¢';
   under.textContent=!c?'root':Math.abs(just.cents-c)<9?just.ratio:Math.round(c)+'¢';hear([0,c]);
  }
  picture.onpointerdown=e=>{picture.setPointerCapture(e.pointerId);held=null;move(e);};
  picture.onpointermove=e=>{if(held!==null)move(e);};
  picture.onpointerup=()=>{const c=held;held=null;if(c)toggle(c);else paint();};
  picture.onpointercancel=()=>{held=null;paint();};
  const circle=el('div','circle'),grid=el('div','intervals',null,{role:'group','aria-label':'Intervals over the root'});circle.append(picture);
  for(const i of intervals){const b=el('button','',i.ratio,{type:'button','aria-pressed':String(i.on)});b.onclick=()=>toggle(i.cents);grid.append(b);}
  box.append(circle,grid);return box;
 }
 const snapping=settings=>settings.snapSource==='tonal';

 // ---- The line, the menu and the button at the last chord -----------------------------
 function line(){
  const on=opened(),b=el('button','line',null,{type:'button','aria-expanded':String(!folded)});b.dataset.on=String(on);
  b.append(el('span','',!on?'Tap the notes to add':current.length>1?'Change this chord':'Make this note'),el('b','',name??'your chord'));
  const arrow=svg('svg',{viewBox:'0 0 24 24','aria-hidden':'true'});arrow.append(svg('path',{d:folded?'M6 15l6-6 6 6':'M6 9l6 6 6-6'}));b.append(arrow);
  b.onclick=()=>fold(!folded);return b;
 }
 const change=el('button','','Change',{type:'button',id:'chord-change'});
 change.onclick=()=>{current=placed.filter(id=>events().some(e=>e.id===id));placed=[];if(!current.length)return paint();roll.select(current);read();fold(false);};
 function mark(){
  const notes=panel&&!opened()&&folded?found(placed):[];if(!notes.length){change.remove();return;}
  const {x,y,plot,pixel}=roll.geometry(),box=canvas.getBoundingClientRect(),px=notes.map(e=>y(pitchOf(e))/pixel.y+box.top),left=x(notes[0].start)/pixel.x+box.left,top=box.top+plot.top/pixel.y,floor=panel.getBoundingClientRect().top;
  if(left<box.left||left>innerWidth-30||Math.max(...px)<top||Math.min(...px)>floor){change.remove();return;}
  // Above the chord, so that the next one has its place beside it, or below it when there is no room.
  const above=Math.min(...px)-52,at=Math.min(above<top-26?Math.max(...px)+10:above,floor-46);
  if(!change.isConnected)main.append(change);change.style.left=Math.min(left,innerWidth-92)+'px';change.style.top=at+'px';
 }
 function place(){
  if(!panel)return;const row=document.getElementById('systems').getBoundingClientRect(),bar=document.querySelector('.roll-controls').getBoundingClientRect().top;
  // On a short screen the open menu takes the rhythm row too. The full view has none.
  const under=!row.height||!folded&&innerHeight<SHORT?bar:row.top,over=keys.getBoundingClientRect();
  panel.style.bottom=innerHeight-(over.height?Math.min(over.top,under):under)+'px';
 }
 function paint(){if(!panel)return;panel.dataset.folded=String(folded);panel.replaceChildren(line(),...folded?[]:menu());place();others.redraw();marks.redraw();mark();lift();}
 // The open menu lies over the lower notes. The chord it changes comes up from behind it, and goes back.
 function fold(on){
  if(!panel)return;folded=on;paint();
  if(on){if(lifted){const {view}=roll.geometry();roll.setView({...view,low:view.low+lifted},{explicit:true});lifted=0;}}
  mark();
 }
 function lift(){
  if(folded||!opened()||roll.busy)return;
  const {view,plot,pixel,y}=roll.geometry(),lowest=Math.max(...found(current).map(e=>y(pitchOf(e))/pixel.y))+canvas.getBoundingClientRect().top,hidden=lowest+16-panel.getBoundingClientRect().top;
  if(hidden>1){roll.setView({...view,low:view.low-hidden*pixel.y/plot.height*view.range},{explicit:true});lifted+=view.low-roll.geometry().view.low;}
 }
 const settle=()=>{if(panel){place();lift();}mark();};
 roll.on('view',()=>requestAnimationFrame(mark));
 for(const part of [keys,canvas])new ResizeObserver(settle).observe(part);
 addEventListener('resize',settle);
 host.subscribe(()=>queueMicrotask(()=>{
  if(!panel||busy)return;const here=new Set(events().map(e=>e.id));current=current.filter(id=>here.has(id));placed=placed.filter(id=>here.has(id));if(opened())read();setTimeout(paint);
 }));

 return {
  get on(){return !!panel;},
  /** The page's own tool must be the hand while this is on. After Erase the menu stays folded. */
  start({quietly=false}={}){
   if(panel||choice.hidden)return;current=[];placed=[];lifted=0;
   panel=el('section','',null,{id:'chords',role:'group','aria-label':'Chords'});main.append(panel);main.dataset.chords='true';roll.select([]);fold(quietly);
  },
  stop(){if(!panel)return;hush();fold(true);panel.remove();panel=null;current=[];placed=[];change.remove();delete main.dataset.chords;clear();marks.redraw();}
 };
}
