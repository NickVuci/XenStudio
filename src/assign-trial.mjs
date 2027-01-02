/* eslint-env browser */
// Trial for "which tuning and rhythm does what". `a` says each state in words where it is now and puts what a track uses
// on its block. `b` says it in one sentence, which opens a board of everything. `today` leaves the page alone.
import {readTracks} from 'xencore/project';
const $=id=>document.getElementById(id);
const el=(tag,name,text,attrs={})=>{const n=document.createElement(tag);if(name)n.className=name;if(text!=null)n.textContent=text;for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);return n;};
const short=s=>s.replace(/^(\d+)-EDO$/,'$1edo');
const and=a=>a.length<2?a.join(''):a.slice(0,-1).join(', ')+' and '+a.at(-1);

export function createAssignTrial({host,tracks,choose,status}){
 const root=document.documentElement;let mode='today',state={pitch:[],beat:[]},menuFor=null;
 const menu=el('div','',null,{popover:'auto',id:'uses-menu',role:'dialog'}),board=el('div','',null,{popover:'auto',id:'assign-board',role:'dialog','aria-label':'Tunings and rhythms'});
 const line=el('button','',null,{type:'button',id:'assign-line','aria-haspopup':'dialog'});
 $('pitch-list').after(line);document.body.append(menu,board);
 const list=()=>readTracks(host.snapshot().value.tracks);
 // A track without its own follows whatever is shown and locked.
 const use=(t,field,id)=>{tracks().assign(t.id,field,id);};
 const swatch=e=>{const s=el('i','swatch');s.style.setProperty('--swatch',e.color);return s;};
 const voice=(n,t)=>{const v=document.querySelector(`.track-sound[data-track="${t.id}"]`)?.closest('.track-channel')?.dataset.voice;if(v)n.dataset.voice=v;return n;};
 const nameOf=(kind,id)=>{const e=state[kind].find(e=>e.id===id);return e?short(e.label):null;};

 // ---- A ------------------------------------------------------------------
 const word=e=>e.locked?(e.hidden?'Snaps, hidden':'Snaps'):e.hidden?'Off':'Lines only';
 function paintChips(){
  for(const kind of ['pitch','beat'])for(const chip of $(kind+'-list').children){
   const e=state[kind].find(e=>e.id===chip.dataset.id),tag=chip.querySelector('.system-tag');if(!e)continue;
   let s=tag.querySelector('small');if(mode!=='a'){s?.remove();delete chip.dataset.state;continue;}
   if(!s){s=el('small');tag.append(s);}
   s.textContent=word(e);chip.dataset.state=e.locked?'snaps':e.hidden?'off':'lines';
  }
 }
 function paintTracks(){
  for(const t of list()){
   const sound=document.querySelector(`.track-sound[data-track="${t.id}"]`);if(!sound)continue;
   let b=sound.parentNode.querySelector('.track-uses');
   if(mode!=='a'){b?.remove();continue;}
   if(!b){b=el('button','track-uses',null,{type:'button','aria-haspopup':'dialog'});b.onclick=()=>openMenu(t.id,b);sound.after(b);}
   const text=[nameOf('pitch',t.tuning)??'Any tuning',nameOf('beat',t.rhythm)].filter(Boolean).join(' · ');
   b.textContent=text+' ▾';b.title=`${t.name} uses ${nameOf('pitch',t.tuning)??'any tuning'} and ${nameOf('beat',t.rhythm)??'any rhythm'}`;b.setAttribute('aria-label',b.title);
  }
 }
 function fillMenu(){
  const t=list().find(t=>t.id===menuFor);if(!t){menu.hidePopover();return;}
  menu.setAttribute('aria-label',t.name+' uses');
  const col=(kind,field,title,any)=>{
   const c=el('div','',null,{role:'radiogroup','aria-label':title});c.append(el('h3','',title));
   for(const e of [...state[kind],null]){
    const b=el('button','',null,{type:'button',role:'radio','aria-checked':String((t[field]??null)===(e?.id??null))});
    if(e)b.append(swatch(e));b.append(el('span','',e?short(e.label):any));b.onclick=()=>use(t,field,e?.id??null);c.append(b);
   }
   return c;
  };
  const cols=el('div','cols');cols.append(col('pitch','tuning','Tuning','Any'),col('beat','rhythm','Rhythm','Any'));
  menu.replaceChildren(el('strong','',t.name+' uses'),cols);voice(menu,t);
 }
 function openMenu(id,from){menuFor=id;fillMenu();menu.showPopover();place(menu,from);}
 function place(box,from){
  const r=from.getBoundingClientRect();
  box.style.left=Math.max(4,Math.min(r.left,innerWidth-box.offsetWidth-4))+'px';box.style.top=Math.max(4,Math.min(r.bottom+3,innerHeight-box.offsetHeight-4))+'px';
 }

 // ---- B ------------------------------------------------------------------
 function paintLine(){
  line.hidden=mode!=='b';$('pitch-list').hidden=mode==='b';if(mode!=='b')return;
  const t=tracks().active(),all=[...state.pitch,...state.beat],say=f=>and(all.filter(f).map(e=>short(e.label)));
  const top=el('span'),snaps=say(e=>e.locked),shows=say(e=>!e.hidden);
  top.append(el('b','',t.name),snaps?' snaps to '+snaps:' is free, no snapping');
  line.replaceChildren(top,el('small','',shows?'Lines: '+shows:'No lines shown'),el('i','more','▾',{'aria-hidden':'true'}));
 }
 const onOff=(on,label,run)=>{const b=el('button','cell',null,{type:'button',role:'switch','aria-checked':String(on),'aria-label':label});b.append(el('i'));b.onclick=run;return b;};
 function fillBoard(){
  const ts=list(),now=tracks().active(),table=el('table'),head=table.createTHead(),top=head.insertRow(),names=head.insertRow();
  top.append(el('th'));const here=voice(el('th','here',now.name+' now',{colspan:2,scope:'colgroup'}),now),used=el('th','used','Used by',{colspan:ts.length,scope:'colgroup'});top.append(here,used);
  names.append(el('th'),el('th','here','Lines',{scope:'col'}),el('th','here','Snap',{scope:'col'}));
  for(const t of ts){const th=voice(el('th','',null,{scope:'col'}),t),b=el('button','track',t.name,{type:'button','aria-pressed':String(t.id===now.id),title:'Work on '+t.name});b.onclick=()=>tracks().activate(t.id);th.append(b);names.append(th);}
  const body=table.createTBody();
  for(const [kind,field,title] of [['pitch','tuning','Tunings'],['beat','rhythm','Rhythms']]){
   const h=body.insertRow();h.className='kind';h.append(el('th','',title,{colspan:3+ts.length,scope:'rowgroup'}));
   if(!state[kind].length){const r=body.insertRow();r.append(el('td','none','None yet. Use Add.',{colspan:3+ts.length}));}
   for(const e of state[kind]){
    const r=body.insertRow(),n=short(e.label),th=el('th','',null,{scope:'row'}),edit=el('button','name',null,{type:'button',title:'Change '+n});
    edit.append(swatch(e),el('span','',n));edit.onclick=()=>{board.hidePopover();$(kind+'-list').querySelector(`.system-tag[data-id="${CSS.escape(e.id)}"]`).click();};th.append(edit);r.append(th);
    for(const [action,on,label] of [['show',!e.hidden,'Lines of '+n],['snap',e.locked,'Snap to '+n]]){const td=el('td','here');td.append(onOff(on,label,()=>{try{choose(kind,e.id,action,!on);}catch(x){status(x.message,true);}paint();}));r.append(td);}
    for(const t of ts){
     const on=t[field]===e.id,td=voice(el('td'),t),b=el('button','cell dot',null,{type:'button','aria-pressed':String(on),'aria-label':`${t.name} uses ${n}`});
     b.append(el('i'));b.onclick=()=>use(t,field,on?null:e.id);td.append(b);r.append(td);
    }
   }
  }
  const at=board.scrollLeft,focus=document.activeElement?.closest('#assign-board')?document.activeElement.getAttribute('aria-label'):null;
  const done=el('button','done','Done',{type:'button'});done.onclick=()=>board.hidePopover();
  board.replaceChildren(table,done);board.scrollLeft=at;
  if(focus)board.querySelector(`[aria-label="${CSS.escape(focus)}"]`)?.focus({preventScroll:true});
 }
 line.onclick=()=>{fillBoard();board.showPopover();place(board,line);};

 function paint(next){
  if(next)state=next;if(!tracks())return;
  paintChips();paintTracks();paintLine();
  if(menu.matches(':popover-open'))fillMenu();if(board.matches(':popover-open'))fillBoard();
 }
 return {paint,mode:()=>mode,set(m){menu.hidePopover();board.hidePopover();mode=m;root.dataset.assign=m;paint();},
  state:()=>({...structuredClone(state),active:tracks().active().id,tracks:list().map(t=>({id:t.id,tuning:t.tuning??null,rhythm:t.rhythm??null}))})};
}
