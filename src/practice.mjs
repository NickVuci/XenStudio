/* eslint-env browser */
// Practising the piece on a HexBoard, a real one or the picture. Step by step the board lights the next keys and waits for
// them. In time the piece runs at any speed after a count-in, without the notes that are to be played, and says how it went.
// What a press is worth is XenCore's (createPractice). This has the run, the bar at the bottom and the marks on the piano roll.
// Looks are in practice.css.
import {createProject} from 'xencore/music';
import {createPractice,practiceBeats,practiceTake,readTracks,trackOf} from 'xencore/project';
import {createXenTransport} from 'xencore/transport';
import {createPlayheadClock} from './playhead-clock.mjs';
import {isPhone} from './phone.mjs';
import {trackVoices} from './tracks-panel.mjs';

const STORE='nv:studio:practice',BEST='nv:progress:xenstudio-practice',SPEEDS=[20,150],MOST=200;
const S={mode:'steps',speed:70,click:true,hear:false,repeat:false,lights:'next',offset:0};
// Words for a press. What is worth less has the side that it was off to.
const SAY={part:'And the rest of the chord',step:'Right',repeat:'',wrong:'Wrong key',early:'Too early',late:'Too late',miss:'Missed'};
const words=r=>r.kind!=='hit'?SAY[r.kind]:r.result==='perfect'?'On time':(r.result==='great'?'A little ':'')+(r.offset<0?'early':'late');
const el=(tag,name='',text='',attributes={})=>{const n=document.createElement(tag);if(name)n.className=name;if(text!=='')n.textContent=text;for(const k in attributes)if(attributes[k]!==undefined)n.setAttribute(k,attributes[k]);return n;};
const capital=text=>text&&text[0].toUpperCase()+text.slice(1),percent=x=>Math.round(100*x)+'%',count=(n,one)=>n+' '+one+(n===1?'':'s');

/**
 * `run` makes the sound of a take: it is what a transport's `prepareRun` is. `cursor(seconds)` draws the playhead, and
 * `seek(seconds)` puts it somewhere for good. `voice(hz,track,level)` starts a note. `wake()` turns sound on from a tap,
 * `quiet()` stops whatever plays, and `aside(yes)` puts other panels away while someone practises.
 */
export function installPractice({roll,host,hexBoard,audio,run,cursor,seek,voice,wake,quiet,aside=()=>{},status}){
 const main=document.querySelector('main'),bar=document.getElementById('practice'),toggle=document.getElementById('practice-toggle'),phoneToggle=document.getElementById('practice-phone');
 try{const old=JSON.parse(localStorage.getItem(STORE)??'{}');for(const k in S)if(typeof old[k]===typeof S[k])S[k]=old[k];if(!['steps','time'].includes(S.mode))S.mode='steps';if(!['next','now','none'].includes(S.lights))S.lights='next';S.speed=Math.max(SPEEDS[0],Math.min(SPEEDS[1],Math.round(S.speed)||70));}catch{}
 const save=()=>{try{localStorage.setItem(STORE,JSON.stringify(S));}catch{}};
 let on=false,game=null,off=new Set(),part={kind:'all'},wrong=new Set(),state='idle',last=null,take=null,bars=[],frame=0,shown='',said='',timer=0,nodes=new Map(),heard=0;

 // ---- What there is to play ---------------------------------------------------------------------
 const events=()=>host.snapshot().realized.events,tracks=()=>readTracks(host.snapshot().value.tracks);
 /** The tracks that have notes, with the colour of each. */
 function voices(){
  const list=tracks(),colours=trackVoices(list),has=new Set(events().map(e=>trackOf(list,e.id).id));return list.filter(t=>has.has(t.id)).map(t=>({id:t.id,name:t.name??'Track',colour:Number(colours.get(t.id)??0)}));
 }
 const range=()=>part.kind==='all'?{from:0,to:Infinity}:part;
 /** The notes that are to be played, and how many of them no key of this layout has. */
 function mine(){
  const list=tracks(),{from,to}=range(),all=events().filter(e=>e.start>=from-1e-6&&e.start<to-1e-6&&(part.ids?part.ids.has(e.id):true)&&!off.has(trackOf(list,e.id).id)).map(e=>({e,step:hexBoard.stepOf(e),voice:trackOf(list,e.id).id}));
  return {notes:all.filter(n=>n.step!==null),lost:all.filter(n=>n.step===null).length};
 }
 const barAt=t=>bars.findLast(b=>b.start<=t+1e-6)?.bar,ends=()=>events().reduce((most,e)=>Math.max(most,e.start+e.duration),0);
 const beats=(from,to)=>{const {rhythm,project}=host.snapshot().value;return practiceBeats({tempoMap:project.tempoMap??null,grid:rhythm?.grids[0]?.grid??null,from,to});};
 /** A name for what is practised, to remember the best run of it by. */
 function named(notes){let h=5381;for(const {e} of notes)for(const c of [e.start,e.duration,e.pitchCurve[0].pitch].map(x=>x.toFixed(3)).join())h=(h*33^c.charCodeAt(0))>>>0;return S.mode+' '+notes.length+' '+h.toString(36);}

 // ---- A run --------------------------------------------------------------------------------------
 const clock=createPlayheadClock();
 const transport=createXenTransport({audio,groupId:'practice',onChange:changed,prepareRun:async(all,info)=>{
  // The notes that are to be played are left out, unless they should be heard as well. The clicks are added.
  const own=S.hear?new Set():new Set(take.mine),notes=all.filter(e=>!own.has(e.voiceId)),made=await run(notes,info);if(!info.isCurrent())return made;
  const clicks=take.clicks.map((c,i)=>({voiceId:'metronome:'+i,onsetAudioSeconds:c.at,releaseAudioSeconds:c.at+.035,gain:.1,frequencyHz:c.accent?1320:880}));
  const plain={latencySeconds:0,tailSeconds:.1,schedule:(batch,options)=>audio.scheduleFrequencyVoices(batch,options),dispose(){}};
  return {...(made??plain),events:[...(made?.events??notes),...clicks].sort((a,b)=>a.onsetAudioSeconds-b.onsetAudioSeconds)};
 }});
 const playing=()=>state==='playing';
 /** Begin again from the start: step by step at once, and in time when it is asked for. */
 function ready({keep=false}={}){
  clearTimeout(timer);cancelAnimationFrame(frame);if(['starting','playing'].includes(transport.snapshot().state))transport.stop();
  const {notes,lost}=mine(),{from,to}=range();bars=beats(from,Math.min(to,ends())).bars;wrong=new Set();state='idle';said='';take=null;if(!keep)last=null;
  game=notes.length?createPractice(notes.map(({e,step,voice})=>({id:e.id,start:e.start,duration:e.duration,key:step,voice,bar:barAt(e.start)})),{mode:'steps'}):null;
  if(game&&S.mode==='steps')state='steps';
  said=!events().length?'Open or draw a piece first.':!game?lost?'No key of this layout plays these notes.':'Nothing to play here. Choose a track.':lost?count(lost,'note')+' without a key '+(lost===1?'is':'are')+' left out.':'';
  if(game){const at=notes[0].e.start;seek(at);look(at);}light();mark();paint();
 }
 async function start(){
  const {notes}=mine();if(!notes.length)return;quiet();ready();state='starting';paint();
  try{await wake();}catch(e){status('Audio: '+e.message,true);state='idle';paint();return;}
  const {from,to}=range(),end=Math.min(to,ends()),speed=S.speed/100,{beats:on,count:before}=beats(Math.max(from,0),end),first=part.kind==='all'?0:from;
  const lead=(first-before[0].at)/speed+.15,made=practiceTake(events(),{from:first,to:part.kind==='all'?Infinity:to,speed,lead});
  take={...made,mine:notes.map(n=>n.e.id),lead,before:before.map(b=>made.toRun(b.at)),clicks:[...before,...S.click?on:[]].map(b=>({at:made.toRun(b.at),accent:b.accent})).filter(c=>c.at>=0)};
  game=createPractice(notes.map(({e,step,voice})=>({id:e.id,start:made.toRun(e.start),duration:e.duration/speed,key:step,voice,bar:barAt(e.start)})),{mode:'time',offset:S.offset});heard=0;
  mark();await transport.play(createProject(made.events));
 }
 function changed({reason,error,position}){
  if(reason==='playing'){state='playing';clock.reset(position);frame=requestAnimationFrame(tick);paint();}
  else if(reason==='finished'){heard=Infinity;finish();}
  else if(['interrupted','cancelled'].includes(reason)||error){if(state==='playing'||state==='starting'){status(error?'Practice: '+error.message:'The sound was interrupted. Start again.',true);ready();}}
 }
 function tick(){
  if(!playing())return;const sample=transport.snapshot();heard=sample.position;const at=clock.read(sample,performance.now(),false,0);
  for(const r of game.advance(heard)){said=words(r);mark(r);}
  const moment=Math.max(range().from,take.toPiece(at));look(moment);cursor(moment);light();paint();
  if(game.finished&&heard>=lastEnd())return finish();frame=requestAnimationFrame(tick);
 }
 // The last note rings out, but nobody waits for a long one.
 const lastEnd=()=>{const e=take.events.at(-1);return e?Math.min(e.start+e.duration,e.start+1.5):0;};
 function finish(){
  if(!game||state==='idle')return;cancelAnimationFrame(frame);
  if(S.mode==='time'){for(const r of game.advance(Infinity))mark(r);if(['starting','playing'].includes(transport.snapshot().state))transport.stop();}
  const s=game.summary(),{notes}=mine();last={...s,speed:S.speed,part:label(),best:keepBest(named(notes),s)};state='done';wrong=new Set();said='';shown='';light();
  // Back to where it began, with what became of each note.
  if(S.mode==='time'){const at=notes[0]?.e.start??0;seek(at);look(at);}paint();
  // Step by step it is ready again at once. In time only when it should repeat.
  if(S.mode==='steps')timer=setTimeout(()=>{if(on&&state==='done')ready({keep:true});},1200);else if(S.repeat)timer=setTimeout(()=>{if(on&&state==='done'){const keep=last;void start();last=keep;paint();}},2500);
 }
 /** The best run so far of these notes this way, before this one: in time, at each speed. */
 function keepBest(id,{accuracy}){
  try{
   const all=new Map(JSON.parse(localStorage.getItem(BEST)??'[]')),key=S.mode==='time'?id+' '+S.speed:id,before=all.get(key);all.delete(key);all.set(key,Math.max(before??0,accuracy));
   localStorage.setItem(BEST,JSON.stringify([...all].slice(-MOST)));return before??null;
  }catch{return null;}
 }
 /** Stop or start, from the button, the space bar or the knob. */
 function press(){
  if(S.mode==='steps'){void hearIt();return;}
  if(state==='playing'||state==='starting'){ready();return;}void start();
 }
 /** Play the notes that are due, so that they are known. */
 async function hearIt(){
  if(!game||game.finished)return;await wake();const now=new Set(game.guide(0).now);
  for(const e of events())if(now.has(e.id)){const v=voice(e.pitchCurve[0].pitch,trackOf(tracks(),e.id).id);if(v)setTimeout(()=>v.finish(),Math.max(250,Math.min(1200,e.duration*1000)));}
 }
 function go(by){if(!game||S.mode!=='steps'||state!=='steps')return;game.go(by);wrong=new Set();said='';move();mark();light();paint();}
 /** The playhead goes to the step that is due. */
 function move(){const at=game.at;seek(at);look(at);}
 /** Turn the page when it is needed, and never past the end. */
 function look(at){const {start,span}=roll.view,to=Math.max(0,Math.min(at-span*.15,ends()-span*.97));if((at<start||at>start+span*.85)&&Math.abs(to-start)>1e-6)roll.setView({...roll.view,start:to});}

 // ---- Keys ---------------------------------------------------------------------------------------
 /** A key went down or up, on the picture or on a real board. */
 function played({key,step,down,time}){
  if(!on||!game||!['steps','playing'].includes(state)){if(!down&&wrong.delete(key))light();return;}
  // What was heard when the key moved, which was a moment ago.
  const at=playing()?transport.currentPosition()-Math.max(0,performance.now()-time)/1000:0,r=down?game.press(key,step,at):game.release(key,at);
  if(down&&r?.kind==='wrong')wrong.add(key);else if(!down)wrong.delete(key);
  if(r&&r.kind!=='short'){if(r.kind!=='repeat')said=words(r);if(r.kind==='step'&&r.result==='slip')said='Right now';mark(r);}
  if(S.mode==='steps'&&r?.kind==='step'){last=null;if(game.finished){light();finish();return;}move();}
  light();paint();
 }
 function cue(){
  if(!game||state==='done'||S.lights==='none'&&state!=='idle')return {now:[],next:[],wrong};
  // In time, before it runs, the first notes are lit so that the hands can find them.
  const g=state==='playing'?game.guide(heard):state==='steps'?game.guide(0):{now:[],next:S.lights==='none'?[]:first()};return {now:g.now,next:S.lights==='next'||state==='idle'?g.next:[],wrong};
 }
 const first=()=>{const list=mine().notes,at=list[0]?.e.start;return list.filter(n=>n.e.start-at<=.03).map(n=>n.e.id);};
 function light(){
  if(!on)return;const next=cue(),key=[...next.now,'/',...next.next,'/',...next.wrong].join(' ');if(key===shown)return;shown=key;hexBoard.cue(next);
 }

 // ---- On the piano roll ----------------------------------------------------------------------------
 const GOOD={clean:'right',perfect:'right',great:'right',good:'near',slip:'near',miss:'missed'};
 /** Each note says how it went. Those that are not to be played step back. */
 function mark(only=null){
  if(!on)return;const results=game?.results??new Map(),list=only?.notes??[...nodes.keys()],own=only?null:new Set(mine().notes.map(n=>n.e.id));
  for(const id of list){const n=nodes.get(id);if(!n)continue;if(own)n.classList.toggle('pr-rest',!own.has(id));for(const name of ['right','near','missed'])n.classList.toggle('pr-'+name,GOOD[results.get(id)]===name);}
 }
 function gather(){nodes=new Map([...roll.element.querySelectorAll('.xenroll-notes [data-event-id]')].map(n=>[n.dataset.eventId,n.parentNode]));}
 const shade=roll.addOverlay((layer,{plot,x,node})=>{
  if(!on||part.kind==='all')return;const {from,to}=part,box=(a,b)=>{a=Math.max(plot.left,a);b=Math.min(plot.right,b);if(b>a)layer.append(node('rect',{x:a,width:b-a,y:plot.top,height:plot.bottom-plot.top,class:'pr-out'}));};
  box(plot.left,x(from));box(x(to),plot.right);
 },{place:'over'});
 roll.on('notes',()=>{if(!on)return;gather();mark();choices();});

 // ---- The bar --------------------------------------------------------------------------------------
 const button=(text,go,attributes={},name='')=>{const b=el('button',name,text,{type:'button',...attributes});b.onclick=go;return b;};
 /** A few choices side by side, of which one is on. */
 function segments(title,list,go){
  const box=el('div','pr-seg','',{role:'group','aria-label':title}),all=list.map(([value,text,help])=>{const b=button(text,()=>go(value),{title:help});b.value=value;return b;});box.append(...all);
  return Object.assign(box,{show(value){for(const b of all)b.setAttribute('aria-pressed',String(b.value===value));}});
 }
 const change=more=>{Object.assign(S,more);save();ready();};
 const mode=segments('How to practise',[['steps','Step by step','The board waits for the right keys'],['time','In time','Play along with the piece']],v=>change({mode:v}));
 const hands=el('div','pr-tracks','',{role:'group','aria-label':'What you play'}),section=el('div','pr-seg','',{role:'group','aria-label':'Which part'});
 const slower=button('−',()=>pace(-5),{'aria-label':'Slower'}),faster=button('+',()=>pace(5),{'aria-label':'Faster'}),speed=el('output','','',{'aria-label':'Speed'}),paces=el('div','pr-speed','',{role:'group','aria-label':'Speed'});paces.append(slower,speed,faster);
 const pace=by=>change({speed:Math.max(SPEEDS[0],Math.min(SPEEDS[1],Math.round((S.speed+by)/5)*5))});
 const options=[['click','Click','Hear the beat while you play'],['hear','Hear my notes','The piece plays your notes as well'],['repeat','Repeat','Begin again after each run']].map(([key,text,help])=>{const b=button(text,()=>{if(key==='repeat'){S.repeat=!S.repeat;save();paint();}else change({[key]:!S[key]});},{title:help});return {key,b};});
 const lights=segments('Lights',[['next','Now and next','The next keys are dim, and then bright'],['now','Now','Only the keys to press'],['none','None','Play from the notes']],v=>{S.lights=v;save();shown='';light();paint();}),lit=el('div','pr-lights');lit.append(el('span','','Lights'),lights);
 const top=el('div','pr-top');top.append(mode,hands,section,paces,...options.map(o=>o.b),lit);
 const back=button('Back',()=>go(-1),{title:'The step before'}),skip=button('Skip',()=>go(1),{title:'The step after'}),act=button('',press,{},'pr-main'),middle=el('div','pr-keys');middle.append(back,act,skip);
 const where=el('span','pr-where'),line=el('span','pr-said','',{role:'status'}),grade=el('b','grade'),outcome=el('span','pr-outcome'),more=el('span','pr-more'),tell=el('div','pr-tell');tell.append(where,line,grade,outcome);
 const done=button('Done',()=>show(false),{title:'Back to the piece'}),track=el('div','pr-line'),fill=el('i');track.append(fill);
 const fold=button('Options',()=>{const open=bar.toggleAttribute('data-open');fold.setAttribute('aria-expanded',String(open));},{'aria-expanded':'false'},'pr-fold'),right=el('div','pr-right');right.append(more,fold,done);
 const bottom=el('div','pr-bottom');bottom.append(tell,middle,right);

 const label=()=>part.kind==='all'?'':part.name;
 /** Tracks and parts to choose from, as the piece has them. */
 function choices(){
  const all=voices();hands.hidden=all.length<2;for(const id of off)if(!all.some(v=>v.id===id))off.delete(id);
  hands.replaceChildren(...all.map(v=>{const b=button(v.name,()=>{const last=!off.has(v.id)&&all.filter(x=>!off.has(x.id)).length===1;if(last)return;if(off.has(v.id))off.delete(v.id);else off.add(v.id);if(part.ids)part={kind:'all'};ready();choices();},{'aria-pressed':String(!off.has(v.id)),title:off.has(v.id)?'Play '+v.name+' yourself':'Leave '+v.name+' to the piece'});b.style.setProperty('--c',v.colour?'var(--voice-'+v.colour+')':'var(--accent)');return b;}));
  const chosen=roll.selection.size;
  section.replaceChildren(button('Whole piece',()=>{part={kind:'all'};shade.redraw();ready();choices();},{'aria-pressed':String(part.kind==='all')}),button('Selected notes',choose,{'aria-pressed':String(part.kind==='notes'),title:'Select notes on the piano roll first',...(chosen||part.kind==='notes'?{}:{disabled:''})}),
   ...part.kind==='bars'?[button(part.name,()=>{},{'aria-pressed':'true'})]:[]);
 }
 function choose(){
  const picked=events().filter(e=>roll.selection.has(e.id));if(!picked.length)return;
  part={kind:'notes',name:'Selected notes',from:Math.min(...picked.map(e=>e.start)),to:Math.max(...picked.map(e=>e.start+e.duration)),ids:new Set(picked.map(e=>e.id))};off=new Set();roll.select([]);shade.redraw();ready();choices();
 }
 function onlyBar(n){const b=bars.find(x=>x.bar===n);if(!b)return;part={kind:'bars',name:'Bar '+n,from:Math.max(0,b.start),to:b.end};shade.redraw();ready();choices();}

 /** What the run has come to, in words. */
 function result(s){
  const parts=s.mode==='steps'?[count(s.counts.clean,'step')+' of '+s.steps+' at the first try']:[count(s.notes-s.counts.miss,'note')+' of '+s.notes];
  if(s.wrong)parts.push(count(s.wrong,'wrong key'));if(s.short)parts.push(count(s.short,'note')+' let go early');
  const ms=Math.round(s.timing.mean*1000);if(s.mode==='time'&&s.timing.count>2)parts.push(Math.abs(ms)<10?'on time':Math.abs(ms)+' ms '+(ms<0?'early':'late')+' on average');
  if(s.voices.length>1)for(const v of s.voices)parts.push((voices().find(x=>x.id===v.voice)?.name??'')+' '+percent(v.accuracy));
  if(s.best!==null)parts.push(s.accuracy>s.best+.004?'your best':'best '+percent(s.best));
  return parts.join(' · ');
 }
 /** What to do about it. */
 function advice(s){
  const out=[];
  if(s.weakest&&part.kind!=='bars'&&bars.length>1)out.push(button('Practise bar '+s.weakest.bar,()=>onlyBar(s.weakest.bar)));
  if(s.mode==='time'){
   const to=s.accuracy>=.9?S.speed+10:s.accuracy<.6?S.speed-15:null;if(to&&to>=SPEEDS[0]&&to<=SPEEDS[1])out.push(button((to>S.speed?'Faster: ':'Slower: ')+to+'%',()=>{change({speed:to});void start();}));
   const {mean,spread,count:n}=s.timing;if(n>=8&&Math.abs(mean)>=.025&&spread<=.07&&Math.abs(S.offset+mean)<=.25)out.push(button('Allow for '+Math.round(Math.abs(mean)*1000)+' ms',()=>{S.offset+=mean;save();ready();said='Your presses are now counted '+Math.round(Math.abs(S.offset)*1000)+' ms '+(S.offset>0?'earlier':'later')+'.';paint();},{title:'When you always play '+(mean>0?'late':'early')+' by about as much, it may be the sound or the cable. This takes it off.'}));
  }
  return out;
 }
 let drawn=null;
 function paint(){
  if(!on)return;const timed=S.mode==='time',busy=state==='playing'||state==='starting',s=last;
  mode.show(S.mode);lights.show(S.lights);paces.hidden=!timed;speed.textContent=S.speed+'%';for(const {key,b} of options){b.hidden=!timed;b.setAttribute('aria-pressed',String(S[key]));}
  back.hidden=skip.hidden=timed;back.disabled=!game||state!=='steps'||game.step===0;skip.disabled=!game||state!=='steps'||game.step>=game.steps-1;
  const text=!timed?'Hear it':busy?'Stop':s?'Again':'Start';if(act.textContent!==text)act.textContent=text;act.disabled=!game||!timed&&state!=='steps';act.title=timed?'Space, or press the knob':'Hear the notes to play · Space, or press the knob';
  const share=!game?0:timed?busy?game.done/game.total:s?1:0:state==='done'?1:game.step/game.steps;fill.style.transform='scaleX('+share+')';
  const early=state==='playing'&&take&&heard<take.toRun(range().from),left=early?take.before.filter(t=>t>heard).length:0,n=game&&(timed?state==='playing':state==='steps')?barAt(timed?take.toPiece(heard):game.at):undefined;
  const place=!game?'':state==='starting'?'Preparing the sound…':early?'In '+(left||1):timed&&!busy?label()||count(game.total,'note'):(n?'Bar '+n+' · ':'')+(timed?game.done+' of '+count(game.total,'note'):'Step '+Math.min(game.step+1,game.steps)+' of '+game.steps);
  if(where.textContent!==place)where.textContent=place;const now=early?'':capital(said);if(line.textContent!==now)line.textContent=now;line.dataset.bad=String(['Wrong key','Missed','Too early','Too late'].includes(now));
  const over=s&&!busy;grade.hidden=outcome.hidden=more.hidden=!over;tell.dataset.over=String(!!over);
  if(over&&drawn!==s){drawn=s;grade.dataset.grade=s.grade;grade.textContent=s.grade;outcome.replaceChildren(el('strong','',percent(s.accuracy)),' '+result(s));more.replaceChildren(...advice(s));}
 }

 // ---- On and off -------------------------------------------------------------------------------------
 let tool=null;
 function show(yes){
  if(yes===on)return;
  if(yes&&!events().length){status('Open or draw a piece to practise it.');return;}
  on=yes;toggle.setAttribute('aria-pressed',String(on));phoneToggle?.setAttribute('aria-pressed',String(on));bar.hidden=!on;main.toggleAttribute('data-practice',on);
  // Its controls are only there meanwhile, in place of the ones below the piano roll.
  bar.replaceChildren(...on?[track,top,bottom]:[]);
  if(on){
   // On a phone it is chosen in a menu, which makes room for the board.
   const menu=document.getElementById('more-menu-tab');if(isPhone()&&menu?.getAttribute('aria-selected')==='true')menu.click();bar.removeAttribute('data-open');fold.setAttribute('aria-expanded','false');quiet();aside(true);roll.cancel();tool=roll.tool;if(tool!=='hand')roll.setTool('select');if(!hexBoard.on)hexBoard.toggle();gather();off=new Set();part={kind:'all'};
   // Notes that are selected already are the part to practise.
   if(roll.selection.size>1)choose();else{roll.select([]);ready();choices();}
   if(!hexBoard.connected)status('Connect your HexBoard, or play the keys of the picture.');
  }else{
   clearTimeout(timer);cancelAnimationFrame(frame);transport.stop();const at=game&&S.mode==='steps'?game.at:0;state='idle';game=null;last=null;hexBoard.cue(null);shown='';
   for(const n of nodes.values())n.classList.remove('pr-rest','pr-right','pr-near','pr-missed');nodes=new Map();shade.redraw();if(tool&&tool!=='hand')roll.setTool(tool);aside(false);seek(at);
  }
  roll.render();
 }
 toggle.onclick=()=>show(!on);if(phoneToggle)phoneToggle.onclick=()=>show(!on);
 // Whoever changes the piece, or opens another, practises that from the start.
 host.subscribe(({kind})=>queueMicrotask(()=>{if(!on)return;if(kind==='load'||!events().length){show(false);return;}if(part.ids&&![...part.ids].every(id=>events().some(e=>e.id===id)))part={kind:'all'};shown='';ready();choices();}));
 addEventListener('pagehide',()=>transport.stop());
 return Object.freeze({get on(){return on;},press,played,
  /** The knob: step by step the steps, and in time the speed. */
  turn(by){if(!on)return false;if(S.mode==='steps')go(by);else if(state!=='playing'&&state!=='starting')pace(by*5);return true;},
  /** The board has another layout or tuning. */
  board(){if(on&&state!=='playing'&&state!=='starting'){shown='';ready({keep:true});}},close:()=>show(false)});
}
