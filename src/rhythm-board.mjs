/* eslint-env browser */
// Every rhythm at once on a phone: as rows of steps over the same stretch of time, or as rings on a wheel. Both have the
// same settings, and what is changed here is the song's own rhythms. The Rhythm panel has the rest; the wider page has only that.
import {
  readLane,signatureLabel,planLane,planAddLane,planRemoveLane,planLaneNudge,planLaneHits,planBar,laneSteps,laneHitsBetween,spreadHits,
  readGuides,SUBDIVISION_CHOICES,subdivisionChoiceId,subdivisionLabel
} from 'xencore/project';
import {guideColor} from './guides-panel.mjs';

const $=id=>document.getElementById(id);
const el=(tag,name,text,attrs={})=>{const n=document.createElement(tag);if(name)n.className=name;if(text!=null)n.textContent=text;for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);return n;};
const svg=(tag,attrs={})=>{const n=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);return n;};
const number=text=>{const [a,b=1]=String(text).split('/').map(Number);return a/b;};
const VIEW_KEY='nv:studio:rhythm-view',GROUP='rhythm-board',MOST_STEPS=32,MOST_DRAWN=160,TURN=2*Math.PI;
const COUNTS=[2,3,4,5,6,7,8,9,10,11,12,13,15,16];
const CLICKS=[880,1320,1100,1650,1980,740];   // a pitch for each rhythm; the first step of its bar is a fifth above

export function createRhythmBoard({host,rhythm,sound,openAll,closeSheet,status,onChange}){
 let panel=null,chosen=null,asking=false,more=false,shown=null,view='rows';
 try{if(localStorage.getItem(VIEW_KEY)==='wheel')view='wheel';}catch{}
 const doc=()=>host.snapshot().value,grids=()=>doc().rhythm?.grids??[];

 /** The song's rhythms as this panel shows them. The first is the bar that the others are measured against. */
 function lanes(){
  const d=doc(),all=grids(),styles=readGuides(d.guides).rhythm,bar=all[0]?.grid.period;
  return all.map(({id,grid},index)=>{
   const spec=readLane(grid),steps=laneSteps(grid),fits=grid.period===bar,first=index===0;
   return {id,grid,index,first,fits,spec,n:steps?.starts.length??0,hits:steps?.hits??[],period:number(grid.period),origin:number(grid.origin),
    starts:(steps?.starts??[]).map(number),color:guideColor(styles[id],index,'rhythm'),label:!spec?'Custom':!first&&fits?String(steps.starts.length):signatureLabel(spec)};
  });
 }
 const current=all=>all.find(l=>l.id===chosen)??all[0];

 // ---- Edits ----------------------------------------------------------------
 const act=edit=>()=>{try{edit();}catch(e){status(e.message,true);}paint();};
 // Taking a rhythm away needs no question here: it is one tap to undo.
 const run=plan=>{if(plan)rhythm.run({...plan,confirm:null});};
 function add(n){
  const all=grids(),plan=planAddLane(doc(),all.length?{kind:'pulses',count:n,fromId:all[0].id,everyTrack:true}:{kind:'signature',beats:n});
  asking=false;chosen=plan.gridId;run(plan);
  if(!$('rhythm-show').checked)$('rhythm-show').click();
 }
 function setCount(l,n){
  if(n<1||n>MOST_STEPS)return;
  const patch=l.spec.mode==='span'?{count:n}:l.first||!l.fits?{top:n}:{mode:'span',count:n,period:l.grid.period};
  run(l.first?planBar(doc(),l.id,patch):planLane(doc(),l.id,patch));
 }
 function sameBar(l){run(planLane(doc(),l.id,{mode:'span',count:l.n,period:grids()[0].grid.period}));}
 function ownBar(l){run(planLane(doc(),l.id,{mode:'signature',top:l.n,bottom:readLane(grids()[0].grid)?.bottom??4}));}
 function setUnit(l,bottom){run(l.first?planBar(doc(),l.id,{mode:'signature',top:l.n,bottom}):planLane(doc(),l.id,{bottom}));}
 function shift(l,steps){run(planLaneNudge(doc(),l.id,l.grid.levels.find(x=>x.id==='pulse')?.steps[0]??1,steps));}
 /** Played, accented, silent, and round again. */
 function change(l,k){chosen=l.id;run(planLaneHits(doc(),l.id,l.hits.map((h,i)=>i===k?(h+1)%3:h)));}

 // ---- Hearing them together, over and over --------------------------------
 let hearing=false,began=0,upTo=0,timer=0,frame=0;
 const beat=()=>60/number(doc().project.tempoMap?.points[0].bpm??120);
 function hear(on){
  if(on===hearing)return;
  hearing=on;clearInterval(timer);cancelAnimationFrame(frame);sound.audio.cancelGroup(GROUP);
  if(on)void start();
  paint();
 }
 async function start(){
  try{await sound.unlock();}catch(e){status('Audio: '+e.message,true);hear(false);return;}
  if(!hearing)return;
  sound.stopPlayback();began=sound.audio.currentTime()+.08;upTo=0;
  timer=setInterval(schedule,60);schedule();follow();
 }
 /** Sound the next moments of every rhythm. A change is heard at its next step. */
 function schedule(){
  if(sound.playing()){hear(false);return;}
  const seconds=beat(),now=(sound.audio.currentTime()-began)/seconds,to=now+.24/seconds,from=Math.max(upTo,now);
  if(to<=from)return;
  const voices=[];
  for(const l of lanes())for(const {beat:at,step,hit} of laneHitsBetween(l.grid,from,to)){
   const onset=began+at*seconds,down=step===0;
   voices.push({voiceId:l.id+'-'+Math.round(at*1e6),onsetAudioSeconds:onset,releaseAudioSeconds:onset+.045,frequencyHz:CLICKS[l.index%CLICKS.length]*(down?1.5:1),gain:(hit===2?.2:.11)*(down?1.25:1)});
  }
  upTo=to;
  if(voices.length)try{sound.audio.scheduleFrequencyVoices(voices,{groupId:GROUP});}catch(e){status('Audio: '+e.message,true);hear(false);}
 }
 function follow(){if(!hearing||!panel)return;light();frame=requestAnimationFrame(follow);}
 function light(){
  const now=hearing?Math.max(0,(sound.audio.currentTime()-began)/beat()):null,all=lanes(),span=spanOf(all);
  for(const l of all){
   const turn=now===null?0:(((now-l.origin)%l.period)+l.period)%l.period,step=now===null?-1:l.starts.findLastIndex(s=>s<=turn+1e-6);
   const time=now===null?0:now%span;
   for(const n of panel.querySelectorAll('[data-lane="'+l.id+'"][data-step]')){
    // A rhythm that comes round more than once has a cell for each time.
    const here=n.dataset.from===undefined||(time>=Number(n.dataset.from)-1e-6&&time<Number(n.dataset.to)-1e-6);
    n.classList.toggle('lit',Number(n.dataset.step)===step&&here);
   }
   panel.querySelector('[data-hand="'+l.id+'"]')?.setAttribute('transform','rotate('+(now===null?0:(now%l.period)/l.period*360)+')');
  }
 }
 const spanOf=all=>Math.max(...all.map(l=>l.period));

 // ---- Rows: every rhythm over the same stretch of time ----------------------
 function rows(all){
  const box=el('div','rows'),span=spanOf(all),on=current(all);
  for(const l of all){
   const row=el('div','lane');row.style.setProperty('--lane',l.color);row.dataset.on=String(l===on);
   const name=el('button','who',l.label,{type:'button','aria-label':'Rhythm '+l.label,'aria-pressed':String(l===on)});
   name.append(el('small','',l.first?'the bar':l.fits?'same bar':'own bar'));name.onclick=()=>{chosen=l.id;asking=false;paint();};
   const cells=el('div','cells'),start=((l.origin%l.period)+l.period)%l.period;
   if(l.n*span/l.period<=MOST_DRAWN)for(let bar=-1;bar*l.period+start<span-1e-9;bar++)for(let k=0;k<l.n;k++){
    const from=start+bar*l.period+l.starts[k],to=start+bar*l.period+(l.starts[k+1]??l.period),a=Math.max(0,from),b=Math.min(span,to);
    if(b-a<1e-9)continue;
    const cell=el('button','cell'+(from>=l.period-1e-9?' again':''),null,{type:'button','data-lane':l.id,'data-step':k,'data-hit':l.hits[k],'data-from':a,'data-to':b,'aria-label':stepName(l,k)});
    cell.style.left='calc('+a/span*100+'% + 1px)';cell.style.width='calc('+(b-a)/span*100+'% - 2px)';cell.onclick=act(()=>change(l,k));cells.append(cell);
   }else cells.append(el('p','',l.n+' steps'));
   row.append(name,cells);box.append(row);
  }
  return box;
 }
 const stepName=(l,k)=>'Step '+(k+1)+' of '+l.n+', '+['silent','played','accented'][l.hits[k]];

 // ---- The wheel: once around a ring is its bar --------------------------------
 function wheel(all,size){
  const outer=size/2-14,gap=Math.min(30,(outer-34)/all.length),on=current(all);
  const s=svg('svg',{class:'wheel',viewBox:[-size/2,-size/2,size,size].join(' '),width:size,height:size,role:'group','aria-label':'Rhythms on a wheel'});
  s.append(svg('line',{class:'top',x1:0,x2:0,y1:-outer-10,y2:-28}));
  for(const l of all){
   const r=outer-l.index*gap,ring=svg('g');ring.style.setProperty('--lane',l.color);
   ring.append(svg('circle',{class:'ring'+(l===on?' on':''),r}),svg('line',{class:'hand','data-hand':l.id,x1:0,x2:0,y1:-r+gap/2,y2:-r-(l.first?8:gap/2)}));
   const dot=Math.max(4,Math.min(10,Math.PI*r/l.n-2,gap/2-3));
   if(l.n<=MOST_DRAWN)l.starts.forEach((start,k)=>{
    const a=(l.origin+start)/l.period*TURN-TURN/4;
    const mark=svg('circle',{class:'dot',cx:Math.cos(a)*r,cy:Math.sin(a)*r,r:l.hits[k]===2?dot+3:dot,'data-lane':l.id,'data-step':k,'data-hit':l.hits[k],role:'button','aria-label':'Rhythm '+l.label+', '+stepName(l,k).toLowerCase()});
    mark.onclick=e=>{if(!e.detail)act(()=>change(l,k))();};   // from a screen reader; fingers are below
    ring.append(mark);
   });
   s.append(ring);
  }
  const hub=svg('g',{class:'hub',role:'button','aria-label':hearing?'Stop':'Hear them'});
  hub.append(svg('circle',{r:24}),svg('path',{d:hearing?'M-7 -8h5v16h-5zM2 -8h5v16h-5z':'M-6 -9v18l15 -9z'}));hub.onclick=e=>{if(!e.detail)hear(!hearing);};s.append(hub);
  // One finger on a ring: a tap changes the nearest step, or chooses the ring, and going around turns it.
  let touch=null;
  const at=e=>{const b=s.getBoundingClientRect();return {x:(e.clientX-b.left-b.width/2)*size/b.width,y:(e.clientY-b.top-b.height/2)*size/b.height};};
  const dots=l=>[...s.querySelectorAll('.dot')].filter(n=>n.dataset.lane===l.id);
  s.onpointerdown=e=>{
   if(touch||e.button)return;
   const p=at(e),d=Math.hypot(p.x,p.y);
   if(d<27)touch={hub:true};
   else{
    if(d>outer+16||d<outer-(all.length-1)*gap-gap/2-4)return;
    touch={l:all[Math.max(0,Math.min(all.length-1,Math.round((outer-d)/gap)))],p,angle:Math.atan2(p.y,p.x),steps:0,dragged:false};
   }
   touch.id=e.pointerId;s.setPointerCapture(e.pointerId);
  };
  s.onpointermove=e=>{
   if(touch?.id!==e.pointerId||touch.hub||!touch.l.n)return;
   const p=at(e);if(!touch.dragged&&Math.hypot(p.x-touch.p.x,p.y-touch.p.y)<12)return;
   touch.dragged=true;
   const step=TURN/touch.l.n;let turned=Math.atan2(p.y,p.x)-touch.angle;
   turned-=Math.round((turned-touch.steps*step)/TURN)*TURN;touch.steps=Math.round(turned/step);
   for(const n of dots(touch.l))n.setAttribute('transform','rotate('+touch.steps*360/touch.l.n+')');
  };
  s.onpointerup=e=>{
   if(touch?.id!==e.pointerId)return;
   const {hub:centre,l,p,dragged,steps}=touch;touch=null;
   if(centre){hear(!hearing);return;}
   act(()=>{
    chosen=l.id;asking=false;
    if(dragged){if(steps%l.n)shift(l,steps%l.n);return;}
    const away=n=>Math.hypot(n.cx.baseVal.value-p.x,n.cy.baseVal.value-p.y),near=dots(l).sort((a,b)=>away(a)-away(b))[0];
    if(near&&away(near)<20)change(l,Number(near.dataset.step));
   })();
  };
  s.onpointercancel=()=>{touch=null;paint();};
  return s;
 }
 function around(all){
  const box=el('div','around'),names=el('div','names',null,{role:'group','aria-label':'Rhythms'}),on=current(all);
  for(const l of all){
   const b=el('button','',l.label,{type:'button','aria-label':'Rhythm '+l.label,'aria-pressed':String(!asking&&l===on)});b.style.setProperty('--lane',l.color);
   b.onclick=()=>{chosen=l.id;asking=false;paint();};names.append(b);
  }
  const {top,bottom}=space();
  box.append(names,wheel(all,Math.max(190,Math.min(330,innerWidth-78,bottom-top-250))));   // 250: the header and the first settings
  return box;
 }

 // ---- Settings of the chosen rhythm, and adding one -------------------------
 function numbers(all){
  const box=el('div','how'),grid=el('div');
  box.append(el('p','',all.length?'How many, evenly, against the bar of '+all[0].label+'?':'How many beats in the bar?'));
  for(const n of COUNTS){const b=el('button','',n,{type:'button','aria-label':'Add '+n});b.onclick=act(()=>add(n));grid.append(b);}
  box.append(grid);return box;
 }
 function settings(l){
  const box=el('div','set');
  const field=(label,control,wide)=>{const f=el('div',wide?'wide':'');f.append(el('span','',label),control);box.append(f);};
  const button=(text,go,{label,pressed,name=''}={})=>{const b=el('button',name,text,{type:'button'});if(label)b.setAttribute('aria-label',label);if(pressed!==undefined)b.setAttribute('aria-pressed',String(pressed));b.onclick=act(go);return b;};
  const stepper=(name,label,value,go)=>{const s=el('div','step',null,{role:'group','aria-label':name});s.append(button('−',()=>go(value-1),{label:name+' down'}),el('output','',value),button('+',()=>go(value+1),{label:name+' up'}));field(label,s);};
  const choices=(label,list,wide)=>{const s=el('div','seg',null,{role:'group','aria-label':label});s.append(...list);field(label,s,wide);};
  const units=[[4,'♩ 1/4'],[8,'1/8'],[16,'1/16']].map(([bottom,text])=>button(text,()=>setUnit(l,bottom),{pressed:l.spec?.mode==='signature'&&l.spec.bottom===bottom}));
  if(l.spec)stepper('Steps',!l.first&&l.fits?'Steps in the bar':'Steps',l.n,n=>setCount(l,n));
  if(l.n)stepper('Hits','Hits, spread evenly',l.hits.filter(Boolean).length,k=>{if(k>=1&&k<=l.n)run(planLaneHits(doc(),l.id,spreadHits(k,l.n)));});
  if(l.first&&l.spec)choices('One step is',units);
  else if(l.spec)choices('Its length',[button('Same bar',()=>sameBar(l),{pressed:l.fits}),button('Own bar',()=>{if(l.fits)ownBar(l);},{pressed:!l.fits})]);
  choices(l.first?'Start':'Start and remove',[button('◂',()=>shift(l,-1),{label:'Start a step earlier'}),button('▸',()=>shift(l,1),{label:'Start a step later'}),
   ...(l.first?[]:[button('Remove',()=>{chosen=null;run(planRemoveLane(doc(),l.id));},{name:'drop'})])]);
  // What is changed less often stays folded away, so that the notes keep their room.
  const fold=el('button','fold',more?'Fewer settings':'More settings',{type:'button','aria-expanded':String(more)});fold.onclick=()=>{more=!more;paint();if(more)panel.scrollTop=panel.scrollHeight;};box.append(fold);
  if(!more)return box;
  if(!l.first&&!l.fits&&l.spec?.mode==='signature')choices('One step is',units,true);
  if(l.spec){
   const now=subdivisionChoiceId(l.spec.sub),list=SUBDIVISION_CHOICES.filter(c=>!['5','6'].includes(c.id)||c.id===now);
   choices('Each step split into',[...list.map(c=>button(c.label.replace('÷',''),()=>run(planLane(doc(),l.id,{sub:c.count?{count:c.count}:c.weights?{weights:c.weights}:null})),{pressed:c.id===now})),
    ...(now==='custom'?[button(subdivisionLabel(l.spec.sub),()=>{},{pressed:true})]:[])],true);
  }
  const all=el('button','all','All rhythm settings',{type:'button'});all.onclick=()=>{close();openAll(l.id);};box.append(all);
  return box;
 }

 // ---- The panel ----------------------------------------------------------------
 function space(){return {top:document.querySelector('.mixer-row').getBoundingClientRect().bottom,bottom:$('systems').getBoundingClientRect().top};}
 function header(){
  const head=el('header'),views=el('div','views',null,{role:'group','aria-label':'Show rhythms as'});
  for(const [id,text] of [['rows','Rows'],['wheel','Wheel']]){
   const b=el('button','',text,{type:'button','aria-pressed':String(view===id)});
   b.onclick=()=>{view=id;try{localStorage.setItem(VIEW_KEY,id);}catch{}paint();};views.append(b);
  }
  const play=el('button','hear',null,{type:'button','aria-pressed':String(hearing)});
  play.innerHTML='<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="'+(hearing?'M6 4h4v16H6zM14 4h4v16h-4z':'M7 4v16l14-8z')+'"/></svg>';play.append(hearing?'Stop':'Hear');play.onclick=()=>hear(!hearing);
  const plus=el('button','','+ Add',{type:'button','aria-expanded':String(asking)}),done=el('button','','Done',{type:'button'});
  plus.onclick=()=>{asking=!asking;paint();};done.onclick=()=>close();
  head.append(views,play,plus,done);return head;
 }
 function paint(){
  if(!panel)return;
  const all=lanes(),scroll=panel.scrollTop,focus=panel.contains(document.activeElement)?document.activeElement:null,key=focus&&(focus.getAttribute('aria-label')??focus.textContent);
  if(!all.length)asking=true;
  const on=current(all);chosen=on?.id??null;
  panel.replaceChildren(header(),...(on?[view==='wheel'?around(all):rows(all)]:[]),asking?numbers(all):settings(on));
  const {top,bottom}=space();panel.style.bottom=innerHeight-bottom+'px';panel.style.maxHeight=bottom-top+'px';panel.scrollTop=scroll;
  if(key)[...panel.querySelectorAll('button')].find(b=>(b.getAttribute('aria-label')??b.textContent)===key)?.focus({preventScroll:true});
  if(hearing)light();
  if(shown!==chosen){shown=chosen;onChange();}   // the rhythm row marks the one that is chosen
 }
 function open(id,ask){
  if(!panel){closeSheet();panel=el('section',null,null,{id:'rhythm-board',role:'dialog','aria-label':'Rhythms'});document.querySelector('main').append(panel);}
  chosen=id;asking=ask;more=false;paint();panel.scrollTop=0;
 }
 function close(){if(!panel)return;hear(false);panel.remove();panel=null;shown=null;onChange();}
 host.subscribe(()=>queueMicrotask(paint));
 document.addEventListener('click',e=>{
  if(panel&&e.target.closest('#menu-tabs,#focus-canvas,.track-title,.track-configure'))close();
  else if(hearing&&e.target.closest('#play,#stop'))hear(false);
 },true);
 document.addEventListener('keydown',e=>{if(panel&&e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();close();}},true);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)hear(false);});
 addEventListener('resize',paint);
 return Object.freeze({
  /** Open it at this rhythm, or close it when that is the one it shows. */
  toggle:id=>{if(panel&&!asking&&id===chosen)close();else open(id,false);},
  add:()=>open(grids()[0]?.id??null,true),
  close,shows:()=>panel?chosen:null
 });
}
