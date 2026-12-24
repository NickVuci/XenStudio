/* eslint-env browser */
// The card on a phone: tap a tuning, a rhythm, the tempo or the chosen track, and what is changed most opens beside it.
// Nothing to type and nothing to apply. It makes the same edits as the panels, which its last line opens for the rest.
import {
  readLane,planLane,planTempo,isConstantMap,formatExact,signatureLabel,METRES,SUBDIVISION_CHOICES,subdivisionChoiceId,subdivisionLabel,
  JI_PRESETS,TEMPERAMENT_PRESETS,NOTE_NAMES,noteToHz,nearestNote,RAIL_TUNING,MAX_RAIL_NOTES
} from 'xencore/project';
import {describeSystem,planSystem} from './guide-editor.mjs';

const $=id=>document.getElementById(id);
const el=(tag,name,text,attrs={})=>{const n=document.createElement(tag);if(name)n.className=name;if(text!=null)n.textContent=text;for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);return n;};
const HOLD=420,REPEAT=110;

export function createPhoneCard({host,commit,tuning,rhythm,openPitch,openBeat,status,onChange}){
 const doc=()=>host.snapshot().value;
 let box=null,open=null,live=[],showSheet=()=>{},showSounds=()=>{},follow=true,busy=false;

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
 function choices(label,items,columns,read,write){
  const group=el('div','card-choices',null,{role:'group','aria-label':label});group.style.setProperty('--columns',columns);
  for(const [value,text] of items){
   const b=el('button','',text,{type:'button'});
   b.onclick=()=>{if(read()!==value)act(()=>write(value));};
   live.push(()=>b.setAttribute('aria-pressed',String(read()===value)));
   group.append(b);
  }
  return group;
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
 const reference=id=>doc().project.context?.collection.references.find(r=>r.id===id);
 function pitchCard(id){
  const main=id===RAIL_TUNING,info=()=>describeSystem(reference(id)),first=info();
  if(!first||!reference(id).period||first.family==='division')return null;
  const hz=()=>reference(id).rootHz,note=()=>nearestNote(hz());
  const change=patch=>{
   const mode=follow?'follow':'preserve';
   if(main){tuning.change(patch,mode);return;}
   const {plan}=planSystem(doc().project,reference(id),patch,mode);commit(plan,id,true);
  };
  const parts=[];
  if(main)parts.push(row('Kind',choices('Kind of tuning',[['equal','Equal'],['just','Just'],['temperament','Temperament']],'1fr 1fr 1.5fr',()=>info().family,family=>change({family})),{under:true}));
  if(first.family==='equal')parts.push(row('Steps in the '+(first.period==='2/1'?'octave':'period'),stepper('Steps',{min:1,max:MAX_RAIL_NOTES,read:()=>info().divisions,write:divisions=>change({divisions})})));
  if(first.family==='just'||first.family==='temperament'){
   const presets=first.family==='just'?JI_PRESETS:TEMPERAMENT_PRESETS;
   const known=()=>presets.some(p=>p.id===info().preset)?info().preset:'';
   parts.push(row(first.family==='just'?'Ratios':'Temperament',select('Preset',()=>[...(known()?[]:[['','Custom']]),...presets.map(p=>[p.id,p.label])],known,preset=>{
    if(main){change({preset});return;}
    const {id:key,label,...values}=presets.find(p=>p.id===preset);
    change({...values,preset:key,...(first.family==='temperament'?{mappingKey:key}:{})});
   }),{under:true}));
  }
  const context=doc().project.context,rootId=context.bindings.find(b=>b.referenceId===id)?.rootId;
  if(!main&&context.bindings.filter(b=>b.rootId===rootId).length>1)parts.push(row('Root, shared with another tuning',el('output','',NOTE_NAMES[note().note]+note().octave)));
  else parts.push(
   row('Root note',stepper('Root note',{read:()=>note().note+12*note().octave,show:n=>NOTE_NAMES[((n%12)+12)%12],write:n=>change({rootHz:noteToHz(((n%12)+12)%12,Math.floor(n/12))})}),{note:()=>Number(hz().toFixed(2))+' Hz'}),
   row('Root octave',stepper('Root octave',{read:()=>note().octave,write:n=>change({rootHz:hz()*2**(n-note().octave)})})));
  parts.push(flick('Notes move with the tuning',()=>follow,()=>{follow=!follow;}),more('All tuning settings',()=>openPitch(id,main)));
  return {title:'Tuning',parts,anchor:()=>chip('pitch',id),alive:()=>describeSystem(reference(id))?.family===first.family,again:()=>!!info()};
 }
 function run(plan){
  // A question that comes with the edit is asked in the rhythm panel.
  if(plan?.confirm){close();rhythm.open('references');}
  rhythm.run(plan);
 }
 function beatCard(id){
  const lane=()=>{const found=doc().rhythm?.grids.find(g=>g.id===id);return found&&readLane(found.grid);},first=lane();
  if(first?.mode!=='signature')return null;
  const metre=()=>lane().top+'/'+lane().bottom,sub=()=>subdivisionChoiceId(lane().sub);
  const metres=METRES.filter(m=>m.id!=='free').map(m=>[m.id,m.id]),subs=SUBDIVISION_CHOICES.filter(c=>!['5','6'].includes(c.id)||c.id===sub()).map(c=>[c.id,c.label.replace('÷','')]);
  if(!metres.some(([m])=>m===metre()))metres.push([metre(),signatureLabel(first)]);
  if(sub()==='custom')subs.push(['custom',subdivisionLabel(first.sub)]);
  const show=()=>chip('beat',id)?.querySelector('[data-action=show]');
  return {title:'Rhythm',anchor:()=>chip('beat',id),alive:()=>lane()?.mode==='signature',parts:[
   row('Time signature',choices('Time signature',metres,'repeat(auto-fit,minmax(48px,1fr))',metre,m=>{const [top,bottom]=m.split('/').map(Number);run(planLane(doc(),id,{top,bottom}));}),{under:true}),
   row('Each beat split into',choices('Subdivision',subs,'repeat(auto-fit,minmax(50px,1fr))',sub,value=>{
    const c=SUBDIVISION_CHOICES.find(x=>x.id===value);if(c)run(planLane(doc(),id,{sub:c.count?{count:c.count}:c.weights?{weights:c.weights}:null}));
   }),{under:true}),
   flick('Show the lines',()=>show()?.getAttribute('aria-pressed')==='true',()=>show()?.click()),
   flick('Snap time',()=>$('rhythm-snap').checked,()=>$('rhythm-snap').click()),
   more('All rhythm settings',()=>openBeat(id,true))]};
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
 function trackCard(){
  // The lists are the panel's own, with what it makes of each choice.
  const source=label=>$('tracks-list').querySelector('select[aria-label^="'+label+' of"],select[aria-label^="'+label+' lane of"]');
  const sound=el('button','card-open',null,{type:'button'});sound.onclick=()=>{close();showSounds();};
  live.push(()=>{sound.textContent=source('Instrument').selectedOptions[0]?.text??'';sound.setAttribute('aria-label','Sound: '+sound.textContent);});
  const list=label=>row(label,select(label,()=>[...source(label).options].map(o=>[o.value,o.text]),()=>source(label).value,value=>{
   const from=source(label);from.value=value;from.dispatchEvent(new Event('change'));
  }),{under:true});
  return {title:()=>$('tracks-active').textContent,anchor:()=>document.querySelector('.track-channel:has(.track-title[aria-pressed=true])'),alive:()=>true,parts:[
   row('Sound',sound,{under:true}),list('Tuning'),list('Rhythm'),
   more('Instrument browser and sound editor',()=>showSheet('sound')),more('Rename, move or remove this track',()=>showSheet('track'))]};
 }
 const makers={pitch:pitchCard,beat:beatCard,tempo:tempoCard,track:trackCard};
 const chip=(kind,id)=>[...$(kind+'-list').children].find(c=>c.dataset.id===id);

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
  box.style.maxHeight=(up?at.top-12:bar-at.bottom-12)+'px';
 }
 function build(kind,id){
  live=[];const made=makers[kind](id);if(!made)return false;
  open={kind,id,...made};
  const head=el('header'),title=el('h2'),x=el('button','card-close','×',{type:'button','aria-label':'Close'});
  live.push(()=>{title.textContent=typeof made.title==='function'?made.title():made.title;box.setAttribute('aria-label',title.textContent);});
  x.onclick=()=>close(true);head.append(title,x);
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
  // Undo can take away what the card is about, and another kind of tuning has other settings.
  if(!open.alive()&&!(open.again?.()&&build(open.kind,open.id))){close();return;}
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
 return Object.freeze({toggle,close:()=>close(),sync,shows:kind=>open?.kind===kind?open.id:null,onSheet:show=>{showSheet=show;},onSounds:show=>{showSounds=show;}});
}
