// Track strip and advanced settings. Each track groups notes and holds their
// defaults: the tuning drawn and snapped to while it is active, the rhythm
// lane snapped to, and the instrument new notes play with. The active track
// is a view choice (not saved); every other change is one undoable edit.
import {
  readTracks,withTrackChange,TRACK_LIMITS,eventsOf,projectEventIds,tonalStyleKeys,readLane,signatureLabel,addInstrument,assignInstrument,
  RAIL_TUNING,RAIL_SCALE
} from 'xencore/project';
import {instantiate,BUILTIN_PRESETS} from '@nickvuci/xensound/instruments';
import {HYBRID_BANK} from '@nickvuci/xensound/synthesis';
import {describeSystem} from './guide-editor.mjs';
// Quick picks: the reference sine and the Classic and Spectral hybrid patches (the full bank is in the Instrument panel).
const presets=[...BUILTIN_PRESETS,...HYBRID_BANK.filter(e=>['Classic','Spectral'].includes(e.family)&&e.preset.values['a.mode']!=='sample').map(e=>e.preset)];
import {isPhone} from './phone.mjs';
const $=id=>document.getElementById(id);
const el=(tag,text,attrs={})=>{const n=document.createElement(tag);if(text!==undefined&&text!==null)n.textContent=text;for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);return n;};

const VOICES=6;
/** Which of the palette's voice colours each track has, by its place in the list. One track alone has none. */
export const trackVoices=list=>new Map(list.length>1?list.map((t,i)=>[t.id,String(i%VOICES+1)]):[]);
const paint=(node,voice)=>{if(node.dataset.voice!==voice){if(voice)node.dataset.voice=voice;else delete node.dataset.voice;}};
/** Gives each drawn note the colour of its track, and a note being drawn that of the active one. */
export function createTrackColours(element){
 let known=null,first,voices=new Map();
 return (tracks,activeId)=>{
  if(!known||known.tracks!==tracks){
   const list=readTracks(tracks),colours=trackVoices(list);
   known={tracks,colours};first=colours.get(list[0].id);
   // The first track holds every note that no other track claims.
   voices=new Map(list.slice(1).flatMap(t=>(t.events??[]).map(id=>[id,colours.get(t.id)])));
  }
  paint(element,known.colours.get(activeId));
  for(const note of element.querySelectorAll('.xenroll-notes [data-event-id]'))paint(note.parentNode,voices.get(note.dataset.eventId)??first);
 };
}

/** The pitch pairs a track's tuning stands for (the rail's tuning means its scale when there is one). */
export function tuningPairs(context,key){
 const refs=context?.collection.references??[];
 const ref=key===RAIL_TUNING?refs.find(r=>r.id===RAIL_SCALE)??refs.find(r=>r.id===RAIL_TUNING):refs.find(r=>r.id===key);
 return ref?ref.members.map(m=>({referenceId:ref.id,memberId:m.id})):null;
}

export function createTracksPanel({host,trackMix,selectedIds,onEdit,onActive,recording=()=>null,onError=()=>{}}){
 let activeId=readTracks(host.snapshot().value.tracks)[0].id,key=null,applied=null;
 const doc=()=>host.snapshot().value;
 const message=(text,error=false)=>{$('tracks-message').textContent=text;$('tracks-message').dataset.error=String(error);if(error&&text)onError(text);};
 function active(){const list=readTracks(doc().tracks);return list.find(t=>t.id===activeId)??list[0];}
 // What the active track last applied to drawing and snapping; undo and redo can change it underneath.
 const settings=t=>JSON.stringify([t.tuning,t.rhythm,t.rootHz]);
 function apply(){const t=active();applied=settings(t);onActive(t);}
 function change(c,label,sound=null){
  message('');
  try{
   const d=doc(),ids=projectEventIds(d.project);
   if(host.editTracks(t=>withTrackChange(t,{...c,eventIds:ids}),label,sound))onEdit(label);
  }catch(e){message(e.message,true);}
  render(true);
 }
 function activate(id){
  if(id===activeId)return;
  activeId=id;render(true);apply();
 }
 // Keep controls mounted during edits so dragging, focus and scrolling survive renders.
 const strip=$('track-strip');
 let stripKey='',shown=null;
 function syncStrip(list){
  const next=JSON.stringify(list.map(t=>[t.id,t.name]));
  if(next!==stripKey){
   stripKey=next;
   trackMix.retain(new Set(list.map(t=>t.id)));
   const voices=trackVoices(list);
   strip.replaceChildren(...list.map((t,index)=>{
    const group=el('div',null,{class:'track-channel',role:'group','aria-label':t.name});paint(group,voices.get(t.id));
    const pick=el('button',String(index+1),{type:'button',class:'track-number',title:'Switch to '+t.name,'aria-label':'Switch to '+t.name});
    pick.onclick=()=>activate(t.id);
    const title=el('button',null,{type:'button',class:'track-title',title:'Track settings · '+t.name,'aria-label':'Settings for '+t.name,popovertarget:'track-settings'});
    const value=el('small');
    title.append(el('span',t.name),value);
    // There is no number to tap on a phone: the name chooses the track, and opens its settings once it is chosen.
    title.onclick=e=>{if(isPhone()&&t.id!==activeId)e.preventDefault();activate(t.id);};
    const mute=el('button','M',{type:'button',class:'track-mute','aria-label':'Mute '+t.name});
    const volume=el('input',null,{type:'range',min:0,max:100,'aria-label':'Volume of '+t.name});
    function refresh(){
     const state=trackMix.read(t.id);
     mute.setAttribute('aria-pressed',String(state.muted));
     mute.title=(state.muted?'Unmute ':'Mute ')+t.name;
     volume.value=state.volume;
     volume.setAttribute('aria-valuetext',state.volume+'%');
     value.textContent=state.muted?'Muted':state.volume+'%';
    }
    mute.onclick=()=>{trackMix.set(t.id,{muted:!trackMix.read(t.id).muted});refresh();};
    volume.oninput=()=>{trackMix.set(t.id,{volume:volume.valueAsNumber});refresh();};
    refresh();
    group.append(pick,title,mute,volume);
    return group;
   }));
   shown=null;
  }
  if(shown===activeId)return;
  shown=activeId;
  list.forEach((t,i)=>{
   const group=strip.children[i],selected=t.id===activeId;
   group.firstChild.setAttribute('aria-pressed',String(selected));
   if(selected)group.scrollIntoView({block:'nearest',inline:'nearest'});
  });
 }
 function select(label,value,options,onPick){
  const s=el('select',null,{'aria-label':label});
  for(const [v,t] of options)s.append(el('option',t,{value:v}));
  s.value=options.some(([v])=>v===value)?value:'';
  s.addEventListener('change',()=>onPick(s.value||null));
  return s;
 }
 function render(force=false){
  moveButton();
  const d=doc(),list=readTracks(d.tracks),next=[d.tracks,d.project,d.project.context,d.rhythm,d.sound,activeId];
  if(!force&&key&&next.every((v,i)=>v===key[i]))return;key=next;
  if(!list.some(t=>t.id===activeId)){activeId=list[0].id;queueMicrotask(()=>apply());}
  else if(applied!==null&&settings(active())!==applied)queueMicrotask(()=>{if(settings(active())!==applied)apply();});
  if(applied===null)applied=settings(active());
  const c=d.project.context,ids=projectEventIds(d.project);
  const tunings=[['','All tunings'],...tonalStyleKeys(c).map(k=>[k,(describeSystem(c.collection.references.find(r=>r.id===k))?.label??k)+(k===RAIL_TUNING?' (main)':'')])];
  const lanes=[['','All rhythms'],...(d.rhythm?.grids??[]).map(g=>[g.id,(readLane(g.grid)?signatureLabel(readLane(g.grid)):'Lane')+' · '+g.id])];
  const instruments=[['','Project default'],...Object.values(d.sound?.instruments??{}).map(i=>[i.instanceId,i.name??i.instanceId]),...presets.map((p,i)=>['+preset:'+i,'+ '+p.name])];
  syncStrip(list);
  $('tracks-active').textContent=active().name;
  const voices=trackVoices(list);
  $('tracks-list').replaceChildren(...list.map((t,i)=>{
   const row=el('div',null,{class:'track-row','data-track-id':t.id,'data-active':String(t.id===activeId)});paint(row,voices.get(t.id));
   const pick=el('input',null,{type:'radio',name:'active-track','aria-label':'Edit on '+t.name});pick.checked=t.id===activeId;
   pick.addEventListener('change',()=>activate(t.id));
   const name=el('input',null,{type:'text',value:t.name,maxlength:String(TRACK_LIMITS.name),'aria-label':'Name of '+t.name,spellcheck:'false'});
   name.addEventListener('change',()=>change({kind:'rename',id:t.id,name:name.value},'Rename track '+t.name));
   const take=recording(t.id);
   const notes=eventsOf(d.tracks,t.id,ids);
   const count=el('span',take?(take.raw.length/take.rate).toFixed(1)+' s':notes.length+(notes.length===1?' note':' notes'),{class:'subtle track-count'});
   const head=el('div',null,{class:'track-head'});head.append(pick,name,count);
   const defaults=el('div',null,{class:'track-defaults'});
   const field=(label,control)=>{
    const l=el('label',label);l.append(control);defaults.append(l);
   };
   const set=(field,value,sound)=>change({kind:'set',id:t.id,field,value},'Set '+field+' on '+t.name,sound);
   field('Tuning',select('Tuning of '+t.name,t.tuning??'',tunings,v=>set('tuning',v)));
   const root=el('input',null,{type:'number',step:'any',min:'15',max:'16000','aria-label':'Root Hz of '+t.name,
    placeholder:c?.collection.references.find(r=>r.id===t.tuning)?.rootHz??'Inherit'});
   root.value=t.rootHz??'';
   root.onchange=()=>{if(root.reportValidity())set('rootHz',root.value);};
   root.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();root.blur();}};
   field('Root Hz',root);
   field('Rhythm',select('Rhythm lane of '+t.name,t.rhythm??'',lanes,v=>set('rhythm',v)));
   field('Instrument',select('Instrument of '+t.name,t.instrument??'',instruments,v=>{
    const preset=v?.startsWith('+preset:')?presets[Number(v.slice(8))]:null;
    if(preset){
     let n=1;while(Object.hasOwn(d.sound?.instruments??{},'i'+n))n++;
     v='i'+n;
    }
    set('instrument',v,sound=>{
     if(preset)sound=addInstrument(sound,instantiate(preset,{instanceId:v,name:preset.name}));
     return notes.length?assignInstrument(sound,notes,v):sound;
    });
   }));
   const tools=el('div',null,{class:'track-tools'});
   const up=el('button','↑',{type:'button','aria-label':'Move '+t.name+' up'});up.disabled=i===0;up.addEventListener('click',()=>change({kind:'order',id:t.id,delta:-1},'Move track '+t.name+' up'));
   const down=el('button','↓',{type:'button','aria-label':'Move '+t.name+' down'});down.disabled=i===list.length-1;down.addEventListener('click',()=>change({kind:'order',id:t.id,delta:1},'Move track '+t.name+' down'));
   const remove=el('button','Remove',{type:'button','aria-label':'Remove '+t.name,title:'Its notes move to the first track'});remove.disabled=list.length===1;
   remove.addEventListener('click',()=>change({kind:'remove',id:t.id},'Remove track '+t.name));
   if(take){
    const mute=el('button',take.muted?'Unmute take':'Mute take',{type:'button'});
    mute.onclick=()=>{take.toggle();render(true);};
    tools.append(mute);
   }
   tools.append(up,down,remove);
   head.append(tools);row.append(head,defaults);return row;
  }));
  moveButton();
 }
 function moveButton(){$('tracks-move').hidden=$('tracks-move').disabled=!selectedIds().size;$('tracks-move').textContent='Move selected notes to '+active().name;}
 function add(from,name,id){
  const before=readTracks(doc().tracks).map(t=>t.id);
  change({kind:'add',from,name,id},name?'Record '+name:'Add track');
  const added=readTracks(doc().tracks).find(t=>!before.includes(t.id));
  if(added){activate(added.id);$('tracks-list').scrollTop=$('tracks-list').scrollHeight;}
  return added;
 }
 $('track-settings').addEventListener('toggle',()=>{
  if(!$('track-settings').matches(':popover-open'))return;
  const list=$('tracks-list'),row=list.querySelector('[data-active=true]');
  if(row)list.scrollTop+=row.getBoundingClientRect().top-list.getBoundingClientRect().top;
 });
 $('quick-track').onclick=()=>add(active().id);
 $('tracks-add').onclick=()=>add(active().id);
 $('tracks-copy').onclick=()=>change({kind:'copy',id:active().id},'Copy track defaults to all tracks');
 $('tracks-move').addEventListener('click',()=>{
  const ids=[...selectedIds()];if(!ids.length)return;
  change({kind:'move',id:active().id,events:ids},'Move '+ids.length+(ids.length===1?' note':' notes')+' to '+active().name);
 });
 render(true);
 return Object.freeze({sync:()=>render(),render:()=>render(true),active,add,
  reset:()=>{trackMix.reset();stripKey='';activeId=readTracks(doc().tracks)[0].id;render(true);apply();}});
}
