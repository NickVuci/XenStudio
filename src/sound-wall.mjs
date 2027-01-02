/* eslint-env browser */
// The phone sound browser groups sounds by kind and previews the track’s first notes.
// Both layouts keep the full Instrument panel for editing sounds.
import {instantiate} from '@nickvuci/xensound/instruments';
import {readTracks} from 'xencore/project';

const $=id=>document.getElementById(id);
const el=(tag,name,text,attrs={})=>{const n=document.createElement(tag);if(name)n.className=name;if(text!=null)n.textContent=text;for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);return n;};
const SONG='This song';
// The catalogue's kinds, in words that fit beside the sounds.
const KINDS=[['Bass'],['Keys and mallets','Keys, mallets'],['Leads'],['Pads and textures','Pads'],['Plucks and bells','Plucks, bells'],['Brass, strings and reeds','Brass, strings, reeds'],
 ['Rhythm and effects','Drums, effects'],['Xen reference','Xen'],['Classic'],['Spectral'],['Reference'],['User','My own']];
// It needs a recording made for it, which only the Instrument panel makes.
const ELSEWHERE='xs.sample-reference';

export function installSoundWall({host,tracks,sound,card,phoneOnly,onError}){
 let wall=null,kind=SONG,query=null,tried=null;
 const doc=()=>host.snapshot().value,project=()=>doc().sound?.instruments??{};
 const catalogue=()=>sound.sounds().filter(e=>e.preset.presetId!==ELSEWHERE);
 const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 /** Is this instrument just as the preset has it? One that was changed is only in the project. */
 const untouched=(instrument,preset)=>instrument?.presetOrigin?.presetId===preset.presetId&&same(instrument.values,instantiate(preset,{instanceId:instrument.instanceId,name:preset.name}).values);
 const now=()=>project()[tracks.active().instrument]??null;
 function kindOf(instrument){
  const entry=instrument&&catalogue().find(e=>untouched(instrument,e.preset));
  return entry&&KINDS.some(([id])=>id===entry.family)?entry.family:SONG;
 }

 async function play(instrument){try{await sound.previewTrack(tracks.notes(tracks.active()),instrument);}catch(e){onError('Preview: '+e.message);}}
 function give(choice){
  const track=tracks.active();
  // Sounds that were only tried don't stay in the project. One undo still goes back to each.
  const instead=tried?.track===track.id&&tried.id===track.instrument?tried.id:null;
  const before=new Set(Object.keys(project())),id=tracks.giveInstrument(track,{...choice,instead});
  tried=id&&!before.has(id)?{track:track.id,id}:null;
  paint();
  const chosen=id??doc().sound?.defaultInstrument??null;
  play(project()[chosen]??null);
 }
 function choose(preset){
  const there=Object.values(project()).find(i=>untouched(i,preset));
  give(there?{id:there.instanceId}:{preset});
 }

 function close(){if(!wall)return;wall.remove();wall=null;tried=null;query=null;sound.stopPreview();}
 function open(){
  close();card.close();kind=kindOf(now());
  wall=el('section',null,null,{id:'sound-wall',role:'dialog'});
  const head=el('header'),title=el('h2'),done=el('button','done','Done',{type:'button'}),find=el('button','find',null,{type:'button','aria-label':'Find a sound','aria-expanded':'false'});
  const words=el('input',null,null,{type:'search','aria-label':'Name of the sound',placeholder:'Name of the sound',autocomplete:'off'});words.hidden=true;
  find.innerHTML='<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 5 5"/></svg>';
  find.onclick=()=>{query=query===null?'':null;words.value='';words.hidden=query===null;title.hidden=query!==null;find.setAttribute('aria-expanded',String(query!==null));fill();if(query!==null)words.focus();};
  words.oninput=()=>{query=words.value;fill();};
  words.onkeydown=e=>{if(e.key==='Enter')words.blur();};
  done.onclick=close;head.append(title,words,find,done);
  wall.append(head,el('div','kinds',null,{role:'tablist','aria-label':'Kinds of sound'}),el('div','sounds',null,{role:'group','aria-label':'Sounds'}));
  document.querySelector('main').append(wall);
  place();fill();
 }
 function place(){
  wall.style.top=document.querySelector('.mixer-row').getBoundingClientRect().bottom+'px';
  wall.style.bottom=innerHeight-document.querySelector('.roll-controls').getBoundingClientRect().top+'px';
 }
 /** Build the kinds and the sounds of the one that is open, or those that were looked for. */
 function fill(){
  const list=catalogue(),kinds=[[SONG],...KINDS.filter(([id])=>list.some(e=>e.family===id))];
  wall.querySelector('.kinds').replaceChildren(...kinds.map(([id,name=id])=>{
   const b=el('button','',name,{type:'button',role:'tab','data-kind':id});
   b.onclick=()=>{kind=id;if(query!==null)wall.querySelector('.find').click();else fill();};return b;
  }));
  const wanted=query?.trim().toLowerCase(),found=wanted?list.filter(e=>[e.preset.name,...(e.preset.tags??[])].some(w=>w.toLowerCase().includes(wanted))):kind===SONG||query!==null?[]:list.filter(e=>e.family===kind);
  const tiles=found.map(({preset})=>tile(preset.name,()=>choose(preset),()=>untouched(now(),preset)));
  if(query===null&&kind===SONG){
   tiles.push(tile('Project default',()=>give({id:null}),()=>!tracks.active().instrument),
    ...Object.values(project()).map(i=>tile(i.name??i.instanceId,()=>give({id:i.instanceId}),()=>tracks.active().instrument===i.instanceId)));
  }
  if(!tiles.length)tiles.push(el('p','',wanted?'No sound has “'+query.trim()+'” in its name.':'Type part of a name, like “bell”.'));
  wall.querySelector('.sounds').replaceChildren(...tiles);wall.querySelector('.sounds').scrollTop=0;
  paint();
 }
 function tile(name,go,on){const b=el('button','',name,{type:'button'});b.onclick=go;b.isOn=on;return b;}
 function paint(){
  if(!wall)return;
  const name=tracks.active().name;
  wall.querySelector('h2').textContent='Sound for '+name;wall.setAttribute('aria-label','Sound for '+name);
  for(const b of wall.querySelectorAll('.kinds button'))b.setAttribute('aria-selected',String(query===null&&b.dataset.kind===kind));
  for(const b of wall.querySelectorAll('.sounds button'))b.setAttribute('aria-pressed',String(b.isOn()));
 }

 // The chooser for the project's default.
 const quick=el('section',null,null,{id:'quick-sound',popover:'auto',role:'dialog','aria-labelledby':'quick-sound-name'});
 document.body.append(quick);
 function showQuick(button){
  close();card.close();
  const title='Project default',name=el('strong',null,title,{id:'quick-sound-name'});
  const done=el('button',null,'×',{type:'button','aria-label':'Close sounds'});
  const head=el('header'),tiles=el('div','quick-tiles'),list=catalogue();
  const select=el('select',null,null,{'aria-label':'All instruments for '+title});
  const current=doc().sound?.defaultInstrument;
  const choices=[{name:'Built-in oscillator',id:null},
   ...Object.values(project()).map(i=>({name:i.name??i.instanceId,id:i.instanceId,family:'This song'})),
   ...list.map(e=>({name:e.preset.name,preset:e.preset,family:e.family}))];
  function pick(choice){
   const existing=choice.preset&&Object.values(project()).find(i=>untouched(i,choice.preset));
   const value=existing?{id:existing.instanceId}:choice;
   quick.hidePopover();
   try{sound.setProjectSound(value);}
   catch(error){onError(error.message);}
  }
  head.append(name,done);done.onclick=()=>quick.hidePopover();
  for(const choice of [choices[0],...['Marimba','Celesta','Clarinet'].map(n=>choices.find(c=>c.preset&&c.name===n)).filter(Boolean)]){
   const b=el('button',null,choice.name,{type:'button'});b.onclick=()=>pick(choice);tiles.append(b);
  }
  select.append(new Option('All instruments…',''));const groups=new Map();
  choices.forEach((c,i)=>{
   if(!c.family){select.append(new Option(c.name,String(i)));return;}
   if(!groups.has(c.family)){const g=el('optgroup',null,null,{label:c.family});groups.set(c.family,g);select.append(g);}
   groups.get(c.family).append(new Option(c.name,String(i)));
  });
  select.onchange=()=>{if(select.value!=='')pick(choices[Number(select.value)]);};
  quick.replaceChildren(head,el('small',null,'Current: '+(project()[current]?.name??choices[0].name)),tiles,select);
  quick.showPopover({source:button});
  const r=button.getBoundingClientRect();
  quick.style.left=Math.max(4,Math.min(r.left,innerWidth-quick.offsetWidth-4))+'px';
  quick.style.top=Math.max(4,Math.min(r.bottom+3,innerHeight-quick.offsetHeight-4))+'px';
  tiles.firstElementChild.focus({preventScroll:true});
 }
 $('project-sound').onclick=e=>showQuick(e.currentTarget);
 window.addEventListener('resize',()=>{if(quick.matches(':popover-open'))quick.hidePopover();});
 // What a track's card lists: the sounds of the song, then the whole bank. The wall is the phone's; the wider page has the panel.
 const list=()=>{
  const here=now(),mine=tracks.active().instrument;
  return [{name:'Project default'+(project()[doc().sound?.defaultInstrument]?' · '+project()[doc().sound.defaultInstrument].name:''),value:{id:null},on:!here},
   ...Object.values(project()).map(i=>({name:i.name??i.instanceId,value:{id:i.instanceId},group:SONG,on:i.instanceId===mine})),
   ...catalogue().map(e=>({name:e.preset.name,preset:e.preset,group:e.family,on:false}))];
 };
 card.onSounds({open:()=>{if(phoneOnly.matches)open();else $('sound-picker').open=true;},begin:()=>{tried=null;},list,choose:c=>c.preset?choose(c.preset):give(c.value)});
 // The tracks stay above the wall and say whose sound it is.
 $('track-strip').addEventListener('click',e=>{
  const title=wall&&e.target.closest('.track-title');if(!title)return;
  if(title.getAttribute('aria-pressed')==='true'){e.preventDefault();e.stopPropagation();return;}   // the one it is about already
  setTimeout(()=>{if(!wall)return;tried=null;if(query===null)kind=kindOf(now());fill();});
 },true);
 let known='';
 host.subscribe(()=>queueMicrotask(()=>{
  if(!wall)return;
  // Undo, or another project, can change what is in the song.
  const next=JSON.stringify([readTracks(doc().tracks).map(t=>t.id),Object.keys(project())]);
  if(next!==known&&kind===SONG&&query===null){known=next;fill();}else paint();
 }));
 document.addEventListener('click',e=>{if(wall&&e.target.closest('#menu-tabs,#focus-canvas,#quick-track'))close();},true);
 document.addEventListener('keydown',e=>{if(wall&&e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();close();}},true);
 phoneOnly.addEventListener('change',close);addEventListener('resize',()=>{if(wall)place();});
}
