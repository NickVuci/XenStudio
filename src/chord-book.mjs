/* eslint-env browser */
// Every chord of a temperament, beside the notes. The list is sorted like Nick's Miracle chord catalog, and each chord has its
// shapes on the HexBoard with a grade for the left hand, the right one and both, as in the Temperament Explorer. A chord that is
// chosen lights up on the board, and keys that are pressed there choose their chord. It can be put in the piece at the playhead,
// or drawn. What the chords are, where they fit, their shapes and the grades are XenCore's. Looks are in chord-book.css.
import {pitchToHz} from 'xencore';
import {HEX_KEYS,chordCatalogue,octaveNotes,chordHarmonics,chordRoots,chordPlaces,chordAt,chordsWith,placeRatio,groupChords,hexChordShapes,createHandRater,rateBothHands} from 'xencore/project';
import {UNIT,turned,hexagon} from './hex-picture.mjs';
import {isPhone} from './phone.mjs';

const STORE='nv:studio:chord-book',HOLD=1100,SLICE=9,FEW=60,CARDS=12;
const NOTES=['','note','pair','triad','tetrad','pentad','hexad','heptad','octad','nonad'],WORDS={A:'easy',B:'fair',C:'a stretch',D:'awkward'},HANDS={L:'Left',R:'Right',B:'Both'};
const el=(tag,cls,text,attributes={})=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;for(const k in attributes)n.setAttribute(k,attributes[k]);return n;};
const svg=(tag,attributes={},text)=>{const n=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const k in attributes)n.setAttribute(k,attributes[k]);if(text!=null)n.textContent=text;return n;};
const cap=s=>s[0].toUpperCase()+s.slice(1),count=(n,what)=>n.toLocaleString('en')+' '+what+(n===1?'':'s'),mod=(a,n)=>((a%n)+n)%n;
const KEY=new Map(HEX_KEYS.map(k=>[k.index,k])),AT=new Map(HEX_KEYS.map(k=>[k.right+' '+k.up,k])),SIDES=[[1,0],[0,1],[-1,1],[-1,0],[0,-1],[1,-1]];

/**
 * `hexBoard` is the board of hex-board.mjs. `voice(hz)` starts a note of the active track, or is null while sound is off, and
 * `wake()` turns it on from a tap. `add(pitches,label)` puts notes at the playhead, and `join(ids,pitches,label)` makes the one
 * that was just drawn a chord, in the same step to undo. `drawing()` says that something else takes the notes that are drawn,
 * and `choosing()` says whether a tuning is still being chosen. `chosen()` is to be called when that is over.
 */
export function installChordBook({roll,host,hexBoard,voice,wake,add,join,drawing,choosing,status}){
 const toggle=document.getElementById('book-toggle'),panel=document.getElementById('chord-book'),area=panel.parentElement;
 const S={open:false,set:'just',by:{just:'kind',tempered:'interval',all:'interval'},size:0,all:false,ease:'',hand:'',numbers:'fingers',chord:'0-7-13',more:false};
 try{const old=JSON.parse(localStorage.getItem(STORE)??'{}');for(const k in S)if(typeof old[k]===typeof S[k])S[k]=old[k];}catch{}
 const save=()=>{try{localStorage.setItem(STORE,JSON.stringify(S));}catch{}};
 // `book` is the catalogue for the tuning on the board. `at` is what the panel shows of a chord: its root, a shape and a place.
 let book=null,base=null,shown=false,need=[],at={root:0,shape:null,place:0},picked=[],source='',fresh=true,armed=false,idle=false,unasked=false,opened=new Set();   // `idle` is while the picked keys are no chord, and until one is chosen in a piece that has just been opened, which `unasked` says
 const chord=()=>book.byId.get(S.chord)??book.chords[0];

 // ---- Shapes and hands --------------------------------------------------------------------
 // Everything that is worked out for one board is kept until the tuning, the layout or the way it lies is another.
 let raters={},rated=new Map(),shapes=new Map(),grades=new Map();
 // The notes of an octave by their steps. Where several periods make the octave, as in Pajara, they are the steps of them all.
 const stepOf=place=>base.octave.notes.indexOf(place),placeOf=index=>base.octave.notes[mod(base.keys.get(index).step,base.octave.notes.length)];
 /** A note as the lines beside the notes say it, where each period begins at 0 again, with its ratio, or else with its cents where the step alone could be several. */
 const noteName=place=>{const step=stepOf(place),name=placeRatio(book,place)??(book.periods>1?Math.round(base.octave.cents[step])+'¢':null);return step%base.tuning.size+(name?' · '+name:'');};
 function readBoard(){
  const b=hexBoard.board,next=b?chordCatalogue(b.ref,b.scale):null;
  if(!next){book=null;base=null;return;}
  if(book===next&&base?.board===b.board&&base.quarters===b.quarters)return;
  const lies=base?.quarters===b.quarters;book=next;base={...b,octave:{...octaveNotes(next,b.tuning),size:b.tuning.period*next.periods},keys:new Map(b.board.keys.map(k=>[k.index,k]))};shapes=new Map();grades=new Map();
  if(!lies){
   rated=new Map();
   for(const hand of ['L','R']){
    const own=createHandRater({hand,rotation:b.quarters});
    raters[hand]={rotation:own.rotation,rate(keys){const id=hand+keys.map(k=>(k.right-keys[0].right)+','+(k.up-keys[0].up)).join(' ');if(!rated.has(id))rated.set(id,own.rate(keys));return rated.get(id);}};
   }
  }
 }
 /** How hard some keys are, as `{L,R,B}`, with null for a hand that can't have them all. */
 function gradeOf(indexes){
  const keys=indexes.map(i=>KEY.get(i));return {L:keys.length>5?null:raters.L.rate(keys),R:keys.length>5?null:raters.R.rate(keys),B:rateBothHands(raters.L,raters.R,keys)};
 }
 /** The shapes of a chord over a root, each with its grades. */
 function shapesOf(c,root){
  const id=c.id+' '+root;if(!shapes.has(id))shapes.set(id,hexChordShapes(base.board,chordPlaces(c,root).map(stepOf),{periods:book.periods}).map(s=>({...s,grades:gradeOf(s.keys)})));return shapes.get(id);
 }
 const strain=(s,hand)=>s.grades[hand]?.strain??Infinity,easiest=(list,hand)=>[...list].sort((a,b)=>strain(a,hand)-strain(b,hand));
 const good=g=>g==='A'||g==='B';
 /** The hand that a chord is shown for: the chosen one, or else the first that can play it well, or else both. */
 function handFor(c){if(c.size>5)return 'B';if(S.hand)return S.hand;const g=bestOf(c);return good(g.R)?'R':good(g.L)?'L':'B';}
 /** The root nearest to the tuning's own, among those that have the picked notes. */
 function usualRoot(c){
  const places=[...new Set(picked.map(placeOf))],all=chordRoots(book,c),roots=places.length?all.filter(r=>{const own=chordPlaces(c,r);return places.every(p=>own.includes(p));}):all;
  return (roots.length?roots:all).reduce((a,b)=>a===null||Math.abs(b)<Math.abs(a)?b:a,null);
 }
 /** The best that each hand can do with a chord, and its easiest shape. */
 function bestOf(c){
  if(grades.has(c.id))return grades.get(c.id);
  const all=chordRoots(book,c),root=all.reduce((a,b)=>a===null||Math.abs(b)<Math.abs(a)?b:a,null),list=root===null?[]:shapesOf(c,root),of=h=>easiest(list,h)[0]?.grades[h]?.grade??null;
  const out={L:of('L'),R:of('R'),B:of('B'),shape:list};grades.set(c.id,out);return out;
 }

 // ---- Pictures ------------------------------------------------------------------------------
 /** The keys of a shape and those around them, as the board lies. */
 function picture(indexes,{names=[],hands=null,root=0,size=23}={}){
  const angle=base.quarters*Math.PI/2,own=indexes.map(i=>KEY.get(i)),used=new Set(indexes),near=new Map();
  for(const k of own)for(const [r,u] of SIDES){const n=AT.get((k.right+r)+' '+(k.up+u));if(n&&!used.has(n.index))near.set(n.index,n);}
  const spots=[...near.values(),...own].map(k=>turned(k,angle)),x=spots.map(p=>p.x),y=spots.map(p=>p.y),[x0,x1,y0,y1]=[Math.min(...x)-.62,Math.max(...x)+.62,Math.min(...y)-.62,Math.max(...y)+.62];
  const s=svg('svg',{viewBox:[x0*UNIT,y0*UNIT,(x1-x0)*UNIT,(y1-y0)*UNIT].map(n=>n.toFixed(1)).join(' '),width:((x1-x0)*size).toFixed(0),height:((y1-y0)*size).toFixed(0),'aria-hidden':'true'});
  for(const k of near.values())s.append(svg('polygon',{class:'near',points:hexagon(turned(k,angle),angle,.54)}));
  own.forEach((k,i)=>{const p=turned(k,angle);s.append(svg('polygon',{class:'key'+(hands?.[i]==='L'?' left':'')+(i===root?' root':''),points:hexagon(p,angle,.54)}));if(!names[i])return;
   const x=(p.x*UNIT).toFixed(1),y=(p.y*UNIT).toFixed(1),[n,d]=names[i].split('/');
   if(!d)s.append(svg('text',{x,y,dy:'.36em'},n));else{const t=svg('text',{x,y,class:'ratio'});t.append(svg('tspan',{x,dy:'-.12em'},n),svg('tspan',{x,dy:'.98em'},d));s.append(t);}});
  return s;
 }
 /** Which finger, and of which hand, is on each key. */
 function fingersOf(shape,hand){
  const g=shape.grades[hand];if(!g)return null;if(hand!=='B')return {fingers:g.fingers.map(String),hands:null};
  const fingers=[],hands=[];for(const [side,part] of [['L',g.left],['R',g.right]])part.keys.forEach((k,i)=>{fingers[k]=String(part.rating.fingers[i]);hands[k]=side;});return {fingers,hands};
 }
 const badge=(grade,title)=>el('b','grade',grade??'–',{'data-grade':grade??'',title:title+(grade?': '+grade+', '+WORDS[grade]:': more keys than it has fingers')});

 // ---- The chord ------------------------------------------------------------------------------
 const list=()=>{const c=chord();return at.root===null?[]:easiest(shapesOf(c,at.root),handFor(c));},current=()=>{const all=list();return at.own??all.find(s=>s.id===at.shape)??all[0]??null;};
 /** All places of a shape, from low to high. */
 const placesOf=s=>[...s.places].sort((a,b)=>base.keys.get(a[0]).pitch-base.keys.get(b[0]).pitch);
 const keysNow=()=>{const s=current();return s?placesOf(s)[at.place]??s.keys:[];};
 function light(){
  if(!shown||!book)return;const keys=keysNow();hexBoard.ask(keys.length?{keys,root:keys[0]}:picked.length?{keys:picked,root:null}:null);
 }
 /** Show a chord, over a root of its own choice unless one is given. With `keep` the board goes on showing what it does. */
 function choose(c,{root,own=null,quiet=false,keep=false}={}){
  S.chord=c.id;idle=false;save();at={root:root??usualRoot(c),shape:null,place:0,own};middle();paintChord();mark();if(!keep){unasked=false;light();}if(!quiet)void hear();
 }
 /** The place nearest to the middle of the board. */
 function middle(){const s=current();at.place=s?Math.max(0,placesOf(s).findIndex(p=>p.join()===s.keys.join())):0;}
 // What is written on a button is its name, unless that is only a sign.
 const button=(text,label,go,attributes={})=>{const b=el('button','',text,{type:'button',...(label?{title:label}:{}),...(label&&(text.length<2||label.startsWith(text))?{'aria-label':label}:{}),...attributes});b.onclick=go;return b;};
 function segments(label,options,value,go,cls=''){
  const g=el('div','seg '+cls,null,{role:'group','aria-label':label});for(const [v,text,title] of options)g.append(button(text,title,()=>go(v),{'aria-pressed':String(v===value)}));return g;
 }
 function stepper(label,text,less,more,[canLess,canMore]){
  const g=el('div','book-step',null,{role:'group','aria-label':label});g.append(el('span','',label),button('−',label+': the one before',less,canLess?{}:{disabled:''}),el('output','',text),button('+',label+': the next one',more,canMore?{}:{disabled:''}));return g;
 }
 function reading(c){
  const odds=chordHarmonics(c);if(odds)return c.kind==='utonal'?'Subharmonics '+odds.under.join(' '):c.kind==='otonal'?'Harmonics '+odds.over.join(' '):'Harmonics '+odds.over.join(' ')+', or subharmonics '+odds.under.join(' ');
  const all=[...c.commas];return 'Needs '+(all.length>1?all.slice(0,-1).join(', ')+' and ':'')+all.at(-1)+' tempered out';
 }
 const stage=el('div','book-chord'),stageBody=el('div','book-body');
 let cards=CARDS;
 function paintChord(){
  if(!shown||!book)return;stage.hidden=idle;if(idle)return;const c=chord(),hand=handFor(c),roots=chordRoots(book,c),all=list(),now=current(),scroll=stageBody.querySelector('.book-shapes')?.scrollLeft??0;
  const head=el('div','book-word');
  const word=el('b',c.name.length>24?'long':c.name.length>15?'some':'');c.name.split(':').forEach((t,i)=>{if(i)word.append(':');word.append(c.inCore[i]?el('u','',t):t);});
  head.append(word,el('span','',cap(c.kind)+' '+NOTES[c.size]+(c.title&&!c.titleFrom?' · '+c.title.toLowerCase():'')),el('small','',reading(c)));
  stageBody.replaceChildren(head);
  if(!roots.length){stageBody.append(el('p','book-none','It needs '+(c.span+1)+' notes of '+(book.periods>1?'each':'the')+' chain, and '+book.scale+' has '+book.size+(book.periods>1?' in each of its '+book.periods:'')+'.'));return;}
  const i=roots.indexOf(at.root),go=n=>{at={root:roots[i+n],shape:at.shape,place:0,own:null};if(!list().some(s=>s.id===at.shape))at.shape=null;middle();paintChord();light();void hear();};
  const line=el('div','book-line'),places=now?placesOf(now):[];
  line.append(stepper('Root',noteName(at.root),()=>go(-1),()=>go(1),[i>0,i<roots.length-1]),
   stepper('Place',places.length?(at.place+1)+' of '+places.length:'–',()=>{at.place--;paintChord();light();void hear();},()=>{at.place++;paintChord();light();void hear();},[!at.own&&at.place>0,!at.own&&at.place<places.length-1]));
  stageBody.append(line);
  if(!all.length&&!now){stageBody.append(el('p','book-none','The board, as it lies now, has no key for one of these notes. Move it, or try another layout or root.'));return;}
  const row=el('div','book-shapes',null,{role:'group','aria-label':'Shapes on the board'});
  for(const s of [...at.own?[at.own]:[],...all.slice(0,cards)]){
   const g=s.grades,f=fingersOf(s,hand),names=S.numbers==='fingers'?f?.fingers??[]:c.ratios,on=s===now,b=button('',null,()=>{at={...at,shape:s.id,own:s===at.own?s:null,place:0};middle();paintChord();light();void hear();},{class:'book-card','aria-pressed':String(on)});
   b.setAttribute('aria-label',(s===at.own?'Your keys':s.low?c.ratios[s.low]+' lowest':'Root lowest')+', '+HANDS[hand].toLowerCase()+(g[hand]?' '+g[hand].grade:' not possible'));
   const marks=el('span','book-grades');if(c.size<6)marks.append('L',badge(g.L?.grade,'Left hand'),'R',badge(g.R?.grade,'Right hand'));marks.append('L+R',badge(g.B?.grade,'Both hands'));
   b.append(picture((s===now?keysNow():s.keys),{names,hands:f?.hands}),el('small','',s===at.own?'Your keys':s.low?c.ratios[s.low]+' lowest':'Root lowest'),marks);row.append(b);
  }
  if(all.length>cards)row.append(button('+'+(all.length-cards),'More shapes',()=>{cards+=CARDS*2;paintChord();},{class:'book-more'}));
  stageBody.append(row);
  // Which finger is on which note, in words, and how high on the board.
  const f=now&&fingersOf(now,hand),said=el('p','book-said');
  if(f){
   const g=now.grades[hand],turn=r=>{const t=Math.round(r.turn);return t?', wrist '+Math.abs(t)+'° '+(t>0?'in':'out'):'';},line=(side,keys,r)=>HANDS[side]+' '+keys.map((k,i)=>r.fingers[i]+' on '+c.ratios[k]).join(', ')+turn(r);
   said.append(badge(g.grade,HANDS[hand]),' '+(hand==='B'?line('L',g.left.keys,g.left.rating)+'. '+line('R',g.right.keys,g.right.rating):line(hand,c.ratios.map((_,i)=>i),g))+'.');
  }else said.textContent='One hand can’t reach these keys. Try both.';
  const foot=el('div','book-line');
  foot.append(c.size>5?el('span','book-two','Two hands'):segments('Hand',[['L','Left'],['R','Right'],['B','Both']],hand,v=>{S.hand=v;save();at.shape=null;at.own=null;middle();paintChord();light();for(const r of groups.querySelectorAll('.book-row'))if(grades.has(r.dataset.id))fill(r);if(S.ease)paintList();}),
   segments('Numbers on the keys',[['fingers','Fingers'],['ratios','Ratios']],S.numbers,v=>{S.numbers=v;save();paintChord();}));
  const act=el('div','book-act');
  act.append(button('Hear','Play the chord',()=>void hear()),button('Add at playhead','Put the chord in the piece at the playhead',()=>{try{add(keysNow().map(k=>base.keys.get(k).pitch),'Add '+c.name);}catch(e){status(e.message,true);}},{class:'instrument-primary'}),
   button('Draw it','Each note that is drawn becomes this chord',()=>{armed=!armed;ghost([]);paintChord();if(armed&&isPhone())status('Tap beside the notes to add '+c.name+'.');},{'aria-pressed':String(armed)}));
  stageBody.append(foot,said,act);const shapesNow=stageBody.querySelector('.book-shapes');shapesNow.scrollLeft=scroll;
 }

 // ---- Hearing it, and putting it in the piece --------------------------------------------------
 let sounding=[],quiet=0;
 const hush=()=>{clearTimeout(quiet);for(const v of sounding)v?.finish?.();sounding=[];};
 async function hear(){
  const keys=keysNow();if(!keys.length)return;try{await wake();}catch(e){status('Audio: '+e.message,true);return;}
  if(!shown)return;hush();sounding=keys.map(k=>voice(pitchToHz(base.keys.get(k).pitch)));quiet=setTimeout(hush,HOLD);
 }
 /** The chord with a root at the pitch, or at the nearest one where it fits. The notes are as far apart as those of the shape. */
 function over(pitch){
  const c=chord(),keys=keysNow().map(k=>base.keys.get(k).pitch);if(!keys.length)return null;const {octave,root}=base;let best=null;
  for(const place of chordRoots(book,c)){const cents=root+octave.cents[stepOf(place)],p=cents+octave.size*Math.round((pitch-cents)/octave.size);if(best===null||Math.abs(p-pitch)<Math.abs(best-pitch))best=p;}
  return best===null?null:keys.map(p=>p-keys[0]+best);
 }
 let known=new Set(),ghosts=[],joining=false;
 const drawn=roll.addOverlay((layer,{path,visible,node})=>{layer.append(...ghosts.filter(visible).map(e=>node('path',{d:path(e),class:'chord-ghost'})));});
 function ghost(notes){if(ghosts.length||notes.length){ghosts=notes;drawn.redraw();}}
 const takes=()=>armed&&shown&&book&&!drawing();
 roll.on('editstart',()=>{if(!joining)known=new Set(host.snapshot().realized.events.map(e=>e.id));});
 roll.on('edit',({kind,changed})=>{
  if(!takes()||!changed||joining||kind!=='draw')return;ghost([]);
  const made=host.snapshot().realized.events.find(e=>!known.has(e.id));if(!made||made.pitchCurve.some(k=>Math.abs(k.pitch-made.pitchCurve[0].pitch)>.01))return;
  const pitches=over(made.pitchCurve[0].pitch);if(!pitches)return;
  joining=true;try{join([made.id],pitches,'Add '+chord().name);void hear();}catch(e){status(e.message,true);}finally{joining=false;}
 });
 roll.on('pointer',({note})=>{
  if(!takes()||!note||host.snapshot().realized.events.some(e=>e.id===note.id)){ghost([]);return;}
  const from=note.pitchCurve[0].pitch;ghost((over(from)??[]).map((p,i)=>({...note,id:'ghost-'+i,pitchCurve:note.pitchCurve.map(k=>({...k,pitch:k.pitch+p-from}))})));
 });
 for(const end of ['pointerup','pointercancel'])addEventListener(end,()=>setTimeout(()=>ghost([])));

 // ---- From the board, and from the notes ---------------------------------------------------------
 /**
  * Keys were pressed on the board. On the picture they add up, one click at a time, and stay lit. On a real one they are held
  * together, and it goes on showing what is to be played.
  */
 function pressed(keys,{key,real}){
  if(!shown||!book||real===null||!base.keys.has(key))return;
  if(real)picked=keys.filter(k=>base.keys.has(k));
  else{if(fresh||source!=='picture')picked=[];picked=picked.includes(key)?picked.filter(k=>k!==key):[...picked,key];}
  source=real?'board':'picture';fresh=false;found();
 }
 function found(){
  const hit=picked.length>2?chordAt(book,picked.map(placeOf)):null;
  if(hit){
   // The keys in the order of the chord's name, when each note is there once.
   const order=chordPlaces(hit.chord,hit.root).map(p=>picked.filter(k=>placeOf(k)===p)),once=order.every(l=>l.length===1),keys=order.map(l=>l[0]);
   const own=once?{id:'own',keys,places:[keys],low:keys.reduce((m,k,i)=>base.keys.get(k).pitch<base.keys.get(keys[m]).pitch?i:m,0),grades:gradeOf(keys)}:null;
   if(S.set!=='all'&&hit.chord.just!==(S.set==='just'))S.set='all';
   choose(hit.chord,{root:hit.root,own,quiet:true,keep:source==='board'});
  }else{idle=picked.length>0;paintChord();if(source!=='board'){if(picked.length)hexBoard.ask({keys:picked,root:null});else light();}}
  reveal=!!hit;paintList();
 }
 function clearPicks(){picked=[];fresh=true;idle=unasked;reveal=true;paintChord();paintList();if(source!=='board'){if(unasked)hexBoard.ask(null);else light();}}
 // Notes that are chosen on the roll, and sound together, show which chord they are.
 let asked='';
 roll.on('notes',()=>{
  if(!shown||!book)return;const ids=[...roll.selection],id=ids.join();if(id===asked)return;asked=id;if(ids.length<3)return;
  const notes=host.snapshot().realized.events.filter(e=>roll.selection.has(e.id)),{octave,root}=base,from=Math.max(...notes.map(e=>e.start)),to=Math.min(...notes.map(e=>e.start+e.duration));if(from>=to)return;
  const places=notes.map(e=>{const over=mod(e.pitchCurve[0].pitch-root+.01,octave.size),d=octave.cents.findIndex(c=>Math.abs(c+.01-over)<.05);return d<0?null:octave.notes[d];});if(places.includes(null))return;
  const hit=chordAt(book,places);if(hit&&(hit.chord.id!==S.chord||hit.root!==at.root)){if(S.set!=='all'&&hit.chord.just!==(S.set==='just'))S.set='all';choose(hit.chord,{root:hit.root,quiet:true});reveal=true;paintList();}
 });

 // ---- The list -----------------------------------------------------------------------------------
 const filters=el('div','book-filters'),strip=el('div','book-strip',null,{role:'group','aria-label':'Intervals that the chord must have'}),tell=el('p','book-count',null,{role:'status'}),groups=el('div','book-groups'),scroller=el('div','book-list');
 const more=el('details','book-more-filters'),rest=el('div','book-filters');more.append(el('summary','','More filters'),rest,strip);more.open=S.more;more.addEventListener('toggle',()=>{S.more=more.open;save();});
 const columns=el('div','book-row book-columns');columns.append(...[['Chord','The chord, and what kind it is'],['Shape','Its easiest shape on the board'],['L','Grade for the left hand'],['R','Grade for the right hand'],['L+R','Grade for both hands'],['Roots','How many roots it has in the scale']].map(([text,title])=>el('span','',text,{title})));
 scroller.append(filters,more,tell,columns,groups);let reveal=false;
 const inSet=(c,set=S.set)=>set==='all'||c.just===(set==='just'),fits=c=>c.span<book.size;
 let waiting=new Set(),timer=0,watch=null;
 /** Grade chords a few at a time, those that are on the screen first. */
 function work(){
  timer=0;if(!shown||!book)return;const until=performance.now()+SLICE;
  while(performance.now()<until){
   const row=waiting.values().next().value;if(row){waiting.delete(row);if(row.isConnected)fill(row);continue;}
   const left=S.ease?candidates().find(c=>!grades.has(c.id)):null;if(!left){if(S.ease&&late)paintList();return;}bestOf(left);late=true;
  }
  if(S.ease&&late&&performance.now()-painted>700)paintList();else timer=setTimeout(work);
 }
 let late=false,painted=0,pool=null;
 const start=()=>{timer||=setTimeout(work);};
 const candidates=()=>pool??=base&&pickedChords().filter(c=>inSet(c)&&(!S.size||c.size===S.size)&&fits(c)&&need.every(i=>c.has[i]));
 /** The chords that have the picked notes, or all. */
 const pickedChords=()=>picked.length?chordsWith(book,picked.map(placeOf)).map(x=>x.chord):book.chords;
 function fill(row){
  const c=book.byId.get(row.dataset.id),g=bestOf(c),hand=handFor(c),s=easiest(g.shape,hand)[0],[mini,l,r,both]=row.querySelectorAll('.cell');
  if(s)mini.replaceChildren(picture(s.keys,{size:9}));l.replaceChildren(c.size>5?'':badge(g.L,'Left hand'));r.replaceChildren(c.size>5?'':badge(g.R,'Right hand'));both.replaceChildren(badge(g.B,'Both hands'));
 }
 function rowOf(c){
  const b=el('button','book-row',null,{type:'button','data-id':c.id,'aria-pressed':String(c.id===S.chord)}),name=el('span','book-name'),n=Math.max(0,book.size-c.span)*book.periods;
  name.append(el('b','',c.name),el('small','',cap(c.kind)+(c.title&&!c.titleFrom?' · '+c.title.toLowerCase():'')));
  b.append(name,el('span','cell mini'),el('span','cell'),el('span','cell'),el('span','cell'),el('i','',n||'–',{title:n?count(n,'root')+' in '+book.scale:'Not in '+book.scale}));b.dataset.out=String(!n);
  if(n){if(grades.has(c.id))fill(b);else watch.observe(b);}return b;
 }
 /** The chord's shapes are right under its row, or above the list when that isn't there. */
 function mark(){
  let own=null;for(const b of groups.querySelectorAll('.book-row')){const on=!idle&&b.dataset.id===S.chord;b.setAttribute('aria-pressed',String(on));if(on)own=b;}
  if(own){if(own.nextSibling!==stage)own.after(stage);}else if(stage.nextSibling!==columns)columns.before(stage);stage.dataset.inline=String(!!own);
 }
 /** Scroll the list so that the whole of the chord can be seen, from its row on. */
 function look(){
  const inline=stage.dataset.inline==='true',top=inline?stage.previousSibling:stage,box=scroller.getBoundingClientRect(),a=top.getBoundingClientRect().top-box.top-(inline?columns.offsetHeight:0),b=stage.getBoundingClientRect().bottom-box.bottom;
  if(stage.hidden)return;if(a<0||b>0)scroller.scrollTop+=a<0||b>a?a-2:b+4;
 }
 const named=g=>g.core?{label:g.core.name,note:cap(g.core.kind)+(g.core.title?' · '+g.core.title.toLowerCase():'')}:g.kind?{label:cap(g.kind),note:''}:g.size?{label:cap(NOTES[g.size])+'s',note:g.size+' notes'}:{label:g.scale,note:'the first scale that has them'};
 function paintList(){
  if(!shown||!book)return;pool=null;late=false;painted=performance.now();
  const set=(change)=>{Object.assign(S,change);save();paintList();},base0=pickedChords().filter(c=>S.all||fits(c)),within=base0.filter(c=>inSet(c)&&(!S.size||c.size===S.size)&&need.every(i=>c.has[i]));
  const easy=c=>{const g=grades.get(c.id);if(!g)return false;const own=c.size>5?g.B:S.hand?g[S.hand]:null,all=own?[own]:c.size>5||S.hand?[]:[g.L,g.R];return all.some(x=>S.ease==='A'?x==='A':good(x));},left=S.ease?within.filter(c=>fits(c)&&!grades.has(c.id)).length:0,found=S.ease?within.filter(easy):within;
  const by=S.by[S.set],sizes=[3,4,5,6,7,8,9].filter(n=>base0.some(c=>inSet(c)&&c.size===n));
  const labelled=(text,node)=>{const l=el('div','book-set');l.append(el('span','',text),node);return l;};
  filters.replaceChildren(segments('Which chords',[['just','Just'],['tempered','Tempered'],['all','All']].map(([v,t])=>[v,t+' '+base0.filter(c=>inSet(c,v)).length]),S.set,v=>{S.size=0;opened.clear();set({set:v});},'wide'),
   labelled('Sort by',segments('Sort by',[['interval','Interval'],['kind','Kind'],['notes','Notes'],['scale','Scale']],by,v=>{S.by[S.set]=v;opened.clear();reveal=true;set({});})));
  rest.replaceChildren(
   labelled('Notes',segments('Notes',[[0,'Any'],...sizes.map(n=>[n,String(n)])],S.size,v=>set({size:v}))),
   labelled('Show',segments('Show',[[false,'In '+book.scale],[true,'All of '+book.name]],S.all,v=>set({all:v}))),
   labelled('Grade',segments('Grade for the hand',[['','Any'],['A','A'],['B','A or B']],S.ease,v=>{set({ease:v});start();})));
  strip.replaceChildren(el('span','','Must have'),...book.intervals.map(v=>{const n=found.filter(c=>c.has[v.index]).length,on=need.includes(v.index);return button(v.ratio,v.ratio+(v.also?' or '+v.also:'')+', in '+count(n,'chord'),()=>{need=on?need.filter(x=>x!==v.index):[...need,v.index];paintList();},{'aria-pressed':String(on),'data-prime':v.prime,...(!n&&!on?{disabled:''}:{})});}));
  const words=[count(found.length,'chord')];if(picked.length)words.push('with '+[...new Set(picked.map(placeOf))].map(p=>placeRatio(book,p)??(book.periods>1?noteName(p):'step '+stepOf(p))).join(' ')+' from the board');if(S.ease)words.push('for '+(!S.hand?'one hand':S.hand==='B'?'both hands':'the '+HANDS[S.hand].toLowerCase()+' hand')+(S.hand!=='B'&&found.some(c=>c.size>5)?', two from six notes up':'')+(left?', '+left+' still to grade':''));
  tell.replaceChildren(el('span','',words.join(' ')));if(picked.length)tell.append(button('Clear keys','Let go of the keys from the board',clearPicks));else if(!need.length&&!S.size&&!S.ease)tell.append(el('small','','Press keys on the board to find theirs'));else tell.append(button('Clear','Show all of them again',()=>{need=[];set({size:0,ease:''});}));
  watch?.disconnect();waiting.clear();watch=new IntersectionObserver(all=>{for(const e of all)if(e.isIntersecting){watch.unobserve(e.target);waiting.add(e.target);}if(waiting.size)start();},{root:scroller,rootMargin:'120px'});
  const made=groupChords(book,found,by),few=found.length<=FEW,seen=reveal;let family='';if(reveal){const g=made.find(g=>g.chords.some(c=>c.id===S.chord));if(g)opened.add(g.id);}reveal=false;stage.remove();
  groups.replaceChildren(...made.flatMap((g,i)=>{
   const {label,note}=named(g),d=el('details','',null,{'data-group':g.id}),s=el('summary'),out=[];
   if(g.family&&g.family!==family){family=g.family;out.push(el('h3','',family+' family'));}
   s.append(el('b',g.core?'ratio':'',label),el('span','',note),el('i','',g.chords.length));d.append(s);
   const rows=()=>{if(d.children.length<2)d.append(...g.chords.map(rowOf));};
   d.addEventListener('toggle',()=>{if(d.open){opened.add(g.id);rows();}else opened.delete(g.id);if(!idle)mark();});if(few||opened.has(g.id)||!i&&!opened.size){d.open=true;rows();}
   return [...out,d];
  }));
  if(!found.length)groups.append(el('p','book-none',left?'Grading the chords…':picked.length?'No chord of the catalog has all of these notes in '+book.scale+'.':'No chord has all of these. Take one away.'));
  mark();if(seen)look();if(S.ease&&left)start();
 }
 groups.addEventListener('click',e=>{const b=e.target.closest('.book-row');if(b){fresh=true;choose(book.byId.get(b.dataset.id));look();}});

 // ---- The panel -----------------------------------------------------------------------------------
 const title=el('strong'),head=el('div','book-head');head.append(title,button('×','Close the chords',()=>show(false)));stage.append(stageBody);panel.append(head,scroller);
 function paint(){title.textContent='Chords of '+book.name+' · '+book.scale;paintChord();paintList();}
 function show(on,{remember=true,quiet=false}={}){
  if(remember&&S.open!==on){S.open=on;save();}
  if(on===shown||on&&!book)return;shown=on;panel.hidden=!on;toggle.setAttribute('aria-pressed',String(on));area.toggleAttribute('data-book',on);
  if(on){hexBoard.want(true);readBoard();at={root:usualRoot(chord()),shape:null,place:0,own:null};idle=unasked=quiet;middle();reveal=true;paint();if(quiet)hexBoard.ask(null);else light();}
  else{hush();armed=false;ghost([]);picked=[];fresh=true;idle=false;watch?.disconnect();clearTimeout(timer);timer=0;hexBoard.want(false);}
 }
 toggle.onclick=()=>show(!shown);
 let first=true,toOpen=false;
 /** Its chords and the board open once the tuning has been chosen, so they don't come and go with every one that is tried. */
 function chosen(){if(!toOpen||choosing())return;toOpen=false;if(!book||shown||isPhone())return;if(!hexBoard.on)hexBoard.toggle();show(true);}
 /** Follow the tuning. When Miracle has just been chosen, its chords and the board are there without being asked for. */
 function follow(kind){
  // The notes of a piece that is opened are what its board is for, so no chord lies over them until one is chosen.
  const quiet=kind==='load'&&host.snapshot().realized.events.length>0,had=book,was=base?.board;readBoard();
  // The intervals and groups of another temperament's list are others.
  if(book&&had?.id!==book.id){need=[];S.size=0;opened.clear();}toggle.hidden=!book;
  if(!book){toOpen=false;if(shown)show(false,{remember:false});first=false;return;}
  // The next choice in the panel takes back the last one first, so what arrives there need not be an edit.
  if(!had){if(book.id==='miracle'&&(kind==='edit'||choosing())&&!first&&!isPhone()){toOpen=true;chosen();}else if(S.open&&!isPhone())show(true,{remember:false,quiet});}
  else if(shown&&was!==base.board){
   // Another layout or scale: the same chord over the same root if it is there, and nothing of the keys before. When no
   // chord was asked for, there is still none.
   picked=[];fresh=true;idle=unasked=quiet||unasked;reveal=true;const c=chord(),roots=chordRoots(book,c);at={root:roots.includes(at.root)?at.root:usualRoot(c),shape:null,place:0,own:null};middle();paint();if(unasked)hexBoard.ask(null);else light();
  }
  first=false;
 }
 host.subscribe(({kind})=>queueMicrotask(()=>follow(kind)));
 const listeners={board:()=>follow('board'),keys:pressed};
 let resting=false;
 /** Step aside while the board is needed for something else, and come back. */
 function aside(yes){if(yes){resting=shown;if(shown)show(false,{remember:false});}else if(resting){resting=false;show(true,{remember:false,quiet:true});}}
 return Object.freeze({...listeners,aside,chosen,start:()=>follow('load'),get on(){return shown;},toggle:()=>show(!shown)});
}
