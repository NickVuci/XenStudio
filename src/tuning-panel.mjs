/* eslint-env browser */
// Choosing a tuning: equal, just, MOS or tempered on the left, and beside it a picture of the notes with what can be
// changed. A tap changes the tuning, or adds one, and is heard at once; the next tap takes its place until the panel
// closes. The pictures follow Nick's EDO, JI, MOS and temperament explorers. More has the root, exact values, the scale, the
// colour, files and the full list of references (#tuning-more). In a wide window the panel stands beside the notes and stays
// open while they are edited. Otherwise it lies over them, and a tap elsewhere closes it.
import {
 RATIO_SETS,TEMPERAMENTS,RAIL_TUNING,MAX_RAIL_NOTES,ratioLattice,toggleRatio,horogram,chainCents,findTemperament,temperamentTunings,ownTuning,
 temperamentFromCommas,temperamentFromEqual,commaPump,pumpNotes,
 identifyTuning,tuningErrors,scaleBelow,scaleCounts,usualCount,temperamentValues,sameTemperament,placeNotes,placeCommand,
 JI_PRESETS,NOTE_NAMES,noteToHz,nearestNote,generatorNear,namedScale,centsOf,parsePeriod,tonalStyleKeys,tonalStyleKey,readTracks,trackOf
} from 'xencore/project';
import {hzToPitch} from 'xencore';
import {describeSystem,planNewSystem,planSystem} from './guide-editor.mjs';

const $=id=>document.getElementById(id);
const el=(tag,name,text,attrs={})=>{const n=document.createElement(tag);if(name)n.className=name;if(text!=null)n.textContent=text;for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);return n;};
const svg=(tag,attrs={})=>{const n=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);return n;};
const GROUP='tuning-panel',COMMON=[5,7,10,12,13,15,17,19,22,24,27,31,41,53,72],PERIODS=['2/1','3/1','3/2'],LEAST=20;
const wide=globalThis.matchMedia?.('(min-width:1001px)');
// The temperaments to choose from. Pythagorean is a chain of pure fifths that makes nothing alike, so it is in no catalogue.
const PYTHAGOREAN=Object.freeze({key:'pythagorean',name:'Pythagorean',fullName:'Pythagorean',commas:[],primes:[2,3],periods:1,scales:null}),
 FIFTH=Object.freeze({id:'3/2',group:'pure',label:'3/2',title:'Pure 3/2',period:'2/1',generator:'3/2',divisions:null});
const FIRST=[...TEMPERAMENTS.filter(t=>t.first),PYTHAGOREAN],kindOf=id=>findTemperament(id)??PYTHAGOREAN,tuningsOf=t=>t===PYTHAGOREAN?[FIFTH]:temperamentTunings(t.key);
/** A temperament as it is first chosen: Miracle in 72-EDO, where it is written, and the others at their best. */
function begin(id){const t=kindOf(id),all=tuningsOf(t),tuning=all.find(x=>x.id===(t.name==='Miracle'?'72-edo':'cwe'))??all[0];return {id,tuning,count:t===PYTHAGOREAN?12:usualCount(id),down:null};}
const GROUPS=[['best','Best'],['equal','Equal'],['pure','Pure']];
const size=text=>centsOf(parsePeriod(text)),inCents=c=>'2^('+Math.round(c*10)+'/12000)',tenth=c=>Math.round(c*10)/10;

export function createTuningPanel({host,progression,tuning,sound,commit,edit,undo,settings,replay,closeSheet,status,onChange,onClose}){
 let panel=null,target=null,adding=false,added=null,tried=null,busy=false,kind='equal',more=false,follow=true,all=false,choosing=false,comma=null,turn={text:'',prime:5,say:''},typed={id:null,commas:[]};
 // What each kind was last set to. The tuning that the panel opens on is read into it.
 const set={equal:{n:12,period:'2/1'},just:{ratios:RATIO_SETS[0].ratios,period:'2/1'},mos:{generator:generatorNear(697,'2/1'),count:7,down:0,period:'2/1'},temperament:begin('septimal')};
 const project=()=>host.snapshot().value.project,references=()=>project().context?.collection.references??[],reference=id=>references().find(r=>r.id===id)??null;
 const main=()=>reference(tonalStyleKeys(project().context)[0]);

 // ---- The tuning that the panel shows ---------------------------------------
 function values(){
  if(kind==='equal')return {family:'equal',divisions:set.equal.n,period:set.equal.period};
  if(kind==='just')return {family:'just',ratios:set.just.ratios.join(' '),period:set.just.period,preset:'custom'};
  if(kind==='mos')return {family:'temperament',...set.mos,preset:'custom',mappingKey:''};
  // A piece that begins its scale elsewhere in the chain keeps that until its size is changed.
  const {id,tuning,count,down}=set.temperament;if(id==='pythagorean')return {family:'temperament',generator:tuning.generator,count,down:down??Math.min(3,count-1),period:tuning.period,preset:id,mappingKey:''};
  return temperamentValues(id,tuning,count,down??scaleBelow(id,count));
 }
 function cents(){
  const v=values(),period=size(v.period);
  if(v.family==='equal')return Array.from({length:v.divisions},(_,i)=>i*period/v.divisions);
  return v.family==='just'?set.just.ratios.map(size0):chainCents(v.generator,v.period,v.count,v.down);
 }
 const size0=ratio=>ratio==='1/1'?0:size(ratio);
 function shownBy(ref){
  if(!ref?.period||Math.abs(centsOf(ref.period)-size(values().period))>.01)return false;
  const there=ref.members.map(m=>centsOf(m.interval)).sort((a,b)=>a-b),here=cents();
  return there.length===here.length&&there.every((c,i)=>Math.abs(c-here[i])<.01);
 }
 const current=()=>reference(adding?added:target);
 // The same notes as a plain chain are not yet the temperament, which knows what its intervals are.
 const isSet=()=>shownBy(current())&&(kind!=='temperament'||(describeSystem(current())?.mappingKey??'')===values().mappingKey);
 function read(ref){
  const now=describeSystem(ref);if(!now)return;
  if(now.family==='equal'){kind='equal';set.equal={n:now.divisions,period:now.period};}
  else if(now.family==='just'){kind='just';const ratios=now.ratios.split(' ');if(ratios.every(r=>/^\d+\/\d+$/.test(r)))set.just={ratios,period:now.period};}
  else if(now.family==='temperament'&&now.generator){
   const pure=now.period==='2/1'&&now.preset==='pythagorean'&&!now.mappingKey;
   if(pure||findTemperament(now.mappingKey)){kind='temperament';set.temperament={id:pure?'pythagorean':now.mappingKey,tuning:pure?FIFTH:identifyTuning(now.mappingKey,now.period,now.generator),count:now.count,down:now.down};}
   else{kind='mos';set.mos={generator:now.generator,count:now.count,down:now.down,period:now.period};}
  }else kind='mos';
 }

 // ---- Choosing it -------------------------------------------------------------
 const lockedTo=id=>host.snapshot().settings.pitchTargets.filter(p=>tonalStyleKey(p.referenceId,project().context)===id);
 /** Do something while notes snap to these lines alone. */
 function snapping(lines,go){
  const {pitchTargets,snapSource}=host.snapshot().settings;host.configure({pitchTargets:lines,snapSource:'tonal'});
  try{return go();}finally{host.configure({pitchTargets,snapSource});}
 }
 const lines=ref=>ref.members.map(m=>({referenceId:ref.id,memberId:m.id}));
 /** Notes that go along when this tuning changes: those on its lines, on the tracks that use it. With the lock off, none. */
 function notesOn(ref){
  const {value,settings:s,realized}=host.snapshot(),tracks=readTracks(value.tracks),locked=lockedTo(ref.id).length>0;
  if(s.snapSource!=='tonal')return [];
  // A track can be on the scale of the main tuning, as those of the Miracle pages are.
  const uses=e=>{const own=trackOf(tracks,e.id).tuning;return own?tonalStyleKey(own,project().context)===ref.id:locked;};
  return snapping(lines(ref),()=>realized.events.filter(e=>uses(e)&&e.pitchCurve.every(k=>{try{return Math.abs(host.snap(k.pitch).pitch-k.pitch)<.1;}catch{return false;}})).map(e=>e.id));
 }
 // The main tuning is the Tuning panel's, which carries its scale along.
 const change=label=>tuning.change({tuning:values(),label},'preserve');
 function take(){
  busy=true;
  try{
   if(tried?.revision===host.snapshot().revision){undo();settings(tried.settings);}
   const {settings:s}=host.snapshot(),before={pitchVisible:s.pitchVisible,pitchTargets:s.pitchTargets,snapSource:s.snapSource},from=host.snapshot().revision;tried=null;
   let id=target;
   if(adding){
    id=references().find(shownBy)?.id;
    if(!id&&!main()){id=RAIL_TUNING;change('Add tuning');}
    else if(!id){const made=planNewSystem(project().context,values(),main());id=made.id;commit(made.plan,id,false);}
    added=id;
   }else if(!isSet()){
    // In another tuning of the same temperament each note is what it was, and otherwise it goes to the nearest line.
   const old=reference(id),ids=notesOn(old),places=placeNotes(host.snapshot().value,old,ids),label=()=>'Change tuning to '+describeSystem(reference(id)).label.replace('-EDO','edo');
    if(id===RAIL_TUNING)change('Change tuning');else commit(planSystem(project(),old,{mappingKey:'',...values()},'preserve').plan,id,true);
    const now=reference(id),locked=lockedTo(id);
   if(now!==old&&places.length&&sameTemperament(old,now))edit(host.prepare(placeCommand(places,now)),label(),{join:true});
   else if(now!==old&&ids.length)snapping(locked.length?locked:lines(now),()=>edit(host.prepare({kind:'retune-knots',ids,detach:true}),label(),{join:true}));
   }
   if(host.snapshot().revision!==from)tried={revision:host.snapshot().revision,settings:before};
   void hear(!adding&&reference(id)===main());
  }catch(e){status(e.message,true);}
  busy=false;paint();onChange();
 }

 // ---- Under More ------------------------------------------------------------------
 /** The tuning that More is about: the open one, or the one that was just added. */
 const subject=()=>adding?added:target;
 /** Change some of its values and leave the others. */
 function amend(patch){
  const id=subject();busy=true;tried=null;settle();
  try{
   const mode=follow?'follow':'preserve';
   if(id!==RAIL_TUNING)commit(planSystem(project(),reference(id),patch,mode).plan,id,true);
   else if(patch.rootHz)tuning.change(patch,mode);
   else{const now=describeSystem(reference(id));tuning.change({tuning:{...now,...patch},label:'Change tuning'},mode);}
   if(!patch.rootHz)read(reference(id));
  }catch(e){status(e.message,true);}
  busy=false;paint();onChange();
 }
 /** A tuning that was just added and then worked with is there to stay: from here the panel changes it and adds no other. */
 function settle(){if(adding&&reference(added)){target=added;adding=false;added=null;panel.setAttribute('aria-label','Tuning');$('studio-add').removeAttribute('data-card');}}
 function own(){
  const id=subject(),ref=reference(id),now=describeSystem(ref);if(!ref)return [];
  if(!now)return [el('p','note','This tuning has a list of its own. Tonal references, below, has its notes and its root.')];
  const row=(label,...parts)=>{const r=el('div','row');r.append(el('span','',label),...parts);return r;};
  const step=(label,shown,by)=>{const s=el('div','step');s.append(button('−',label+' down',()=>by(-1)),el('output','',shown),button('+',label+' up',()=>by(1)));return s;};
  const {bindings}=project().context,rootId=bindings.find(b=>b.referenceId===id).rootId,shared=id!==RAIL_TUNING&&bindings.filter(b=>b.rootId===rootId).length>1;
  const hz=ref.rootHz,{note,octave}=nearestNote(hz),rows=[];
  if(shared)rows.push(row('Root, shared with another tuning',el('output','',NOTE_NAMES[note]+octave+' · '+Number(hz.toFixed(2))+' Hz')));
  else{
   const toNote=n=>amend({rootHz:noteToHz(((n%12)+12)%12,Math.floor(n/12))});
   rows.push(row('Root note',step('Root note',NOTE_NAMES[note],by=>toNote(note+12*octave+by))),row('Octave',step('Root octave',String(octave),by=>amend({rootHz:hz*2**by}))),
    row('Hz',field(String(Number(hz.toFixed(3))),'Root frequency in Hz',text=>{const n=Number(text);if(!(n>=15&&n<=16000))throw Error('Root must be between 15 and 16000 Hz.');amend({rootHz:n});},{inputmode:'decimal'})));
  }
  const exact=(label,name,values)=>row(label,field(String(now[name]??''),label,text=>{if(text&&text!==String(now[name]))amend(values(text));}));
  const whole=(name,least)=>text=>{const n=Number(text);if(!Number.isInteger(n)||n<least||n>MAX_RAIL_NOTES)throw Error('Enter a whole number from '+least+' to '+MAX_RAIL_NOTES+'.');return {[name]:n,preset:'custom'};};
  if(now.family==='just'){
   const list=el('select','',null,{'aria-label':'Set of ratios'}),known=JI_PRESETS.find(p=>p.id===now.preset);
   list.append(...(known?[]:[new Option('Your own','')]),...JI_PRESETS.map(p=>new Option(p.label,p.id)));list.value=known?.id??'';
   list.onchange=()=>{const p=JI_PRESETS.find(p=>p.id===list.value);if(p)amend({ratios:p.ratios,period:p.period??'2/1',preset:p.id});};
   rows.push(row('Set',list),exact('Ratios','ratios',ratios=>({ratios,preset:'custom'})),exact('Period','period',period=>{parsePeriod(period);return {period};}));
  }
  if(now.family==='temperament')rows.push(exact('Exact generator','generator',generator=>({generator,mappingKey:'',preset:'custom'})),
   exact('Notes','count',whole('count',1)),exact('Below the root','down',whole('down',0)),exact('Period','period',period=>{parsePeriod(period);return {period,mappingKey:'',preset:'custom'};}));
  const move=el('button','switch','Notes move with the tuning',{type:'button',role:'switch','aria-checked':String(follow)});move.onclick=()=>{follow=!follow;paint();};rows.push(move);
  return rows;
 }
 const store=()=>{if($('tuning-more').parentElement!==$('tuning-store'))$('tuning-store').append($('tuning-more'));};

 // ---- Hearing it ----------------------------------------------------------------
 let heard=0;
 /** The song itself when its tuning has changed, and otherwise the scale with a chord. */
 async function hear(song){
  const turn=++heard;sound.audio.cancelGroup(GROUP);sound.stopPlayback();
  try{await sound.unlock();}catch(e){status('Audio: '+e.message,true);return;}
  if(!panel||turn!==heard)return;
  if(song&&host.snapshot().realized.events.length){replay();return;}
  const period=size(values().period),notes=[...cents(),period],each=Math.min(.16,2/notes.length),start=sound.audio.currentTime()+.06,root=(current()??main())?.rootHz??220,voices=[];
  const note=(c,from,length,gain)=>voices.push({voiceId:GROUP+voices.length,onsetAudioSeconds:start+from,releaseAudioSeconds:start+from+length,frequencyHz:root*2**(c/1200),gain});
  const nearest=to=>notes.reduce((a,b)=>Math.abs(b-to)<Math.abs(a-to)?b:a);
  notes.forEach((c,i)=>note(c,i*each,each*.9,.1));for(const c of new Set([0,nearest(size('5/4')),nearest(size('3/2'))]))note(c,notes.length*each+.08,1.3,.09);
  sound.audio.scheduleFrequencyVoices(voices,{groupId:GROUP});
 }

 // ---- Commas --------------------------------------------------------------------
 const ROUNDS=3;
 /** Three rounds of a comma's pump, kept just or in the tuning at hand. `mark` is told which chord sounds, and null at the end. */
 async function playPump(pump,just,mark){
  const now=++heard;sound.audio.cancelGroup(GROUP);sound.stopPlayback();try{await sound.unlock();}catch(e){status('Audio: '+e.message,true);return;}
  if(!panel||now!==heard)return;
  const each=.72,start=sound.audio.currentTime()+.08,root=(current()??main())?.rootHz??220,notes=pumpNotes(pump,{rounds:ROUNDS,tuning:just?null:sizes()}),end=Math.max(...notes.map(n=>n.onset));
  sound.audio.scheduleFrequencyVoices(notes.map((n,i)=>({voiceId:GROUP+i,onsetAudioSeconds:start+n.onset*each,releaseAudioSeconds:start+(n.onset+(n.onset===end?2:.94))*each,frequencyHz:root*2**(n.cents/1200),gain:.075})),{groupId:GROUP});
  for(let i=0;i<=end+1;i++)setTimeout(()=>{if(panel&&now===heard)mark(i>end?null:i);},80+i*each*1000);
 }
 const sizes=()=>{const v=values();return {period:size(v.period),generator:size(v.generator)};};
 /** How far the roots are from the tuning's own, chord after chord: a stair that goes on when the chords are kept just, and a level line when they are tempered. */
 function drift(pump){
  const s=svg('svg',{class:'drift',viewBox:'0 0 280 96',role:'img','aria-label':'Kept just, three rounds end '+Math.abs(pump.drift*ROUNDS).toFixed(1)+' cents '+(pump.drift<0?'lower':'higher')+'. Tempered, they end where they began.'}),{period,generator}=sizes(),moves=pump.steps.length-1;
  const off=Array.from({length:ROUNDS*moves+1},(_,i)=>{const r=Math.min(ROUNDS-1,Math.floor(i/moves)),step=pump.steps[i-r*moves],[n]=step.notes;return n.just+r*pump.drift-n.place*generator-n.periods*period;});
  const low=Math.min(0,...off),high=Math.max(0,...off),x=i=>8+264*i/(off.length-1),y=c=>10+76*(high-c)/(high-low||1);
  for(let r=0;r<=ROUNDS;r++)s.append(svg('line',{class:'round',x1:x(r*moves),x2:x(r*moves),y1:4,y2:92}));
  s.append(svg('line',{class:'level',x1:x(0),x2:x(off.length-1),y1:y(0),y2:y(0)}),svg('polyline',{class:'stair',points:off.map((c,i)=>x(i).toFixed(1)+','+y(c).toFixed(1)).join(' ')}));
  const dots=off.map((c,i)=>[svg('circle',{class:'even',cx:x(i),cy:y(0),r:3}),svg('circle',{class:'just',cx:x(i),cy:y(c),r:3})]);s.append(...dots.flat());
  return {picture:s,mark:(i,just)=>dots.forEach((pair,n)=>pair.forEach((dot,k)=>dot.classList.toggle('on',n===i&&!!k===just)))};
 }
 /** The commas of the temperament at hand, and those it was made from: these may follow from simpler ones. */
 const commasOf=t=>[...new Set([...t.commas,...typed.id===set.temperament.id?typed.commas:[]])];
 /** One comma of the temperament at hand, with its pump to hear and to put on the roll. */
 function commaSide(){
  const s=set.temperament,t=kindOf(s.id),back=button('','Back to '+t.name,()=>{comma=null;heard++;sound.audio.cancelGroup(GROUP);paint();});back.className='which';back.append(el('i','','‹',{'aria-hidden':'true'}),el('b','',t.name));
  const pump=commaPump(s.id,comma),title=el('p','errors');title.append(el('b','',comma),el('span','',size0(comma).toFixed(2)+'¢'));
  if(!pump)return [back,title,el('p','head','Its chords would take too long a way round to play.')];
  const {picture,mark}=drift(pump),row=el('div','pump',null,{role:'list','aria-label':'Chords'}),chips=pump.steps.map(x=>{const c=el('span','',null,{role:'listitem'});c.append(el('b','',x.root),el('small','',x.chord));return c;});row.append(...chips);
  const moves=pump.steps.length-1,say=el('p','head','Each time round, kept just, it ends '+Math.abs(pump.drift).toFixed(1)+'¢ '+(pump.drift<0?'lower':'higher')+'. In '+t.name+' it comes home.');
  const plays=[['Just',true],['Tempered',false]].map(([label,just])=>{const b=button('▶ '+label,'Play it '+label.toLowerCase(),()=>{for(const p of plays)p.setAttribute('aria-pressed',String(p===b));void playPump(pump,just,i=>{mark(i,just);chips.forEach((c,n)=>c.classList.toggle('on',i!==null&&n===(i===ROUNDS*moves?moves:i%moves)));if(i===null)b.setAttribute('aria-pressed','false');});},false);return b;});
  const add=[['Add just',true],['Add tempered',false]].map(([label,just])=>button(label,label+' to the piano roll',()=>addPump(pump,just)));
  return [back,title,picture,say,row,grid(2,[...plays,...add])];
 }
 /** Two rounds on the roll, from the playhead. The tempered ones are tied to their places, so that they go along to other tunings. */
 function addPump(pump,just){
  try{
   heard++;sound.audio.cancelGroup(GROUP);const ref=current()??main(),root=hzToPitch(ref.rootHz),notes=pumpNotes(pump,{rounds:2,tuning:just?null:sizes()}),label='Add the '+pump.comma+' pump, '+(just?'just':'tempered');
   const ids=progression(notes.map(n=>({onset:n.onset,length:n.length,pitch:root+n.cents})),label);if(!ids.length)return;
   if(!just)edit(host.prepare(placeCommand(notes.map((n,i)=>({id:ids[i],places:[{place:n.place,periods:n.periods}],root:null})),ref)),label,{join:true});
  }catch(e){status(e.message,true);}
 }
 /** Commas, or two equal divisions, of one's own. */
 function yours(){
  const choose=key=>{turn={...turn,text:'',say:'',more:null};set.temperament=begin(key);choosing=false;take();};
  const make=text=>{
   turn={...turn,text,say:'',more:null};if(!text)return;const pair=/^(\d+)\s*(?:&|and|\+)\s*(\d+)$/.exec(text);
   if(pair){choose(temperamentFromEqual(Number(pair[1]),Number(pair[2]),turn.prime));return;}
   const made=temperamentFromCommas(text);if(made.kind==='temperament'){typed={id:made.key,commas:text.match(/\d+\s*[/:]\s*\d+/g).map(c=>c.split(/[/:]/).map(Number).sort((a,b)=>b-a).join('/'))};choose(made.key);return;}
   if(made.kind==='equal'){turn.say='Together these leave only '+made.divisions+'-EDO.';turn.more=[[made.divisions+'-EDO',()=>{kind='equal';set.equal={n:made.divisions,period:'2/1'};turn={...turn,text:'',say:'',more:null};take();}]].filter(()=>made.divisions>1);return;}
   turn.say=made.missing===1?'One more comma makes a temperament of it:':made.missing+' more commas make a temperament of it. First:';turn.more=made.commas.map(c=>[c,()=>{attempt(text+' '+c);paint();}]);
  };
  const attempt=text=>{try{make(text);}catch(e){turn.say=e.message.replace(/^Temperament: (.)/,(_,c)=>c.toUpperCase());turn.more=null;}};
  const box=field(turn.text,'Your own commas or equal divisions',attempt,{placeholder:'81/80 126/125 or 12 & 19'});box.className='yours';
  // A limit tapped while two divisions are still being written makes them at once, in that limit.
  const limits=el('div','tunings',null,{role:'group','aria-label':'Prime limit for two equal divisions'});limits.append(el('span','','EDO limit'),...[5,7,11,13].map(p=>{const b=button(String(p),p+'-limit',()=>{turn.prime=p;const text=box.value.trim();box.onchange=null;box.blur();if(text.includes('&'))attempt(text);paint();},turn.prime===p);b.onpointerdown=e=>e.preventDefault();return b;}));
  const out=[el('p','head','Your own, from commas or two equal divisions'),box,limits];
  if(turn.say)out.push(el('p','head say',turn.say,{role:'status'}));
  if(turn.more?.length){const row=el('div','tunings');row.append(...turn.more.map(([label,go])=>button(label,null,go)));out.push(row);}
  return out;
 }

 // ---- Pictures --------------------------------------------------------------------
 const at=(c,period,r)=>{const a=2*Math.PI*c/period-Math.PI/2;return [100+r*Math.cos(a),100+r*Math.sin(a)];};
 /** Once around is a period. The lines are the chain of generators that made the notes. */
 function circle(chain=[]){
  const s=svg('svg',{viewBox:'0 0 200 200','aria-hidden':'true'}),notes=cents(),period=size(values().period),r=notes.length>45?2.6:notes.length>26?3.6:5;
  s.append(svg('circle',{class:'ring',cx:100,cy:100,r:88}));
  for(let i=1;i<chain.length;i++){const [x1,y1]=at(chain[i-1],period,88),[x2,y2]=at(chain[i],period,88);s.append(svg('line',{class:'link',x1,y1,x2,y2}));}
  for(const c of notes){const [cx,cy]=at(c,period,88),root=c<.001;s.append(svg('circle',{class:root?'root':'dot',cx,cy,r:root?Math.max(r+1.5,5):r}));}
  return s;
 }
 function rings(list){
  const s=svg('svg',{viewBox:'0 0 200 200',role:'group','aria-label':'Horogram'}),period=size(set.mos.period),hub=13,wide=(98-hub)/list.length;
  list.forEach((ring,i)=>{
   const a=hub+wide*i,b=a+wide,on=ring.count===set.mos.count?' on':'',around=r=>`M100 ${100-r}A${r} ${r} 0 1 1 99.99 ${100-r}Z`;
   const band=svg('path',{class:'band'+on,'fill-rule':'evenodd',d:around(b)+around(a),role:'button','aria-label':ring.label,'aria-pressed':String(!!on)});band.onclick=()=>{Object.assign(set.mos,{count:ring.count,down:0});take();};
   s.append(band,svg('path',{class:'spokes'+on,d:ring.cents.map(c=>'M'+at(c,period,a).map(x=>x.toFixed(2)).join(' ')+'L'+at(c,period,b).map(x=>x.toFixed(2)).join(' ')).join('')}));
  });
  s.append(svg('circle',{class:'hub',cx:100,cy:100,r:hub}));return s;
 }
 /** Tap a ratio to add it or take it out. */
 function lattice(shape){
  const W=300,H=230,{nodes,edges}=shape,xs=nodes.map(n=>n.x),ys=nodes.map(n=>n.y),[x0,x1,y0,y1]=[Math.min(...xs),Math.max(...xs),Math.min(...ys),Math.max(...ys)];
  const scale=Math.min((W-44)/(x1-x0||1),(H-40)/(y1-y0||1),62),place=new Map(nodes.map(n=>[n.ratio,{...n,x:W/2+scale*(n.x-(x0+x1)/2),y:H/2-5-scale*(n.y-(y0+y1)/2)}])),all=[...place.values()];
  const crowded=scale*(edges.some(e=>e.prime>5)?.45:1)<30||nodes.filter(n=>n.chosen).length>16,s=svg('svg',{viewBox:`0 0 ${W} ${H}`,role:'group','aria-label':'Lattice'});
  for(const {from,to} of edges){const a=place.get(from),b=place.get(to);s.append(svg('line',{class:'edge'+(a.chosen&&b.chosen?' on':''),x1:a.x,y1:a.y,x2:b.x,y2:b.y}));}
  const press=n=>{const next=toggleRatio(set.just.ratios,n.ratio);if(next.join()===set.just.ratios.join())return;set.just.ratios=next;take();};
  for(const n of [...all].sort((a,b)=>a.chosen-b.chosen)){
   const dot=svg('circle',{class:'node'+(n.chosen?' on':'')+(n.ratio==='1/1'?' root':''),cx:n.x,cy:n.y,r:n.chosen?crowded?5:7:4,role:'button','aria-label':n.ratio,'aria-pressed':String(n.chosen)});dot.addEventListener('click',e=>{if(!e.isTrusted||e.detail===0){e.stopPropagation();press(n);}});s.append(dot);
  }
  // The simplest ratios are named first, and a name that would cover another is left out.
  const taken=[],simple=n=>n.ratio.split('/').reduce((a,b)=>a*b,1);
  for(const n of [...all].sort((a,b)=>b.chosen-a.chosen||simple(a)-simple(b))){
   if(!n.chosen&&crowded)continue;
   const half=n.ratio.length*3.2+1,y=n.y+(n.chosen?crowded?14:17:13);if(taken.some(t=>Math.abs(t.x-n.x)<t.half+half&&Math.abs(t.y-y)<11))continue;
   taken.push({x:n.x,y,half});const name=svg('text',{x:n.x,y,class:n.chosen?'on':''});name.textContent=n.ratio;s.append(name);
  }
  // The dots are smaller than a finger: the nearest one is meant.
  s.addEventListener('click',e=>{
   const box=s.getBoundingClientRect(),z=Math.max(W/box.width,H/box.height),x=(e.clientX-box.left-(box.width-W/z)/2)*z,y=(e.clientY-box.top-(box.height-H/z)/2)*z;
   const near=all.map(n=>({n,d:Math.hypot(n.x-x,n.y-y)})).sort((a,b)=>a.d-b.d)[0];if(near.d<24)press(near.n);
  });
  return s;
 }

 // ---- The panel ---------------------------------------------------------------------
 const button=(text,label,go,pressed)=>{const b=el('button','',text,{type:'button'});if(label)b.setAttribute('aria-label',label);if(pressed!==undefined)b.setAttribute('aria-pressed',String(pressed));b.onclick=go;return b;};
 const grid=(columns,list)=>{const g=el('div','grid');g.style.setProperty('--n',columns);g.append(...list);return g;};
 /** A picture with less and more beside it, and what there is of it in the middle. */
 function dial(picture,middle,what,less,more){const d=el('div','dial'),p=el('div','picture');p.append(picture,...middle);d.append(button('−','Fewer '+what,less),p,button('+','More '+what,more));return d;}
 function field(value,label,done,attrs={}){
  const i=el('input','',null,{type:'text',enterkeyhint:'done',autocomplete:'off',spellcheck:'false','aria-label':label,...attrs});i.value=value;
  i.onfocus=()=>i.select();i.onkeydown=e=>{if(e.key==='Enter')i.blur();};
  i.onchange=()=>{try{done(i.value.trim());}catch(e){status(e.message,true);}setTimeout(paint);};return i;
 }
 /** Another generator or period keeps the number of notes, or the nearest that is a MOS. */
 function aim(c){
  const s=set.mos;s.generator=generatorNear(Math.max(LEAST,Math.min(size(s.period)-LEAST,c)),s.period);s.down=0;
  s.count=horogram(s.generator,s.period).reduce((a,b)=>Math.abs(b.count-s.count)<Math.abs(a.count-s.count)?b:a).count;
 }
 function periods(of){
  const box=el('div','period'),other=PERIODS.includes(of.period)?'':of.period,go=period=>{of.period=period;if(of===set.mos)aim(size(of.generator));take();};
  box.append(el('span','','Period'),...PERIODS.map(p=>button(p,'Period '+p,()=>go(p),of.period===p)));
  // A ratio, or a number of cents.
  const own=field(other.includes('^')?tenth(size(other))+'¢':other,'Other period',text=>{const t=text.replace(/\s*(¢|cents?)$/,'');if(!t)return;const p=/^\d+(\.\d+)?$/.test(t)&&Number(t)>LEAST?inCents(Number(t)):t;parsePeriod(p);go(p);},{placeholder:'Other'});
  own.classList.toggle('on',!!other);box.append(own);return box;
 }
 const SIDES={
  equal(){
   const s=set.equal,go=n=>{s.n=Math.max(1,Math.min(MAX_RAIL_NOTES,n));take();},is=isSet(),middle=el('div','middle');
   middle.append(field(String(s.n),'Number of steps',text=>{const n=Number(text);if(Number.isInteger(n)&&n>0)go(n);},{inputmode:'numeric'}),el('small','',s.period==='2/1'?'edo':'equal'));
   return [dial(circle(),[middle],'steps',()=>go(s.n-1),()=>go(s.n+1)),grid(5,COMMON.map(n=>button(n,n+' equal',()=>go(n),is&&s.n===n))),periods(s)];
  },
  just(){
   const s=set.just,shape=s.period==='2/1'?ratioLattice(s.ratios):null,is=isSet(),count=el('div','middle');count.append(el('b','',s.ratios.length),el('small','','ratios'));
   const plain=()=>{const p=el('div','picture');p.append(circle(),count);return p;};   // more than the lattice can show
   return [shape?lattice(shape):plain(),grid(2,RATIO_SETS.map(({label,ratios})=>button(label,label,()=>{set.just={ratios,period:'2/1'};take();},is&&s.period==='2/1'&&ratios.join()===s.ratios.join())))];
  },
  mos(){
   const s=set.mos,period=size(s.period),list=()=>horogram(s.generator,s.period),picture=el('div','rings'),name=el('p'),out=el('output'),range=el('input','',null,{type:'range',min:LEAST,max:Math.floor(period-LEAST),step:1,'aria-label':'Generator'});
   const draw=()=>{const all=list();picture.replaceChildren(rings(all));name.textContent=all.find(r=>r.count===s.count)?.label??s.count+' notes';out.textContent=tenth(size(s.generator))+'¢';};
   const step=by=>{const counts=list().map(r=>r.count),next=by>0?counts.find(n=>n>s.count):counts.findLast(n=>n<s.count);if(next){s.count=next;s.down=0;take();}};
   range.value=size(s.generator);range.oninput=()=>{aim(Number(range.value));draw();};range.onchange=()=>take();draw();
   const said=el('div','said'),slide=el('div','slide');said.append(name,out);
   slide.append(button('−','Smaller generator',()=>{aim(size(s.generator)-1);take();}),range,button('+','Larger generator',()=>{aim(size(s.generator)+1);take();}));
   return [dial(picture,[],'notes',()=>step(-1),()=>step(1)),said,slide,periods(s)];
  },
  temperament(){
   const s=set.temperament,t=kindOf(s.id),v=values(),sizes=t===PYTHAGOREAN?horogram('3/2','2/1',{rings:12,notes:53}).map(r=>r.count).filter(n=>n>4):scaleCounts(s.id,s.tuning),is=isSet(),middle=el('div','middle');
   const pitches=new Set(cents().map(c=>c.toFixed(3))).size*t.periods,notes=s.count*t.periods,go=count=>{if(count){s.count=count;s.down=null;take();}},choose=tuning=>{s.tuning=tuning;take();},line=(label,name,list)=>{const r=el('div','tunings',null,{role:'group','aria-label':name});r.append(el('span','',label),...list);return r;};
   middle.append(el('b','',notes),el('small','',pitches<notes?pitches+' pitches':(t.scales?namedScale(t,s.count)?.name.replace(/\[.*/,''):null)??'notes'));
   const named=t.scales?[line('Scale','Scales',t.scales.map(x=>button(x.name.replace(/^.*\[(\d+)\]$/,'$1'),x.name,()=>go(x.count),is&&s.count===x.count)))]:[];
   const chain=Array.from({length:s.count},(_,i)=>(i-v.down)*size(v.generator));
   // How far its simplest intervals are from just, for the tuning at hand.
   const errors=el('p','errors');errors.append(el('b','',size(v.generator).toFixed(2)+'¢'),...(t===PYTHAGOREAN?[]:tuningErrors(s.id,s.tuning)).map(e=>{const c=Math.round(e.cents*10)/10;return el('span','',e.ratio+' '+(c>0?'+':c<0?'−':'')+Math.abs(c).toFixed(1));}));
   const rows=[];
   if(t!==PYTHAGOREAN){
    for(const [group,label] of GROUPS){
     const list=tuningsOf(t).filter(x=>x.group===group);if(!list.length)continue;
     const row=line(label,label+' tunings',list.map(x=>{const b=button(x.label,x.title,()=>choose(x),is&&s.tuning.id===x.id);b.title=x.title;return b;}));
     if(group==='pure'){const own=field(s.tuning.id==='own'?String(Math.round(s.tuning.cents*1e4)/1e4):'','Your own generator in cents',text=>{const n=Number(text.replace(/\s*¢$/,''));if(text){if(!Number.isFinite(n))throw Error('Enter a number of cents.');choose(ownTuning(s.id,n));}},{inputmode:'decimal',placeholder:'Own ¢'});own.classList.toggle('on',is&&s.tuning.id==='own');row.append(own);}
     rows.push(row);
    }
   }
   const list=all?[...TEMPERAMENTS,PYTHAGOREAN]:FIRST,pick=(q,name)=>{const b=button(name,null,()=>{set.temperament=begin(q.key);choosing=false;take();},is&&(q.key===s.id||!all&&q.name===t.name));b.title=q.fullName+(q.commas.length?' tempers out '+q.commas.join(', '):'');return b;};
   const picks=grid(all?2:3,list.map(q=>pick(q,all?q.fullName:q.name)));picks.classList.add('temperaments');
   // The temperaments fold away behind the chosen one, so that its tunings and scales are at hand.
   const open=choosing||!is,which=button('',open?'Keep this temperament':'Change temperament',()=>{choosing=!open;paint();});which.className='which';which.setAttribute('aria-expanded',String(open));which.append(el('b','',t.name),el('small','',t.own?t.primes.join('.'):t.fullName===t.name?'':(/\((.*)\)/.exec(t.fullName)?.[1]??'')),el('i','',open&&is?'▴':'▾',{'aria-hidden':'true'}));
   if(open)return [...is?[which]:[],picks,button(all?'Fewer temperaments':'All '+TEMPERAMENTS.length+' temperaments',null,()=>{all=!all;paint();}),...yours()];
   const own=commasOf(t);if(comma&&own.includes(comma))return commaSide();
   const commas=own.length?[line('Comma'+(own.length>1?'s':''),'Commas',own.map(c=>{const b=button(c,'Hear '+c,()=>{comma=c;paint();});b.title=c+', '+size0(c).toFixed(1)+'¢';return b;}))]:[];
   return [which,...commas,dial(circle(chain),[middle],'notes',()=>go(sizes.findLast(n=>n<s.count)),()=>go(sizes.find(n=>n>s.count))),...named,errors,...rows];
  }
 };
 const KINDS=[['equal','Equal'],['just','Just'],['mos','MOS'],['temperament','Tempered']];
 function paint(){
  const typing=document.activeElement,box=$('tuning-more');if(!panel||panel.contains(typing)&&!box.contains(typing)&&typing.type==='text')return;
  const shown=more?'more':kind,label=n=>n.getAttribute('aria-label')??n.textContent,key=panel.contains(typing)&&!box.contains(typing)?label(typing):null,old=panel.querySelector('.side'),scroll=old?.dataset.kind===shown?old.scrollTop:0;
  const rail=el('div','rail'),tabs=el('div','kinds',null,{role:'tablist','aria-label':'Kinds of tuning'}),side=el('div','side',null,{'data-kind':shown});
  for(const [id,text] of KINDS){const b=el('button','',text,{type:'button',role:'tab','aria-selected':String(!more&&id===kind)});b.onclick=()=>{kind=id;more=false;choosing=false;comma=null;paint();};tabs.append(b);}
  const rest=button('More','Root, scale and more',()=>{more=true;paint();},more),done=button('Done','Done',close);done.className='done';rail.append(tabs,rest,done);
  if(more){
   const id=subject();box.dataset.main=String(id===RAIL_TUNING);box.dataset.any=String(!!id);
   // What is already there stays, with whatever is open or being filled in.
   if(old?.dataset.kind==='more'){old.querySelector('.own').replaceChildren(...own());panel.querySelector('.rail').replaceWith(rail);}
   else{const mine=el('div','own');mine.append(...own());side.append(mine,box);panel.replaceChildren(rail,side);}
  }else{store();side.append(...SIDES[kind]());panel.replaceChildren(rail,side);side.scrollTop=scroll;}
  for(const chip of $('pitch-list').children)chip.toggleAttribute('data-card',!adding&&chip.dataset.id===target);
  if(key)[...panel.querySelectorAll('button,input')].find(n=>label(n)===key)?.focus({preventScroll:true});
 }
 const docked=()=>!!wide?.matches;
 function place(){
  const home=docked()?document.querySelector('.canvas-layout'):document.querySelector('main');if(panel.parentElement!==home)home.append(panel);
  panel.toggleAttribute('data-docked',docked());panel.style.top=panel.style.height='';if(docked())return;
  const top=$('pitch-list').getBoundingClientRect().bottom+2,room=document.querySelector('.roll-controls').getBoundingClientRect().top-top-6;
  panel.style.top=top+'px';panel.style.height=(room>540?468:room)+'px';
 }
 /** Whether the pictures can show this tuning. What they can't has only More, until another is chosen. */
 const adjustable=id=>{const now=describeSystem(reference(id));return !!now&&!!reference(id).period&&now.family!=='division';};
 function open(id,{focus=false}={}){
  if(!focus||!docked())closeSheet();   // T leaves the rhythm panel open where there is room for both
  target=id;adding=!id;added=null;tried=null;more=false;choosing=false;comma=null;follow=true;if(id){read(reference(id));more=!adjustable(id);}
  panel=el('section',null,null,{id:'tuning-panel',role:'dialog','aria-label':id?'Tuning':'Add tuning'});
  $('studio-add').toggleAttribute('data-card',adding);place();paint();onChange();if(focus)panel.querySelector('[aria-selected=true],.rail [aria-pressed=true]')?.focus({preventScroll:true});
 }
 function close(){
  if(!panel)return;const focused=panel.contains(document.activeElement);store();tuning.cancel();heard++;sound.audio.cancelGroup(GROUP);panel.remove();panel=null;tried=null;added=null;target=null;adding=false;for(const n of [$('studio-add'),...$('pitch-list').children])n.removeAttribute('data-card');onChange();onClose();
  if(focused)$('canvas').focus({preventScroll:true});
 }
 // A tap elsewhere closes it, and on the notes that is all it does.
 const spent=new Set(),swallow=e=>{e.stopImmediatePropagation();e.preventDefault();};
 document.addEventListener('pointerdown',e=>{
  if(spent.size){spent.add(e.pointerId);swallow(e);return;}
  if(!panel||docked()||panel.contains(e.target)||e.target.closest('.roll-controls,#play-options,#pitch-list,#studio-add,#add-options'))return;
  if(e.target.closest('#canvas')){spent.add(e.pointerId);swallow(e);}
  close();
 },true);
 for(const type of ['pointermove','pointerup','pointercancel'])document.addEventListener(type,e=>{if(!spent.has(e.pointerId))return;swallow(e);if(type!=='pointermove')spent.delete(e.pointerId);},true);
 document.addEventListener('keydown',e=>{if(panel&&e.key==='Escape'&&(!docked()||panel.contains(e.target)&&!e.target.closest('#tonal-panel'))){swallow(e);close();}},true);
 addEventListener('resize',()=>{if(panel)place();});
 return Object.freeze({
  /** Open it for this tuning, or close it. */
  toggle(id){const same=panel&&!adding&&target===id;close();if(!same)open(id);},
  /** Open it for the first tuning, or to add one, or close it. */
  toggleFirst(){if(panel){close();return;}open(tonalStyleKeys(project().context)[0]??null,{focus:true});},
  add(){const same=panel&&adding;close();if(!same)open(null);},
  close,shows:()=>panel?target:null,isOpen:()=>!!panel,subject:()=>panel?subject():null,docked,
  /** After an edit or undo from elsewhere, show what the tuning is now. */
  sync(){
   if(!panel||busy)return;
   if(adding&&added){if(!reference(added)){added=null;more=false;}else if(tried?.revision!==host.snapshot().revision)settle();}
   if(target&&!reference(target)){close();return;}
   if(target&&!isSet())read(reference(target));paint();
  }
 });
}
