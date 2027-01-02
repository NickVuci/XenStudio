/* eslint-env browser */
// What each track uses, on its block: its tuning and rhythm, with a menu to choose others. The choice is the track's own
// setting, so it is the same edit as in Track settings. Looks are in style.css.
import {readTracks} from 'xencore/project';
const el=(tag,name,text,attrs={})=>{const n=document.createElement(tag);if(name)n.className=name;if(text!=null)n.textContent=text;for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);return n;};
const short=label=>label.replace(/^(\d+)-EDO$/,'$1edo');

/** Returns `paint({pitch,beat})`, which takes the tunings and rhythms of the project as `systems.mjs` lists them. */
export function createTrackUses({host,tracks}){
 const menu=el('div','',null,{popover:'auto',id:'uses-menu',role:'dialog'});document.body.append(menu);
 menu.addEventListener('toggle',e=>{if(e.newState==='closed'){about=null;menu.replaceChildren();delete menu.dataset.voice;}});
 let all={pitch:[],beat:[]},about=null;
 const list=()=>readTracks(host.snapshot().value.tracks);
 const button=id=>document.querySelector(`#track-strip .track-uses[data-track="${CSS.escape(id)}"]`);
 const nameOf=(kind,id)=>{const e=all[kind].find(e=>e.id===id);return e?short(e.label):null;};
 function group(track,kind,field,title){
  const box=el('div','',null,{role:'group','aria-label':title});box.append(el('h3','',title));
  // Without one of its own, a track follows whatever is shown and locked.
  for(const e of [...all[kind],null]){
   const id=e?.id??null,b=el('button','',null,{type:'button','data-use':field+':'+(id??''),'aria-pressed':String((track[field]??null)===id)});
   if(e){const s=el('i');s.style.setProperty('--swatch',e.color);b.append(s);}
   b.append(el('span','',e?short(e.label):'Any'));b.onclick=()=>tracks().use(track.id,field,id);box.append(b);
  }
  return box;
 }
 function fill(){
  const t=list().find(t=>t.id===about);if(!t){menu.hidePopover();return;}
  const at=menu.contains(document.activeElement)?document.activeElement.dataset.use:null,voice=button(t.id)?.closest('.track-channel').dataset.voice;
  if(voice)menu.dataset.voice=voice;else delete menu.dataset.voice;
  const columns=el('div','uses-columns');columns.append(group(t,'pitch','tuning','Tuning'),group(t,'beat','rhythm','Rhythm'));
  menu.setAttribute('aria-label',t.name+' uses');menu.replaceChildren(el('strong','',t.name+' uses'),columns);
  if(at!==null)menu.querySelector(`[data-use="${CSS.escape(at)}"]`)?.focus({preventScroll:true});
 }
 function open(id){
  about=id;fill();menu.showPopover({source:button(id)});
  const r=button(id).getBoundingClientRect();
  menu.style.left=Math.max(4,Math.min(r.left,innerWidth-menu.offsetWidth-4))+'px';
  menu.style.top=Math.max(4,Math.min(r.bottom+3,innerHeight-menu.offsetHeight-4))+'px';
 }
 return next=>{
  all=next;if(!tracks())return;
  for(const t of list()){
   const b=button(t.id);if(!b)continue;
   const tuning=nameOf('pitch',t.tuning),rhythm=nameOf('beat',t.rhythm);
   b.textContent=[tuning??'Any tuning',rhythm].filter(Boolean).join(' · ')+' ▾';
   b.title=`${t.name} uses ${tuning??'any tuning'} and ${rhythm??'any rhythm'}`;b.setAttribute('aria-label',b.title);
   b.onclick=()=>open(t.id);
  }
  if(menu.matches(':popover-open'))fill();
 };
}
