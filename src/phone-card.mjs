/* eslint-env browser */
// The card beside what was tapped: a track or the project, at any width, or the tempo on a phone. It has what is changed most.
// Nothing to type and nothing to apply. It makes the same edits as the panels, which its last line opens for the rest.
import {planTempo,isConstantMap,formatExact} from 'xencore/project';

import {shortName} from './systems.mjs';

const $=id=>document.getElementById(id);
const el=(tag,name,text,attrs={})=>{const n=document.createElement(tag);if(name)n.className=name;if(text!=null)n.textContent=text;for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);return n;};
const HOLD=420,REPEAT=110;

export function createPhoneCard({host,rhythm,status,tracks,editSong,guides,songs,onChange}){
 const doc=()=>host.snapshot().value;
 let box=null,open=null,live=[],showSheet=()=>{},sounds=null,busy=false;

 // ---- Controls -----------------------------------------------------------
 function act(edit){
  busy=true;
  try{edit();}catch(e){status(e.message,true);}finally{busy=false;}
  onChange();
 }
 function row(label,control,{under=false,note}={}){
  const r=el('div','card-row'+(under?' under':'')),name=el('span','',label);
  if(note){const small=el('small');name.append(small);live.push(()=>{small.textContent=note();});}
  r.append(name,control);return r;
 }
 /** − value +. Holding a button runs on, and what it stops at is one edit to undo. */
 function stepper(label,{read,write,show=String,min=-Infinity,max=Infinity,far=0}){
  const group=el('div','card-step',null,{role:'group','aria-label':label}),out=el('output');
  let draft=null;
  const paint=()=>{out.textContent=show(draft??read());};
  const set=n=>{const to=Math.max(min,Math.min(max,n));if(to!==read())act(()=>write(to));};
  function button(text,by){
   const b=el('button',Math.abs(by)>1?'far':'',text,{type:'button','aria-label':label+(by<0?' down':' up')+(Math.abs(by)>1?' by '+Math.abs(by):'')});
   let timer=0,held=false;
   const stop=()=>{
    clearInterval(timer);clearTimeout(timer);timer=0;
    if(draft!==null){const to=draft;draft=null;set(to);}
   };
   b.onclick=()=>{if(held){held=false;return;}set(read()+by);};
   b.onpointerdown=e=>{
    held=false;if(e.button)return;
    timer=setTimeout(()=>{held=true;draft=read();timer=setInterval(()=>{draft=Math.max(min,Math.min(max,draft+by));paint();},REPEAT);},HOLD);
   };
   for(const end of ['pointerup','pointercancel','pointerleave'])b.addEventListener(end,stop);
   b.oncontextmenu=e=>e.preventDefault();
   return b;
  }
  if(far)group.append(button('−'+far,-far));
  group.append(button('−',-1),out,button('+',1));
  if(far)group.append(button('+'+far,far));
  live.push(paint);return group;
 }
 function flick(label,read,flip){
  const b=el('button','card-switch',label,{type:'button',role:'switch'});
  b.onclick=()=>act(flip);live.push(()=>b.setAttribute('aria-checked',String(read())));return b;
 }
 function select(label,options,read,write){
  const s=el('select','',null,{'aria-label':label});let key;
  s.onchange=()=>act(()=>write(s.value));
  live.push(()=>{
   const list=options(),next=JSON.stringify(list);
   if(next!==key){key=next;s.replaceChildren(...list.map(([value,text])=>new Option(text,value)));}
   s.value=read();
  });
  return s;
 }
 const more=(text,go)=>{const b=el('button','card-more',text,{type:'button'});b.onclick=()=>{close();go();};return b;};

 // ---- What each card holds. No card (null) opens the whole panel instead. --
 function run(plan){
  // A question that comes with the edit is asked in the rhythm panel.
  if(plan?.confirm){close();rhythm.open('references');}
  rhythm.run(plan);
 }
 function tempoCard(){
  const steady=()=>{const map=doc().project.tempoMap;return !!map&&isConstantMap(map);};
  if(!steady())return null;
  const read=()=>{const [a,b=1]=formatExact(doc().project.tempoMap.points[0].bpm).split('/').map(Number);return Number((a/b).toFixed(3));};
  return {title:'Tempo',anchor:()=>$('phone-tempo'),alive:steady,parts:[
   row('Beats a minute',stepper('Tempo',{read,write:n=>run(planTempo(doc(),String(Number(n.toFixed(3))))),min:1,max:999,far:10}),{under:true}),
   flick('Metronome',()=>$('rhythm-click').checked,()=>$('rhythm-click').click()),
   more('All tempo settings',()=>{rhythm.open('tempo');})]};
 }
 const line=(label,...controls)=>{const r=el('div','card-line');r.append(el('span','',label),...controls);return r;};
 /** A list of instruments. Choosing one plays the track's own first notes with it. */
 function instruments(list,choose,about){
  const box=el('select','',null,{'aria-label':'Instrument'});let key;
  box.onchange=()=>{const pick=list()[Number(box.value)];act(()=>choose(pick));key=null;onChange();};
  live.push(()=>{
   const all=list(),next=JSON.stringify([about(),all.map(c=>[c.name,c.group,c.on])]);if(next===key)return;key=next;
   const groups=new Map();box.replaceChildren();
   all.forEach((c,i)=>{
    const o=new Option(c.name,String(i),false,c.on);if(!c.group){box.append(o);return;}
    if(!groups.has(c.group)){const g=el('optgroup','',null,{label:c.group});groups.set(c.group,g);box.append(g);}groups.get(c.group).append(o);
   });
  });
  return box;
 }
 /** Every tuning or rhythm of the project as a button, and `none` for going without one. */
 function choices(label,kind,read,write,none){
  const group=el('div','card-chips',null,{role:'group','aria-label':label});let known;
  live.push(()=>{
   const rest=typeof none==='function'?none():none,on=read(),list=[...guides()[kind].map(e=>[e.id,shortName(e.label),e.color]),...rest?[[null,rest,null]]:[]],next=JSON.stringify([list,on]);if(next===known)return;known=next;
   const at=group.contains(document.activeElement)?[...group.children].indexOf(document.activeElement):-1;
   group.replaceChildren(...list.map(([id,text,color])=>{
    const b=el('button','',null,{type:'button','aria-pressed':String(on===id)});
    if(color){const dot=el('i');dot.style.setProperty('--swatch',color);b.append(dot);}
    b.append(el('span','',text));b.onclick=()=>{act(()=>write(id));sync();};return b;
   }));
   group.children[at]?.focus({preventScroll:true});
  });
  return group;
 }
 function trackCard(){
  const track=()=>tracks().own(),about=track().id;
  sounds.begin();
  // The title is the name, and is changed right there.
  const name=el('input','card-name',null,{type:'text','aria-label':'Name of the track',spellcheck:'false',autocomplete:'off',maxlength:'40'});
  name.onchange=()=>{if(name.value.trim()!==track().name)act(()=>tracks().rename(track(),name.value));name.value=track().name;};
  name.onkeydown=e=>{if(e.key==='Enter')name.blur();};
  live.push(()=>{if(document.activeElement!==name)name.value=track().name;});
  const browse=el('button','card-browse',null,{type:'button','aria-label':'Browse and hear instruments',title:'Browse and hear instruments'});
  browse.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/></svg>';
  browse.onclick=()=>{close();sounds.open();};
  const foot=el('div','card-foot'),remove=el('button','card-remove','Remove track',{type:'button'});
  remove.onclick=()=>{const t=track();close();tracks().remove(t);};live.push(()=>{remove.hidden=doc().tracks===undefined||document.querySelectorAll('.track-channel').length<2;});
  foot.append(more('More settings',()=>showSheet('track')),remove);
  return {title:()=>track().name,name,anchor:()=>document.querySelector('.track-channel:has(.track-title[aria-pressed=true])'),alive:()=>track().id===about,parts:[
   line('Instrument',instruments(()=>sounds.list(),c=>sounds.choose(c),()=>track().id),browse),
   ...[['Tuning','pitch','tuning'],['Rhythm','beat','rhythm']].map(([label,kind,field])=>line(label,choices(label,kind,()=>track()[field]??null,id=>tracks().use(track().id,field,id),()=>songs(kind)?'Default':'Any'))),foot]};
 }
 // The project: its title, and what every track without its own goes by.
 function projectCard(){
  const song=()=>doc().song??{},name=el('input','card-name',null,{type:'text','aria-label':'Title of the project',placeholder:'Untitled',spellcheck:'false',autocomplete:'off',maxlength:'120'});
  name.onchange=()=>{if(name.value.trim()!==(song().title??''))act(()=>editSong('title',name.value,'Change the title'));name.value=song().title??'';};
  name.onkeydown=e=>{if(e.key==='Enter')name.blur();};
  live.push(()=>{if(document.activeElement!==name)name.value=song().title??'';});
  const say=el('p','card-say','Defaults for every track that has none of its own.');
  return {title:'Project',name,anchor:()=>$('project-button'),alive:()=>true,parts:[say,
   line('Instrument',instruments(()=>sounds.project.list(),c=>sounds.project.choose(c),()=>'')),
   line('Tuning',choices('Tuning','pitch',()=>songs('pitch'),id=>editSong('tuning',id,'Change the default tuning'),()=>guides().pitch.length===1?'':'Any')),
   line('Rhythm',choices('Rhythm','beat',()=>songs('beat'),id=>editSong('rhythm',id,'Change the default rhythm'),()=>guides().beat.length===1?'':'Any'))]};
 }
 const makers={tempo:tempoCard,track:trackCard,project:projectCard};

 // ---- The card itself ----------------------------------------------------
 function close(focus=false){
  if(!box)return;
  const was=open;box.remove();box=null;open=null;live=[];
  was.mark?.removeAttribute('data-card');
  onChange();
  if(focus){const at=was.anchor();(at?.matches('button')?at:at?.querySelector('button'))?.focus({preventScroll:true});}
 }
 function place(){
  const at=open.anchor()?.getBoundingClientRect();if(!at)return;
  const up=at.top>innerHeight/2,bar=document.querySelector('.roll-controls').getBoundingClientRect().top;
  box.style.left=Math.max(8,Math.min(at.left,innerWidth-box.offsetWidth-8))+'px';
  box.style.top=up?'auto':at.bottom+4+'px';box.style.bottom=up?innerHeight-at.top+4+'px':'auto';
  box.style.maxHeight=(up?at.top-12:(innerWidth>600?innerHeight:bar)-at.bottom-12)+'px';
 }
 function build(kind,id){
  live=[];const made=makers[kind](id);if(!made)return false;
  open={kind,id,...made};
  const head=el('header'),title=el('h2'),x=el('button','card-close','×',{type:'button','aria-label':'Close'});
  live.push(()=>{title.textContent=typeof made.title==='function'?made.title():made.title;box.setAttribute('aria-label',title.textContent);});
  box.dataset.card=kind;
  x.onclick=()=>close(true);head.append(made.name??title,x);
  box.replaceChildren(head,...made.parts);if(box.isConnected)queueMicrotask(()=>{if(box)place();});return true;
 }
 /** Open the card for this, or close it. False when there is none, and the panel should open. */
 function toggle(kind,id=null){
  const same=open?.kind===kind&&open.id===id;close();if(same)return true;
  box=el('section',null,null,{id:'phone-card',role:'dialog'});
  if(!build(kind,id)){box=null;live=[];return false;}
  document.querySelector('main').append(box);onChange();place();return true;
 }
 function sync(){
  if(!box||busy)return;
  if(!open.alive()){close();return;}   // undo can take away what the card is about
  const mark=open.anchor();if(!mark){close();return;}
  if(mark!==open.mark){open.mark?.removeAttribute('data-card');mark.setAttribute('data-card','');open.mark=mark;}
  for(const paint of live)paint();
 }
 // A tap elsewhere closes it. On the notes that is all it does: no note is drawn by the finger that closed the card.
 const spent=new Set();
 const swallow=e=>{e.stopImmediatePropagation();e.preventDefault();};
 document.addEventListener('pointerdown',e=>{
  if(spent.size){spent.add(e.pointerId);swallow(e);return;}
  if(!box||box.contains(e.target)||open.anchor()?.contains(e.target)||e.target.closest('.roll-controls,#play-options'))return;
  if(e.target.closest('#canvas')){spent.add(e.pointerId);swallow(e);}
  close();
 },true);
 for(const type of ['pointermove','pointerup','pointercancel'])document.addEventListener(type,e=>{
  if(!spent.has(e.pointerId))return;
  swallow(e);if(type!=='pointermove')spent.delete(e.pointerId);
 },true);
 document.addEventListener('keydown',e=>{if(box&&e.key==='Escape'){swallow(e);close(true);}},true);
 addEventListener('resize',()=>{if(box)place();});
 return Object.freeze({toggle,close:()=>close(),sync,shows:kind=>open?.kind===kind?open.id:null,onSheet:show=>{showSheet=show;},onSounds:all=>{sounds=all;}});
}
