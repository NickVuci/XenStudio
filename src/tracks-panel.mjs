// Track strip and advanced settings. Each track groups notes and holds their
// defaults: the tuning drawn and snapped to while it is active, the rhythm
// lane snapped to, and the instrument new notes play with. The active track
// is a view choice (not saved); every other change is one undoable edit.
import {
  readTracks,withTrackChange,TRACK_LIMITS,eventsOf,projectEventIds,tonalStyleKeys,readLane,signatureLabel,addInstrument,assignInstrument,
  RAIL_TUNING,RAIL_SCALE,trackSettings
} from 'xencore/project';
import {instantiate,BUILTIN_PRESETS} from '@nickvuci/xensound/instruments';
import {HYBRID_BANK} from '@nickvuci/xensound/synthesis';
import {describeSystem} from './guide-editor.mjs';
import {createFader} from './track-fader.mjs';
// Quick picks: the reference sine and the Classic and Spectral hybrid patches (the full bank is in the Instrument panel).
const presets=[...BUILTIN_PRESETS,...HYBRID_BANK.filter(e=>['Classic','Spectral'].includes(e.family)&&e.preset.values['a.mode']!=='sample').map(e=>e.preset)];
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

export function createTracksPanel({host,trackMix,selectedIds,onEdit,onActive,recording=()=>null,onOpen=()=>{},onError=()=>{}}){
 let activeId=readTracks(host.snapshot().value.tracks)[0].id,key=null,applied=null;
 const doc=()=>host.snapshot().value;
 const message=(text,error=false)=>{$('tracks-message').textContent=text;$('tracks-message').dataset.error=String(error);if(error&&text)onError(text);};
 function active(){const list=readTracks(doc().tracks);return list.find(t=>t.id===activeId)??list[0];}
 // What the active track last applied to drawing and snapping; undo and redo can change it underneath.
 // What a track goes by: its own tuning and rhythm, or the song's.
 const going=t=>({...t,...trackSettings(doc(),t)});
 const settings=t=>{const g=going(t);return JSON.stringify([g.tuning,g.rhythm,g.rootHz]);};
 function apply(){const t=going(active());applied=settings(t);onActive(t);}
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
 /** The track and its notes play with an instrument of the project, by `id` (null: the project default), or a new one
  * from a `preset`. `instead` is one that was only tried, and goes if nothing uses it now. Returns the id. */
 function giveInstrument(t,{id=null,preset=null,instead=null}){
  const d=doc(),notes=eventsOf(d.tracks,t.id,projectEventIds(d.project));
  if(preset){let n=1;while(Object.hasOwn(d.sound?.instruments??{},'i'+n))n++;id='i'+n;}
  change({kind:'set',id:t.id,field:'instrument',value:id},'Set instrument on '+t.name,sound=>{
   if(preset)sound=addInstrument(sound,instantiate(preset,{instanceId:id,name:preset.name}));
   if(notes.length)sound=assignInstrument(sound,notes,id);
   const used=instead===id||!sound?.instruments[instead]||sound.defaultInstrument===instead||
    readTracks(d.tracks).some(x=>x.id!==t.id&&x.instrument===instead)||Object.values(sound.events).some(e=>e.instrument===instead);
   if(used)return sound;
   const instruments={...sound.instruments};delete instruments[instead];
   return {...sound,instruments};
  });
  return id;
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
   strip.replaceChildren(...list.map(t=>{
    const group=el('div',null,{class:'track-channel',role:'group','aria-label':t.name,'data-track':t.id});paint(group,voices.get(t.id));
    // The name and what the track plays with are one button, which opens its card (systems.mjs). Mute and level stand beside it.
    const title=el('button',null,{type:'button',class:'track-title'});
    title.append(el('strong',t.name),...['instrument','tuning','rhythm'].map(what=>el('span',null,{'data-what':what})));
    title.onclick=()=>{activate(t.id);onOpen(t.id);};
    const mute=el('button',null,{type:'button',class:'track-mute','aria-label':'Mute '+t.name});
    mute.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4Z"/><path class="track-on" d="M15 9a4 4 0 0 1 0 6M18 6a8 8 0 0 1 0 12"/><path class="track-off" d="m16 9 5 6m0-6-5 6"/></svg>';
    const level=createFader({name:t.name,read:()=>trackMix.read(t.id),write:volume=>trackMix.set(t.id,{volume})});
    function muted(){const on=trackMix.read(t.id).muted;mute.setAttribute('aria-pressed',String(on));mute.title=(on?'Unmute ':'Mute ')+t.name;}
    mute.onclick=()=>{trackMix.set(t.id,{muted:!trackMix.read(t.id).muted});muted();};
    muted();group.append(title,mute,level.fader);
    return group;
   }));
   shown=null;
  }
  describe();
  if(shown===activeId)return;
  shown=activeId;
  list.forEach((t,i)=>{
   const group=strip.children[i],selected=t.id===activeId;
   group.firstChild.setAttribute('aria-pressed',String(selected));
   if(selected)group.scrollIntoView({block:'nearest',inline:'nearest'});
  });
 }
 // What each track plays with. Greyed where it has none of its own and follows the project.
 let named=()=>null;
 function describe(){
  const sound=doc().sound;
  for(const t of readTracks(doc().tracks)){
   const title=[...strip.children].find(g=>g.dataset.track===t.id)?.firstChild;if(!title)continue;
   const own={instrument:sound?.instruments[t.instrument]?.name,tuning:t.tuning&&named('pitch',t.tuning),rhythm:t.rhythm&&named('beat',t.rhythm)};
   const shared={instrument:sound?.instruments[sound.defaultInstrument]?.name??'Default sound',tuning:named('pitch',null)??'No tuning',rhythm:named('beat',null)??'No rhythm'};
   for(const line of title.querySelectorAll('[data-what]')){const what=line.dataset.what;line.textContent=own[what]??shared[what];line.toggleAttribute('data-shared',!own[what]);}
   const says='Edit '+t.name;title.setAttribute('aria-label',says);title.title=[...title.children].map(x=>x.textContent).join(' · ');
  }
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
  const d=doc(),list=readTracks(d.tracks),next=[d.tracks,d.song,d.project,d.project.context,d.rhythm,d.sound,activeId];
  if(!force&&key&&next.every((v,i)=>v===key[i]))return;key=next;
  if(!list.some(t=>t.id===activeId)){activeId=list[0].id;queueMicrotask(()=>apply());}
  else if(applied!==null&&settings(active())!==applied)queueMicrotask(()=>{if(settings(active())!==applied)apply();});
  if(applied===null)applied=settings(active());
  const c=d.project.context,ids=projectEventIds(d.project);
  const tunings=[['','Project default'],...tonalStyleKeys(c).map(k=>[k,(describeSystem(c.collection.references.find(r=>r.id===k))?.label??k)+(k===RAIL_TUNING?' (main)':'')])];
  const lanes=[['','Project default'],...(d.rhythm?.grids??[]).map(g=>[g.id,(readLane(g.grid)?signatureLabel(readLane(g.grid)):'Lane')+' · '+g.id])];
  const instruments=[['','Project default'],...Object.values(d.sound?.instruments??{}).map(i=>[i.instanceId,i.name??i.instanceId]),...presets.map((p,i)=>['+preset:'+i,'+ '+p.name])];
  syncStrip(list);
  $('tracks-active').textContent=active().name;
  const voices=trackVoices(list);
  // The panel is about one track, the active one. The strip is where the others are.
  const t=active(),i=list.indexOf(t);
  $('tracks-list').replaceChildren((()=>{
   const row=el('div',null,{class:'track-row','data-track-id':t.id});paint(row,voices.get(t.id));
   const name=el('input',null,{type:'text',value:t.name,maxlength:String(TRACK_LIMITS.name),'aria-label':'Name of '+t.name,spellcheck:'false'});
   name.addEventListener('change',()=>change({kind:'rename',id:t.id,name:name.value},'Rename track '+t.name));
   const take=recording(t.id);
   const notes=eventsOf(d.tracks,t.id,ids);
   const count=el('span',take?(take.raw.length/take.rate).toFixed(1)+' s':notes.length+(notes.length===1?' note':' notes'),{class:'subtle track-count'});
   const head=el('div',null,{class:'track-head'});head.append(name,count);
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
    giveInstrument(t,preset?{preset}:{id:v});
   }));
   const tools=el('div',null,{class:'track-tools'});
   const up=el('button','←',{type:'button',title:'Move left','aria-label':'Move '+t.name+' left'});up.disabled=i===0;up.addEventListener('click',()=>change({kind:'order',id:t.id,delta:-1},'Move track '+t.name+' left'));
   const down=el('button','→',{type:'button',title:'Move right','aria-label':'Move '+t.name+' right'});down.disabled=i===list.length-1;down.addEventListener('click',()=>change({kind:'order',id:t.id,delta:1},'Move track '+t.name+' right'));
   const remove=el('button','Remove',{type:'button','aria-label':'Remove '+t.name,title:'Its notes move to the first track'});remove.disabled=list.length===1;
   remove.addEventListener('click',()=>{drop(t);if(!readTracks(doc().tracks).some(x=>x.id===t.id))$('track-settings').hidePopover();});
   if(take){
    const mute=el('button',take.muted?'Unmute take':'Mute take',{type:'button'});
    mute.onclick=()=>{take.toggle();render(true);};
    tools.append(mute);
   }
   tools.append(up,down,remove);
   head.append(tools);row.append(head,defaults);return row;
  })());
  moveButton();
 }
 const drop=t=>change({kind:'remove',id:t.id},'Remove track '+t.name);
 function moveButton(){$('tracks-move').hidden=$('tracks-move').disabled=!selectedIds().size;$('tracks-move').textContent='Move selected notes to '+active().name;}
 function add(from,name,id){
  const before=readTracks(doc().tracks).map(t=>t.id);
  change({kind:'add',from,name,id},name?'Record '+name:'Add track');
  const added=readTracks(doc().tracks).find(t=>!before.includes(t.id));
  if(added)activate(added.id);
  return added;
 }
 // A new track has nothing of its own, so it goes by the project's defaults.
 $('quick-track').onclick=()=>add();
 $('tracks-copy').onclick=()=>change({kind:'copy',id:active().id},'Copy track defaults to all tracks');
 $('tracks-move').addEventListener('click',()=>{
  const ids=[...selectedIds()];if(!ids.length)return;
  change({kind:'move',id:active().id,events:ids},'Move '+ids.length+(ids.length===1?' note':' notes')+' to '+active().name);
 });
 render(true);
 return Object.freeze({sync:()=>render(),render:()=>render(true),active:()=>going(active()),own:active,add,
  /** `name(kind,id)` is what a tuning ('pitch') or a rhythm ('beat') of the project is called, or with null what the song's own is. */
  describe:name=>{named=name;describe();},
  rename:(t,name)=>change({kind:'rename',id:t.id,name},'Rename track '+t.name),remove:drop,
  use:(id,field,value)=>{const t=readTracks(doc().tracks).find(t=>t.id===id);change({kind:'set',id,field,value},'Set '+field+' on '+t.name);},
  giveInstrument,notes:t=>eventsOf(doc().tracks,t.id,projectEventIds(doc().project)),
  reset:()=>{trackMix.reset();stripKey='';activeId=readTracks(doc().tracks)[0].id;render(true);apply();}});
}
