/* eslint-env browser */
// While a finger carries a note, it hides the steps and beats under it. So the upper right corner shows them larger: five
// steps with their names, and the bar the note is in, from its line to the next one. It only shows; the note goes with the
// finger (`carry` in XenRoll). The lines in it keep still, and the note moves across them.
import {evaluateIntervalValueCents,pitchToHz} from 'xencore';
import {inverseProjectedBeat,projectBeat,projectCollectionGuides,projectRhythmicGuides,referenceSpansAt} from 'xencore/rhythm';
import {guideLabelFor,MIN_PITCH,MAX_PITCH} from 'xencore/project';

const ROW=38,RULER=22,NAMES=56,WIDEST=178,CLEAR=14,RETURN=24;   // CSS pixels
const node=(tag,attributes={},text)=>{const n=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [k,v] of Object.entries(attributes))n.setAttribute(k,v);if(text!==undefined)n.textContent=text;return n;};
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));

export function installNoteZoom({roll,host}){
 const main=document.querySelector('main'),canvas=roll.element;
 let box=null,now=null;

 // ---- Up and down: the steps ----------------------------------------------------
 const tuned=()=>host.snapshot().settings.snapSource==='tonal';
 /** The next step up or down, or 100 cents without a tuning. Null at the end of the range. */
 function beside(pitch,way){
  if(!tuned()){const to=pitch+100*way;return to<MIN_PITCH||to>MAX_PITCH?null:to;}
  try{return (way>0?host.snap(pitch+.001,pitch+.001,MAX_PITCH):host.snap(pitch-.001,MIN_PITCH,pitch-.001))?.pitch??null;}catch{return null;}
 }
 /** The step `n` away from where the note began. Each is found once. */
 function step(n){
  if(now.steps.has(n))return now.steps.get(n);
  const from=step(n-Math.sign(n)),to=from===null?null:beside(from,Math.sign(n));now.steps.set(n,to);return to;
 }
 function name(pitch){
  const hz=pitchToHz(pitch),plain={text:hz.toPrecision(4),root:false,cents:tuned()?'':'Hz'};
  if(!tuned())return plain;
  const context=host.snapshot().value.project.context;let guide=null;try{guide=host.snap(pitch,MIN_PITCH,MAX_PITCH);}catch{/* none */}
  if(!guide||Math.abs(guide.pitch-pitch)>.01)return {...plain,cents:'Hz'};
  const labels=guide.members.map(m=>({m,label:guideLabelFor(context,m)})).filter(l=>l.label),{m,label}=labels.find(l=>l.label.root)??labels[0]??{};
  if(!label)return {...plain,cents:'Hz'};
  const ref=context.collection.references.find(r=>r.id===m.referenceId),step=ref.members.find(x=>x.id===m.memberId),below=label.part?label.part*evaluateIntervalValueCents(ref.period):0;
  return {text:label.text,root:label.root,cents:Math.round(below+evaluateIntervalValueCents(step.interval))+'¢'};
 }

 // ---- Across: the bar -------------------------------------------------------------
 /** The bar of the first rhythm that a time is in, with its beats and lines. Without a rhythm, that second. */
 function bar(time){
  const {value:{rhythm,project:{tempoMap}},settings}=host.snapshot(),grid=rhythm?.grids[0]?.grid;
  if(!grid||!tempoMap){
   const from=Math.floor(time+1e-9);
   return {from,to:from+1,names:[from+' s',from+1+' s'],beats:[],lines:[.25,.5,.75].map(s=>from+s),beside:.1};
  }
  const [span]=referenceSpansAt(grid,inverseProjectedBeat(tempoMap,time+1e-7),{levelIds:['cycle']}),n=Number(span.cycleIndex)+1;
  const from=projectBeat(tempoMap,span.start).seconds,to=projectBeat(tempoMap,span.end).seconds,inside=t=>t>from+1e-7&&t<to-1e-7;
  const pulse=grid.levels.find(l=>l.id==='pulse')?.id,beats=pulse?projectRhythmicGuides(grid,tempoMap,from,to,{levelIds:[pulse],maxGuides:64}).map(g=>g.seconds).filter(inside):[];
  let lines=[];try{lines=projectCollectionGuides(rhythm,tempoMap,from,to,{selection:settings.rhythmTargets,maxGuides:64}).map(g=>g.seconds).filter(inside);}catch{/* too many to tell apart */}
  return {from,to,names:[String(n),String(n+1)],beats:beats.map((at,k)=>({at,name:n+'.'+(k+2)})),lines,beside:Math.min((to-from)*.14,(to-from)/(beats.length+1)*.6)};
 }

 // ---- The picture -------------------------------------------------------------------
 function draw({note,between}){
  const {w,h}=now,pitch=note.pitchCurve[0].pitch,picture=node('svg',{width:w,height:h});
  // Which row the note is on. Between steps, without a tuning, it is on the nearest one.
  const off=n=>{const p=step(n);return p===null?Infinity:Math.abs(p-pitch);};
  while(off(now.row+1)<off(now.row))now.row++;
  while(off(now.row-1)<off(now.row))now.row--;
  now.middle=clamp(now.middle??now.row,now.row-1,now.row+1);
  const away=tuned()?between*.3:(pitch-step(now.row))/100,centre=RULER+(h-RULER)/2,y=n=>centre-(n-now.middle)*ROW,here=y(now.row);
  const {from,to,names,beats,lines,beside:side}=now.bar?.from<=note.start+1e-7&&note.start<now.bar.to-1e-7?now.bar:now.bar=bar(note.start);
  const start=from-side,scale=(w-NAMES)/(to-from+2*side),x=t=>NAMES+(t-start)*scale,end=start+(w-NAMES)/scale;
  const line=(kind,a,b,c,d)=>picture.append(node('line',{class:kind,x1:a,y1:b,x2:c,y2:d}));
  picture.append(node('rect',{class:'on',x:0,y:here-ROW/2,width:w,height:ROW}));
  if(!lines.some((t,k)=>k&&(t-lines[k-1])*scale<4))for(const t of lines)line('fine',x(t),RULER,x(t),h);
  const room=beats.length?(to-from)/(beats.length+1)*scale:0;
  if(room>5)for(const {at,name:text} of beats){line('beat',x(at),RULER-5,x(at),h);if(room>=21)picture.append(node('text',{class:'count',x:x(at),y:RULER-8,'text-anchor':'middle'},text));}
  for(const [k,t] of [from,to].entries()){line('bar',x(t),0,x(t),h);picture.append(node('text',{class:'bar-name',x:x(t)+(k?-4:4),y:RULER-7,'text-anchor':k?'end':'start'},names[k]));}
  const rows=[];for(let n=now.middle-3;n<=now.middle+3;n++){const p=step(n);if(p!==null&&y(n)>RULER+4&&y(n)<h)rows.push({n,p,at:y(n),...name(p)});}
  for(const r of rows)line('step'+(r.root?' root':''),NAMES,r.at,w,r.at);
  for(const e of now.others){
   if(e.start>=end||e.start+e.duration<=start)continue;
   const p=e.pitchCurve[0].pitch,row=rows.find(r=>Math.abs(r.p-p)<1);if(!row)continue;
   const a=Math.max(NAMES,x(e.start)),b=Math.min(w,x(e.start+e.duration)),bit=node('rect',{class:'other',x:a+.5,y:row.at-7,width:Math.max(1,b-a-1),height:14});
   bit.style.fill=colour(e.id);picture.append(bit);
  }
  line('at',x(note.start),RULER-5,x(note.start),h);
  picture.append(node('rect',{class:'note',x:x(note.start),y:here-9-away*ROW,width:Math.max(5,Math.min(w,x(note.start+note.duration))-x(note.start)),height:18,rx:2}));
  for(const r of rows){
   const on=r.n===now.row,said=on&&!tuned()?name(pitch):r;
   picture.append(node('text',{class:'name'+(on?' now':'')+(r.root?' root':'')+(said.text.length>6?' long':''),x:NAMES-6,y:r.at+(on&&said.cents?1:5),'text-anchor':'end'},said.text));
   if(on&&said.cents)picture.append(node('text',{class:'cents',x:NAMES-6,y:r.at+14,'text-anchor':'end'},said.cents));
  }
  for(const edge of [here-ROW/2,here+ROW/2])line('edge',0,edge,w,edge);
  line('under',0,RULER,w,RULER);box.replaceChildren(picture);
 }
 /** Notes have their track's colour, as on the roll. */
 function colour(id){
  if(!now.colours.has(id)){const drawn=canvas.querySelector('[data-event-id="'+CSS.escape(id)+'"]');now.colours.set(id,drawn?getComputedStyle(drawn).stroke:'var(--accent)');}
  return now.colours.get(id);
 }

 // ---- Its place ------------------------------------------------------------------------
 const side=left=>left?8:innerWidth-now.w-12;
 function stand(left){now.left=left;box.style.left=side(left)+'px';}
 /** The upper right corner. Only while the finger or the note would be under it does it wait in the upper left. */
 function giveWay({note,clientX,clientY}){
  const g=roll.geometry(),r=canvas.getBoundingClientRect(),px=t=>r.left+g.x(t)/g.pixel.x,y=r.top+g.y(note.pitchCurve[0].pitch)/g.pixel.y,bottom=box.getBoundingClientRect().bottom,wide=now.w+4;
  const finger=(left,more=0)=>clientY<bottom+CLEAR+more&&clientX>side(left)-CLEAR-more&&clientX<side(left)+wide+CLEAR+more;
  const covers=(left,more=0)=>y<bottom+6+more&&px(note.start)<side(left)+wide&&px(note.start+note.duration)>side(left)-more;
  if(!now.left){if((finger(false)||covers(false)&&!covers(true))&&!finger(true))stand(true);}
  else if(finger(true)&&!finger(false)||!finger(false,RETURN)&&!covers(false,RETURN))stand(false);
 }

 function open(carry){
  close();
  box=document.createElement('div');box.id='note-zoom';box.setAttribute('aria-hidden','true');main.append(box);canvas.dataset.carry='';
  const w=Math.floor(Math.min(WIDEST,innerWidth/2-24)),moving=roll.selection;
  now={w,h:RULER+5*ROW,steps:new Map([[0,carry.note.pitchCurve[0].pitch]]),row:0,colours:new Map(),others:host.snapshot().realized.events.filter(e=>e.id!==carry.note.id&&!moving.has(e.id))};
  stand(false);giveWay(carry);draw(carry);navigator.vibrate?.(8);
 }
 function close(){if(!box)return;cancelAnimationFrame(now.frame);box.remove();box=now=null;delete canvas.dataset.carry;}
 roll.on('carry',carry=>{
  if(carry.phase==='start'){open(carry);return;}
  if(!box)return;
  if(carry.phase!=='move'){close();return;}
  giveWay(carry);now.last=carry;now.frame??=requestAnimationFrame(()=>{now.frame=null;draw(now.last);});
 });
}
