/* eslint-env browser */
// The HexBoard beside the piano roll or below it: which keys play the tuning, in a layout that can be changed, and which
// keys play the notes. A real one that is connected does the same with its own keys and lights. What a key plays, the
// layouts, and the choice between several keys for a pitch are XenCore's. A song keeps the layout that is chosen in it. The
// rest is this browser's: where the board stands, and the layout that a new song starts with. Looks are in hex-board.css.
import {hzToPitch,pitchToHz} from 'xencore';
import {HEX_LAYOUT_LIMITS,hexTuning,hexLayouts,sameHexLayout,createHexBoard,createHexLayout,flipHexPlacement,fitHexLayout,bestHexShift,easiestHexShift,hexFingering,describeTuning,guideLabelFor,hexLayoutFor,withHexLayout,readTracks,RAIL_TUNING,RAIL_SCALE} from 'xencore/project';
import {describeSystem} from './guide-editor.mjs';
import {createHexDevice} from './hex-device.mjs';
import {UNIT,el,svg,hexagon,boardPicture,keyName} from './hex-picture.mjs';
import {installHexEditor} from './hex-editor.mjs';
import {hexLights} from './hex-lights.mjs';
import {isPhone} from './phone.mjs';
import {trackVoices} from './tracks-panel.mjs';

// A board stands beside the notes from this width of both, in pixels.
const WIDE=740;
// The roll draws up to 128 lines of a tuning. This many leave room above and below them.
const LINES=120;
const STORE='nv:studio:hexboard';
const icon=path=>{const s=svg('svg',{viewBox:'0 0 24 24',class:'ic','aria-hidden':'true'});s.append(svg('path',{d:path}));return s;};
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));

/** What a layout is, without its name. */
const only=({right,upRight,chain})=>({right,upRight,...(chain===undefined?{}:{chain})});
/** The pitch of a note that stays on one, or null. */
const steady=e=>e.pitchCurve.every(k=>Math.abs(k.pitch-e.pitchCurve[0].pitch)<.01)?e.pitchCurve[0].pitch:null;

/**
 * `track()` is the active track, and `playing()` whether the piece plays. `voice(hz,track)` starts a note of a track, or of
 * that one without its id, or is null while sound is off. `warm()` gets its instrument ready, and `wake()` turns sound on from a tap. `onEdit(label)`
 * follows a change to the song, `onSeek(seconds)` moves the playhead, and `onPlay()` starts or pauses the piece.
 *
 * `onBoard()` says that the tuning, the layout or the way the board lies has changed, and `onKeys(keys,{key,real})` which keys
 * are down once a `key` has just been pressed, on the picture or on a real board. `onPlayed({key,step,down,time})` says each
 * key that goes down or up while there is a cue, with the time in the page's milliseconds. `onTurn(by)` can take the turns of a
 * real board's knob, and then returns true.
 */
export function installHexBoard({roll,host,download,track,playing,voice,warm,wake,status,onEdit,onSeek,onPlay,onBoard=()=>{},onKeys=()=>{},onPlayed=()=>{},onTurn=()=>false}){
 const toggle=document.getElementById('hex-toggle'),check=document.getElementById('hex-check'),panel=document.getElementById('hex-board'),shell=document.getElementById('plot-shell'),area=shell.parentElement;
 let on=false,open=false,beside=true,roomy=false,apart=false,level=true,height=null,brightness=1;
 let session=new WeakMap(); // Advanced maps belong to this session, not the song's quick layout.
 const kept=new Map();   // the layout that was chosen last for each kind of tuning, in any song
 try{
  const old=JSON.parse(localStorage.getItem(STORE)??'{}');
  open=old.on===true;level=old.level!==false;beside=old.beside!==false;brightness=old.brightness>=.05&&old.brightness<=1?old.brightness:1;height=Number.isFinite(old.height)?old.height:null;
  for(const [key,{right,upRight,chain}] of old.layouts??[])if(Number.isSafeInteger(right)&&Number.isSafeInteger(upRight)&&(right||upRight)&&(chain===undefined||Number.isSafeInteger(chain)))kept.set(key,only({right,upRight,chain}));
 }catch{}
 const remember=()=>{try{localStorage.setItem(STORE,JSON.stringify({on,beside,level,height,brightness,layouts:[...kept]}));}catch{}};

 // ---- The parts ---------------------------------------------------------------------------
 const button=(text,label,press,extra={})=>{const b=el('button',{type:'button',...(label?{'aria-label':label,'data-help':label}:{}),...extra},...[text].flat());b.onclick=press;return b;};
 const layouts=el('div',{class:'hex-layouts',role:'group','aria-label':'Layout'}),pick=el('select',{class:'hex-pick','aria-label':'Layout'});
 function stepper(name,label){
  const arrow=svg('svg',{viewBox:'0 0 24 24',class:'ic','aria-hidden':'true'},svg('path',{d:'M4 12h15M13 6l6 6-6 6'})),out=el('output');
  const by=n=>()=>change({...now.layout,[name]:now.layout[name]+n});
  const group=el('div',{class:'hex-step',role:'group','aria-label':label},arrow,button('−','One step less',by(-1)),out,button('+','One step more',by(1)));
  return {group,show(angle){arrow.style.transform='rotate('+(angle*180/Math.PI-(name==='right'?0:60))+'deg)';const n=now.layout[name];out.textContent=(n>0?'+':n<0?'−':'')+Math.abs(n);}};
 }
 const steps=[stepper('right','Steps to the next key in the row'),stepper('upRight','Steps to the next key in the row beside it')];
 // A layout by generators says how far along the chain the next keys are, in the three directions that go up it.
 const along=el('div',{class:'hex-along'});
 function showAlong(angle){
  if(now.advanced){
   for(const s of steps)s.group.hidden=true;
   along.hidden=false;along.replaceChildren(el('small',{},'Edited layout · This session'));return;
  }
  const {right,upRight,chain}=now.layout;along.hidden=chain===undefined;for(const s of steps)s.group.hidden=!along.hidden;if(along.hidden)return;
  along.replaceChildren(...[[right,0],[upRight,60],[upRight-right,120]].map(([n,at])=>n<0?[-n,at+180]:[n,at]).sort((a,b)=>a[0]-b[0]).map(([n,at])=>{
   const arrow=svg('svg',{viewBox:'0 0 24 24',class:'ic','aria-hidden':'true'},svg('path',{d:'M4 12h15M13 6l6 6-6 6'}));arrow.style.transform='rotate('+(angle*180/Math.PI-at)+'deg)';return el('span',{},arrow,'+'+n);
  }),el('small',{},'along the chain'));
 }
 const word=text=>el('span',{},text);
 const flipHorizontal=button([icon('M12 3v18M9 6 3 12l6 6ZM15 6l6 6-6 6Z'),word('Flip H')],
  'Flip horizontally',()=>flip('flipVertical'));
 const flipVertical=button([icon('M3 12h18M6 9l6-6 6 6ZM6 15l6 6 6-6Z'),word('Flip V')],
  'Flip vertically',()=>flip('flipHorizontal'));
 const levels=button([icon('M3 8h12M3 16h12M18 5v14M15 8l3-3 3 3'),word('Level')],'Turn the board so that each key is level with its line on the piano roll',()=>{level=!level;remember();draw();arrange(true);});
 const fit=button([icon('M12 3v18M8 7l4-4 4 4M8 17l4 4 4-4'),word('Fit')],
  'Fit the board to the music',fitMusic);
 const dock=button([icon('M3 5h18v14H3Z'),word('')],'Move the board',()=>stand(beside?'below':'beside'));
 const plug=button([icon('M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0ZM12 17v4'),word('Connect')],'Connect a HexBoard that is plugged in with a USB cable',()=>void connect());
 // A tablet or a phone that has no MIDI can't get it from another browser.
 plug.hidden=!navigator.requestMIDIAccess&&matchMedia('(pointer:coarse)').matches;
 const bright=el('input',{type:'range',min:'5',max:'100','aria-label':'Brightness of the HexBoard’s lights'}),lamp=el('label',{class:'hex-lamp'},'Lights',bright);lamp.hidden=true;
 const back=button([icon('M15 6l-6 6 6 6'),word('Previous')],'Go back to the notes before, and show their keys',()=>walk(-1)),ahead=button([word('Next'),icon('M9 6l6 6-6 6')],'Go to the next notes, and show their keys',()=>walk(1));
 const count=el('span',{class:'hex-count'}),missing=el('span',{class:'hex-missing'}),said=el('p',{class:'hex-said'}),sum=el('p',{class:'hex-sum',role:'status'},missing,count);
 const view=el('div',{class:'hex-view'}),grip=el('div',{class:'hex-grip',role:'separator','aria-orientation':'horizontal','aria-label':'Resize the board',tabindex:'0'});
 const editor=installHexEditor({download,voice,wake,apply:useLayout});
 function editLayout(){
  const {tuning,quick,quickBoard,hz,root,shift,advanced,quickOutside}=now;
  editor({tuning,quick,quickBoard,hz,root,shift,advanced,quarters:quarter(),labelsFor,outside:quickOutside,
   hasWilson:now.layouts.some(l=>l.id==='wilson'),tuningName:describeSystem(now.ref)?.label??now.ref.id});
 }
 const edit=button([icon('M3 6h4m4 0h10M3 12h10m4 0h4M3 18h4m4 0h10M7 4h4v4H7zM13 10h4v4h-4zM7 16h4v4H7z'),word('Layout & export')],
  'Layout & export',editLayout,{class:'hex-edit','aria-haspopup':'dialog','aria-controls':'hex-editor'});
 panel.append(grip,el('div',{class:'hex-choose'},layouts,pick,edit),view,
  el('div',{class:'hex-controls'},el('div',{class:'hex-steps'},...steps.map(s=>s.group),along,lamp),el('div',{class:'hex-buttons'},flipHorizontal,flipVertical,fit,levels,dock,plug)),el('div',{class:'hex-read'},el('div',{class:'hex-walk',role:'group','aria-label':'Notes'},back,ahead),el('div',{class:'hex-tell'},sum,said)));
 pick.onchange=()=>{const l=now.layouts.find(x=>x.id===pick.value);if(l)change(l);};

 // ---- What is on the board ----------------------------------------------------------------
 // `now` is the tuning, its layouts, the one in use and the board it makes, or null when there is no tuning to lay out.
 let now=null,seen=null,stale=false,wanted=false,asked=null;   // `asked` are the keys of a chord that is to be shown
 // While someone practises: the ids of the notes to play `now` and of those that come `next`, and the keys that are `wrong`.
 let cue=null;
 let telling=0;const tellBoard=()=>{telling||=setTimeout(()=>{telling=0;onBoard();});};
 const pitches=()=>host.snapshot().realized.events.map(steady).filter(p=>p!==null);
 /** How many of these pitches are steps of a tuning, wherever they are. */
 function within(ref,hz,list){
  const t=hexTuning(ref),root=hzToPitch(hz??ref.rootHz);if(!t)return 0;
  return list.filter(p=>{const over=(((p-root+.01)%t.period)+t.period)%t.period;return t.cents.some(c=>Math.abs(c+.01-over)<=.01);}).length;
 }
 /** Follow the tuning of the active track, or else the one that most notes are in, or that they are locked to. */
 function read(){
  const {value,settings}=host.snapshot(),context=value.project.context,own=track().tuning;
  if(seen&&seen.context===context&&seen.settings===settings&&seen.own===own&&seen.layouts===value.hexboard)return;
  seen={context,settings,own,layouts:value.hexboard};const refs=context?.collection.references??[],find=id=>refs.find(r=>r.id===(id===RAIL_SCALE?RAIL_TUNING:id));
  const locked=find(settings.pitchTargets[0]?.referenceId)??find(settings.pitchVisible[0]?.referenceId),rest=[...new Set([locked,...refs.filter(r=>r.id!==RAIL_SCALE)])].filter(Boolean);
  const list=pitches(),ref=find(own)??(rest.length>1?rest.map(r=>[r,within(r,settings.trackRootHz,list)]).reduce((a,b)=>b[1]>a[1]?b:a)[0]:rest[0]??null);
  const scale=ref?.id===RAIL_TUNING?refs.find(r=>r.id===RAIL_SCALE)??null:null,hz=settings.trackRootHz??ref?.rootHz;
  const tuning=hexTuning(ref,scale),song=tuning?hexLayoutFor(value.hexboard,ref.id,tuning.size):null;
  if(now&&now.ref===ref&&now.scale===scale&&now.hz===hz&&JSON.stringify(now.song)===JSON.stringify(song)){now.context=context;return;}
  const usual=now?.tuning===tuning?now.usual:undefined;now={context,ref,scale,hz,tuning,song,usual,problem:!ref?'Add a tuning to see it on the board.':tuning?'':'This tuning has no period, so the board can’t go past its last note.'};
  if(tuning){now.root=hzToPitch(hz);now.key=tuning.size+' '+tuning.period.toFixed(3);now.layouts=hexLayouts(tuning);if(now.layouts[0].chain!==undefined)now.key+=' '+tuning.chain.generator.toFixed(3);const inside=scale&&new Set(scale.members.map(m=>m.id));now.quickOutside=new Set(inside?tuning.members.filter(id=>!inside.has(id)):[]);}
  lay();
 }
 /** Where the board reaches the most notes with a layout. */
 const reach=l=>bestHexShift(now.tuning,{root:now.root,...l},pitches());
 /** The notes of the piece, with the track of each, and null for the pitch of one that glides. */
 const played=()=>host.snapshot().realized.events.map(e=>({start:e.start,duration:e.duration,pitch:steady(e),voice:trackOf(e.id)}));
 /** Where the board also has them where they are easiest to play. */
 const ease=l=>easiestHexShift(now.tuning,{root:now.root,...only(l)},played().filter(n=>n.pitch!==null),{quarters:(l.turned??now.layouts[0].turned)?1:0});
 /** The first layout that has a key for as many notes as any. */
 function reaching(){
  const list=pitches(),of=l=>{const b=createHexBoard(now.tuning,{root:now.root,...only(l),shift:reach(l)});return list.filter(p=>b.find(p)).length;};
  return !list.length?now.layouts[0]:now.layouts.map(l=>[l,of(l)]).reduce((a,b)=>b[1]>a[1]?b:a)[0];
 }
 function lay(){
  stale=true;if(!now.tuning)return;
  // The song's own layout, or else the one that was chosen last for such a tuning, or else one that suits the notes. What
  // it was at first is what undoing the song's own goes back to.
  if(!now.song&&!now.usual){const l=kept.get(now.key)??reaching();now.usual={...only(l),shift:ease(l)};}
  const {shift,...own}=now.song??now.usual,presets=now.layouts.filter(l=>l.id!=='custom'&&l.id!=='advanced');
  const known=presets.find(l=>sameHexLayout(l,own)),quick=known??{id:'custom',label:'Custom',turned:presets[0].turned,...own};
  now.layouts=known?presets:[...presets,quick];
  const quickBoard=createHexBoard(now.tuning,{root:now.root,...only(quick),shift});
  const active=session.get(now.tuning);
  if(active&&JSON.stringify(active.song)!==JSON.stringify(now.song))session.delete(now.tuning);
  const saved=session.get(now.tuning);
  if(saved){
   const board=createHexLayout(now.tuning,{...saved.config,root:now.root});
   if(board.keys.length){
    const layout={id:'advanced',label:saved.name+' *'};
    now.layouts.push(layout);
    now={...now,quick,quickBoard,shift,advanced:saved.config,outside:saved.config.style==='current'?now.quickOutside:new Set()};
    setBoard(board,layout);return;
   }
   session.delete(now.tuning);
  }
  now={...now,quick,quickBoard,shift,advanced:null,outside:now.quickOutside};
  setBoard(quickBoard,quick);
 }
 function setBoard(board,layout){
  if(held.size){pointers.clear();settle(false,()=>{});}
  const up=board.rise;
  // On a line across the board that pitch rises along, this is the pitch at the middle key. An uneven tuning strays from it.
  const middle=board.keys.reduce((sum,k)=>sum+k.pitch-(up?(k.x*up.x+k.y*up.y)*up.cents:0),0)/board.keys.length;
  now={...now,layout,board,middle,keys:new Map(board.keys.map(k=>[k.index,k]))};route=null;asked=null;tellBoard();
 }
 function refreshLayout(){
  lay();draw();markNotes();arrange(true);roll.render();
 }
 function useLayout(config,name){
  session.set(now.tuning,{config,name,song:now.song});
  refreshLayout();status('Using '+name+' for this session. Choose a quick layout to return to the song.');
 }
 function flip(axis){
  const saved=session.get(now.tuning);
  const config={...(saved?.config??{style:'current',current:{...only(now.quick),shift:now.shift},deviceRotation:quarter()})};
  config[axis]=!config[axis];
  // Reflect the active copy displacement too, including one chosen by Auto.
  const placement=now.board.wrapping;
  if(placement)config.periodPlacement=flipHexPlacement(placement,config.deviceRotation,axis);
  try{
   const board=createHexLayout(now.tuning,{...config,root:now.root});
   if(!board.keys.length){status('This flip leaves no keys in playing range.',true);return;}
  }catch(error){status(error.message,true);return;}
  session.set(now.tuning,{config,name:saved?.name??now.quick.label,song:now.song});
  refreshLayout();
 }
 function fitMusic(){
  const saved=session.get(now.tuning),notes=pitches();
  if(!notes.length){arrange(true);return;}
  if(saved){
   const {center,register}=fitHexLayout(now.tuning,{...saved.config,root:now.root},notes);
   saved.config={...saved.config,center,register};
   refreshLayout();
   return;
  }
  const shift=ease(now.layout);
  const quick={...only(now.layout),shift},board=createHexBoard(now.tuning,{...quick,root:now.root});
  const covered=notes.filter(pitch=>board.find(pitch)).length;
  if(covered<notes.length){
   const config={style:'current',current:{...quick,shift:0},deviceRotation:quarter()};
   const fitted=fitHexLayout(now.tuning,{...config,root:now.root},notes);
   if(fitted.covered>covered){
    useLayout({...config,center:fitted.center,register:fitted.register},now.quick.label);
    return;
   }
  }
  if(now.song)keep({...now.layout,shift},'Fit the HexBoard to the music');
  else{now.usual={...now.usual,shift};refreshLayout();}
  arrange(true);
 }
 /** Save a layout in the song. The page draws itself again after an edit, and the board with it. */
 function keep({shift,...own},label){
  const refs=host.snapshot().value.project.context.collection.references.map(r=>r.id),layout={steps:now.tuning.size,...only(own),shift};
  try{if(host.editHexboard(x=>withHexLayout(x,now.ref.id,layout,refs),label))onEdit(label);}catch(e){status('HexBoard: '+e.message,true);}
 }
 /** Use another layout, or other steps in it. */
 function change(layout){
  if(layout.id==='advanced'){editLayout();return;}
  if(now.advanced){
   session.delete(now.tuning);
   const restore=layout.id===now.quick.id;
   refreshLayout();if(restore)return;
  }
  const {right,upRight}=layout,own=only(layout);
  if(!right&&!upRight||Math.max(Math.abs(right),Math.abs(upRight))>HEX_LAYOUT_LIMITS.key)return;
  kept.set(now.key,own);remember();
  const known=now.layouts.find(l=>l.id!=='custom'&&sameHexLayout(l,own));keep({...own,shift:ease(layout)},known?'Change to '+known.label:'Change the HexBoard layout');
 }

 // One key for each pitch of a track. A long piece takes a moment, so while notes are edited the last answer stands.
 let route=null,wait=0;
 function fingers(){
  const {realized,value:{tracks}}=host.snapshot();
  if(!route){const notes=played();route={realized,tracks,...hexFingering(notes.filter(n=>n.pitch!==null),now.board,{quarters:quarter()}),none:notes.filter(n=>n.pitch===null||!now.board.find(n.pitch)).length,all:notes.length};}
  else if((route.realized!==realized||route.tracks!==tracks)&&!wait)wait=setTimeout(()=>{wait=0;route=null;paint();tell();},120);
  return route;
 }
 /** The key to use for a note of the board: the one of its track, or of the piece, or else the one nearest to the middle. */
 const best=(note,track)=>fingers().voices.get(track)?.get(note.step)??fingers().keys.get(note.step)??note.keys.reduce((a,b)=>{const far=i=>{const k=now.keys.get(i);return Math.hypot(k.x,k.y);};return far(b)<far(a)?b:a;});
 /** The board's note at a pitch, or the nearest one when `near`. */
 function noteAt(pitch,near=false){
  const {board}=now,found=board.find(pitch);if(found||!near)return found;
  const n=board.notes.reduce((a,b)=>Math.abs(b.pitch-pitch)<Math.abs(a.pitch-pitch)?b:a);return Math.abs(n.pitch-pitch)<=board.tuning.period/board.tuning.size/2?n:null;
 }

 // ---- The picture -------------------------------------------------------------------------
 // By generators no one way is up, and the board lies as it does on a table.
 const canLevel=()=>now?.board?.rise!==null,levelled=()=>level&&apart&&canLevel(),quarter=()=>now.advanced?.deviceRotation??(now.layout?.turned?1:0);
 const angleNow=()=>{const {rise}=now.board;return levelled()?Math.atan2(rise.y,rise.x)-Math.PI/2:quarter()*Math.PI/2;};
 let picture=null;
 function labelOf(memberId,periodIndex=0){
  const l=guideLabelFor(now.context,{referenceId:now.ref.id,memberId,periodIndex});if(!l)return '';
  return !l.named&&describeTuning(now.ref)?.family==='equal'?String(l.index):l.text;
 }
 /** The names of the steps of an octave, or of a period that isn't part of one. */
 function labelsFor(board){
  const {members,chain,periods=1}=board.tuning;
  return Array.from({length:periods},(_,part)=>members.map((id,i)=>id!==null?labelOf(id,part):chain?'g'+chain.places[i]:String(i))).flat();
 }
 /** Draw the board, turned the way it stands. Its size and place, and what sounds on it, come after. */
 function draw(){
  stale=false;view.replaceChildren();picture=null;panel.dataset.empty=String(!now?.board);
  levels.setAttribute('aria-pressed',String(level));levels.hidden=!apart||!canLevel();
  flipHorizontal.setAttribute('aria-pressed',String(!!now?.advanced?.flipVertical));
  flipVertical.setAttribute('aria-pressed',String(!!now?.advanced?.flipHorizontal));
  dock.hidden=!roomy;dock.replaceChildren(icon(apart?'M3 5h18v14H3ZM3 14.500h18':'M3 5h18v14H3ZM11 5v14'),word(apart?'Below':'Beside'));{const to='Move the board '+(apart?'below':'beside')+' the notes';dock.setAttribute('aria-label',to);dock.dataset.help=to;}
  tell();shown='';if(!now?.board){view.append(el('p',{class:'hex-problem'},now?.problem??''));return;}
  const angle=angleNow(),labels=labelsFor(now.board);
  picture=boardPicture(now.board,angle,labels,{title:'HexBoard with '+(describeSystem(now.ref)?.label??now.ref.id)+', '+now.layout.label,
   level:levelled(),outside:now.outside,periodLabels:now.advanced?.showPeriodLabels});
  view.append(picture.image);if(!now.advanced)for(const s of steps)s.show(angle);showAlong(angle);

 }
 /** Where the roll puts pitches, in pixels of the picture's frame. */
 function rollScale(){
  const g=roll.geometry();if(!g.margins)return null;
  const canvas=roll.element.getBoundingClientRect(),frame=view.getBoundingClientRect(),y=p=>canvas.top-frame.top+g.y(p)/g.pixel.y;
  return {y,frame,perPixel:g.view.range/(g.plot.height/g.pixel.y),top:y(g.view.low+g.view.range),bottom:y(g.view.low)};
 }
 /** What to look at when only a part of the board fits: the keys of the notes that the roll shows, or else its middle. */
 function middleOf({perPixel,top,bottom}){
  const {view:{low}}=roll.geometry(),high=low+(bottom-top)*perPixel,xs=[...fingers().voices.values()].flatMap(m=>[...m]).filter(([step])=>{const p=now.board.notes.find(n=>n.step===step).pitch;return p>=low&&p<=high;}).map(([,index])=>picture.spots.get(index).x);
  return xs.length?(Math.min(...xs)+Math.max(...xs))/2:(picture.across[0]+picture.across[1])/2;
 }
 let placed='',scaled=null;   // `scaled` is where the roll put pitches then
 /** Give the picture its size and place: level with the notes, or as big as there is room for. */
 function put(){
  if(!on||!picture||stale||!now?.board)return;const r=scaled=rollScale();if(!r||!r.frame.width)return;
  const {across,down}=picture;let scale,x,y,width=r.frame.width;
  if(levelled()){
   scale=now.board.rise.cents/r.perPixel;width=Math.max(width,scale*(across[1]-across[0]));y=r.y(now.middle);
  }else{
   scale=Math.min(width/(across[1]-across[0]),r.frame.height/(down[1]-down[0]));y=(r.frame.height-scale*(down[0]+down[1]))/2;
  }
  x=(width-scale*(across[0]+across[1]))/2;
  const at='translate('+x.toFixed(2)+' '+y.toFixed(2)+') scale('+(scale/UNIT).toFixed(5)+')';
  if(placed!==at||picture.scale!==scale){
   placed=at;Object.assign(picture,{scale,x,y,width});picture.image.style.width=width+'px';picture.board.setAttribute('transform',at);picture.top.setAttribute('transform',at);
   const letters=Math.min(clamp(scale*.36,9.5,17),scale*.84/(.6*picture.longest),picture.ratios?scale*.36:Infinity);
   picture.image.style.setProperty('--letters',(letters/scale*UNIT).toFixed(2)+'px');picture.image.dataset.names=String(letters>=7.5);
   if(width>r.frame.width)view.scrollLeft=x+scale*middleOf(r)-r.frame.width/2;
  }
  drawLines();
 }

 // ---- Which keys play what is on the roll ----------------------------------------------------
 let time=0,ran=false,aim=null,over=null,shown='',marked=[];
 /** The notes that sound at a time. */
 const sounding=at=>host.snapshot().realized.events.filter(e=>e.start<=at+1e-6&&at<e.start+e.duration-1e-6);
 const colour=voice=>voice?'var(--voice-'+voice+')':'var(--accent)';
 /** The number of the colour of a note's track. 0 is for a track alone. */
 let voices=null;
 function voiceOf(id){
  const {tracks}=host.snapshot().value;
  if(!voices||voices.tracks!==tracks){const list=readTracks(tracks),numbers=trackVoices(list),of=new Map(),own=new Map(),number=t=>Number(numbers.get(t.id)??0);for(const t of list.slice(1))for(const e of t.events??[])if(!of.has(e)){of.set(e,number(t));own.set(e,t.id);}voices={tracks,of,own,first:number(list[0]),main:list[0].id};}
  return voices.of.get(id)??voices.first;
 }
 const trackOf=id=>{voiceOf(id);return voices.own.get(id)??voices.main;};
 /** Every note on the screen, by the key to use for it. Where two tracks share a key it is the one in hand's. */
 let part=null;
 function parts(){
  const {value,realized}=host.snapshot(),{start,span}=roll.view,{keys}=fingers(),own=track().id,at=[realized,value.tracks,keys,start,span,own,cue];
  if(!part||part.at.some((x,i)=>x!==at[i])){
   const list=new Map(),mine=Number(trackVoices(readTracks(value.tracks)).get(own)??0);
   for(const e of realized.events){
    if(cue?!cue.next.has(e.id):e.start>=start+span||e.start+e.duration<=start)continue;const pitch=steady(e),note=pitch===null?null:noteAt(pitch);if(!note)continue;
    const voice=voiceOf(e.id),key=best(note,trackOf(e.id));if(!list.has(key)||voice===mine)list.set(key,{note,kind:'part',voice,key});
   }
   part={at,list:[...list.values()]};
  }
  return part.list;
 }
 /**
  * What stands out on the board, by step, or by key for a pitch that two tracks have on different ones: pressed here, chosen on the roll, sounding, and under the pointer. `from` is where a
  * note begins, and `at` says that the pointer is on it.
  */
 function marks(){
  const {realized}=host.snapshot(),out=new Map(),{selection}=roll,INK={down:'var(--text)',wrong:'var(--alert)',aim:'var(--text)',chosen:'var(--selected)',chord:'var(--selected)'};
  const add=(pitch,kind,{key,voice,from,id}={})=>{
   const note=pitch===null?null:noteAt(pitch);if(!note)return;const own=key??best(note,id===undefined?undefined:trackOf(id)),there=out.get(note.step),at=there&&id!==undefined&&there.kind===kind&&there.key!==own?note.step+' '+own:note.step;
   if(!out.has(at))out.set(at,{note,kind,color:INK[kind]??colour(voice),voice,from,key:own});
  };
  for(const index of held.keys())add(now.keys.get(index)?.pitch??null,cue?.wrong.has(index)?'wrong':'down',{key:index});
  if(cue){for(const e of realized.events)if(cue.now.has(e.id))add(steady(e),'now',{voice:voiceOf(e.id),from:e.start,id:e.id});return [...out.values()];}
  for(const index of asked?.keys??[]){const k=now.keys.get(index);if(k){add(k.pitch,'chord',{key:index});if(index===asked.root){const m=out.get(k.step);if(m.kind==='chord')m.at=true;}}}
  if(selection.size)for(const e of realized.events)if(selection.has(e.id))add(steady(e),'chosen',{from:e.start,id:e.id});
  // At rest, the notes under the pointer are what is asked about, or else the chosen ones, or else those at the playhead.
  const when=playing()?time:aim?aim.time:selection.size||asked?null:time;
  if(when!==null)for(const e of sounding(when))add(steady(e),'now',{voice:voiceOf(e.id),from:e.start,id:e.id});
  const near=over!==null?now.keys.get(over)??null:aim&&aim.pitch!==null?noteAt(aim.pitch,true):null,there=near&&out.get(near.step);
  if(there)there.at=true;else if(near)add(near.pitch,'aim',over!==null?{key:over}:{});
  return [...out.values()];
 }
 /** Bring the marks up to date: on a real board, on the picture and on the roll. */
 function paint(){
  if(!live()||!now?.board)return;ran=playing();marked=marks();const others=parts(),seen=others.map(m=>m.key+' '+m.voice).join(),key=[ran,...held.keys(),...marked.map(m=>[m.note.step,m.kind,m.color,m.key,m.from,m.at].join()),seen].join(';');if(key===shown)return;shown=key;
  shine();
  // Between a change and the picture of it, the marks on the picture wait.
  if(!on||!picture||stale)return;
  const mark=(index,kind,color,size)=>{
   const at=picture.spots.get(index),g=svg('g',{class:kind},svg('polygon',{points:hexagon(at,picture.angle,size)})),text=picture.labelOf(now.keys.get(index));
   g.style.setProperty('--c',color);if(text&&!kind.startsWith('copy'))g.append(keyName(text,at,picture.periodLabels?now.keys.get(index).periodIndex:undefined));return g;
  };
  if(picture.seen!==seen){picture.seen=seen;picture.others.replaceChildren(...others.map(m=>mark(m.key,'main part',colour(m.voice),.52)));}
  const mains=new Set(marked.map(m=>m.key));
  picture.marks.replaceChildren(...marked.flatMap(m=>m.note.keys.filter(index=>index===m.key||!mains.has(index)).map(index=>mark(index,(index===m.key?'main ':'copy ')+m.kind+(m.at?' at':''),m.color,index===m.key?.55:.5))));
  said.textContent=describe(marked.find(m=>m.kind==='down')??marked.find(m=>m.at||m.kind==='aim'));
  drawLines();guides.redraw();strike();
 }
 const describe=m=>m?(now.keys.get(m.key).memberId===null?picture.labelOf(now.keys.get(m.key)):guideLabelFor(now.context,{referenceId:now.ref.id,memberId:now.keys.get(m.key).memberId,periodIndex:now.keys.get(m.key).periodIndex})?.text??'')+'  '+((m.note.pitch-now.root).toFixed(1)).replace('-','−')+'¢':'';
 /** Move the playhead to the next notes, or back to the ones before. They take the place of a chord that is shown. */
 function walk(by){
  const starts=host.snapshot().realized.events.map(e=>e.start),to=by>0?Math.min(...starts.filter(s=>s>time+.001)):Math.max(...starts.filter(s=>s<time-(playing()?.3:.001)));
  if(!Number.isFinite(to))return;asked=null;onSeek(to);const {start,span}=roll.view;if(to<start||to>start+span*.9)roll.setView({...roll.view,start:Math.max(0,to-span*.15)});
 }
 /** Beside the roll, a line leads from a key to its place there. */
 function drawLines(r=scaled){
  if(!picture?.scale)return;picture.lines.replaceChildren();if(!apart||!r)return;
  for(const m of marked){
   const at=picture.spots.get(m.key),x=picture.x+at.x*picture.scale,y=picture.y+at.y*picture.scale,to=r.y(m.note.pitch);
   if(to<r.top-1||to>r.bottom+1)continue;const line=svg('line',{x1:x,y1:y,x2:picture.width,y2:to,class:m.kind});line.style.stroke=m.color;picture.lines.append(line);
  }
 }
 function tell(){
  const {board}=now??{};if(!board){count.textContent='';missing.textContent='';said.textContent='';return;}
  // Several periods that make the octave are counted together, as their steps are.
  const {size,periods}=now.tuning,period=now.tuning.period*periods,octaves=periods>1||Math.abs(period-1200)<.01,range=(board.notes.at(-1).pitch-board.notes[0].pitch)/period,{none,all}=fingers();
  const coverage=b=>{
   if(periods>1){const n=b.tuning.size,has=new Set(b.keys.map(k=>k.degree+n*(((k.periodIndex%periods)+periods)%periods))),wanted=b.target??Array.from({length:n},(_,i)=>i),all=Array.from({length:periods},(_,part)=>wanted.map(i=>i+n*part)).flat();return [all.filter(i=>has.has(i)).length,all.length];}
   if(!b.target)return [b.degrees,size];
   const have=new Set(b.keys.map(k=>k.degree));
   return [b.target.filter(i=>have.has(i)).length,b.target.length];
  };
  count.textContent=share(...coverage(board))+' · '+range.toFixed(1)+(octaves?' octaves':' periods');
  missing.textContent=!all?'':none?none===1?'1 note has no key':none+' notes have no key':'All notes have a key';missing.dataset.some=String(none>0);
  const list=now.layouts.map(l=>{const b=l===now.layout?board:createHexBoard(now.tuning,{root:now.root,...only(l)});const [have,total]=coverage(b);
   return {l,text:((b.notes.at(-1).pitch-b.notes[0].pitch)/period).toFixed(1)+(octaves?' oct · ':' per · ')+(have===total?'all ':have+' of ')+total};});
  // The same buttons stay while the choice between them changes, and with them what has the focus.
  const same=JSON.stringify(list.map(({l,text})=>[l.id,l.label,l.right,l.upRight,text]));
  if(layouts.dataset.shown!==same){
   layouts.dataset.shown=same;layouts.replaceChildren(...list.map(({l,text})=>button([el('span',{},l.label),el('small',{},text)],'',()=>change(l),{'data-layout':l.id})));
   pick.replaceChildren(...now.layouts.map(l=>el('option',{value:l.id},l.label)));
  }
  for(const b of layouts.children)b.setAttribute('aria-pressed',String(b.dataset.layout===now.layout.id));pick.value=now.layout.id;
 }
 const share=(n,size)=>n===size?'Every step of '+size:n+' of '+size+' steps';

 // On the roll: the colour of each step's keys beside the plot, a tint where the board has none, and lines to the keys.
 const tint=roll.addOverlay((layer,{view,plot,y,node})=>{
  if(live())read();if(!on||!now.board)return;
  const {board}=now,{tuning}=board,half=tuning.period/tuning.size/2,low=view.low,high=view.low+view.range,first=board.notes[0].pitch-half,last=board.notes.at(-1).pitch+half;
  const block=(a,b,name)=>{a=Math.max(a,low);b=Math.min(b,high);if(b>a)layer.append(node('rect',{x:plot.left,width:plot.width,y:y(b),height:y(a)-y(b),class:name}));};
  block(low,first,'hex-beyond');block(last,high,'hex-beyond');
  for(let i=1;i<board.notes.length;i++){const a=board.notes[i-1],b=board.notes[i];if(b.step-a.step>1)block(edge(a,1),edge(b,-1),'hex-none');}
 },{place:'under'});
 /** Halfway from a note of the board to the next step of the tuning, up or down. */
 function edge(note,to){
  const {tuning,root}=now.board,{size,period,cents}=tuning,at=s=>root+Math.floor(s/size)*period+cents[((s%size)+size)%size];return (note.pitch+at(note.step+to))/2;
 }
 roll.addOverlay((layer,{view,plot,pixel,y,node})=>{
  if(!on||!now?.board)return;
  for(const n of now.board.notes){
   if(n.pitch<view.low||n.pitch>view.low+view.range)continue;
   const a=Math.max(edge(n,-1),view.low),b=Math.min(edge(n,1),view.low+view.range),key=now.keys.get(n.keys[0]);
   layer.append(node('rect',{x:plot.left-6*pixel.x,width:5*pixel.x,y:y(b),height:Math.max(0,y(a)-y(b)),class:'hex-swatch'+(key.root?' root':''),'data-layer':key.layer}));
  }
 },{place:'under',clip:false});
 const guides=roll.addOverlay((layer,{view,plot,pixel,x,y,node,text})=>{
  // What is marked belongs to the board that is drawn, not to a new one that is still to be.
  if(!on||!picture||stale||!now?.board)return;
  for(const m of marked){
   const {pitch}=m.note;if(pitch<view.low||pitch>view.low+view.range)continue;
   const from=m.from===undefined?plot.left:clamp(x(m.from),plot.left,plot.right),end=m.kind==='down'||over!==null&&(m.at||m.kind==='aim')?plot.right:apart?from:plot.left;
   const line=node('line',{x1:apart?0:plot.left,x2:end,y1:y(pitch),y2:y(pitch),class:'hex-line '+m.kind});line.style.stroke=m.color;layer.append(line);
   // Without a line from its key, a note says which one it is.
   const label=apart||m.from===undefined?'':picture.labelOf(now.keys.get(m.key));
   if(label){const t=text(from+5*pixel.x,y(pitch)-5*pixel.y,label,{class:'hex-name'});t.style.fill=m.color;layer.append(t);}
  }
 },{place:'over',clip:false});
 /** A note that the board can't play is drawn broken. The others are kept by their step. */
 let drawn=new Map(),struck=[];
 function markNotes(){
  const steps=new Map(on&&now?.board?host.snapshot().realized.events.map(e=>{const p=steady(e);return [e.id,p===null?null:now.board.find(p)?.step??null];}):[]);drawn=new Map();
  for(const n of roll.element.querySelectorAll('.xenroll-notes [data-event-id]')){
   const step=steps.get(n.dataset.eventId);n.parentNode.classList.toggle('no-key',step===null);if(step!=null)drawn.set(step,[...drawn.get(step)??[],n.parentNode]);
  }
  strike();
 }
 /** The notes that the pressed keys play stand out on the roll. */
 function strike(){
  for(const n of struck)n.classList.remove('hit');struck=marked.filter(m=>m.kind==='down').flatMap(m=>drawn.get(m.note.step)??[]);for(const n of struck)n.classList.add('hit');
 }

 // ---- Its place on the page ------------------------------------------------------------------
 let size=0,fitted=null;
 /** Make room for the board, and with `fit` move the roll to the pitches that it has. */
 function arrange(fit=false){
  if(!on){area.removeAttribute('data-hex');return;}
  // The room there is for the notes and the board, whatever panels are open around them.
  const style=getComputedStyle(shell),own=shell.getBoundingClientRect(),wide=own.width+(parseFloat(style.marginLeft)||0),tall=own.height+(parseFloat(style.marginBottom)||0),was=apart;
  roomy=wide>=WIDE;apart=beside&&roomy;
  // A desktop width can exceed the entire height on a phone. Clear it before
  // the roll measures the new dock, or the plot can collapse to zero.
  if(was!==apart){size=0;area.style.removeProperty('--hex-size');fit=true;}
  area.dataset.hex=apart?'beside':'below';
  if(stale||was!==apart)draw();
  const g=roll.geometry();if(!g.margins&&apart)return;

  fit||=fitted!==null&&g.view.low===fitted.low&&g.view.range===fitted.range;
  if(apart){
   const plot=roll.element.getBoundingClientRect().height-g.margins.top-g.margins.bottom;
   const canvas=roll.element.getBoundingClientRect(),own=panel.getBoundingClientRect();
   const head=canvas.top+g.margins.top-own.top;panel.style.setProperty('--hex-head',head+'px');panel.dataset.short=String(head<54);panel.style.setProperty('--hex-foot',own.bottom-canvas.bottom+g.margins.bottom+'px');
   // As large as the height allows. A narrow window cuts the sides off rather than show more pitches than the roll has lines for.
   const most=wide*.56,{across,down}=picture??{across:[-6,6],down:[-6,6]},full=plot/(down[1]-down[0]),span=across[1]-across[0],each=now?.board?.rise?now.board.rise.cents/(now.tuning.period/now.tuning.size):0;
   const scale=Math.min(full,Math.max((most-12)/span,levelled()?plot*each/(LINES+6):0)),wanted=Math.round(clamp(scale*span+12,Math.min(300,most),most));
   resize(wanted);
   if(fit&&picture&&levelled()){const {cents}=now.board.rise,range=plot*cents/scale,centre=now.middle-cents*(down[0]+down[1])/2;look(centre-range/2,range);}
   else if(fit&&g.margins)lookAtBoard();
  }else{
   const wanted=Math.round(clamp(height??tall*(!isPhone()?.47:document.querySelector('main').classList.contains('canvas-focus')?.62:.52),150,Math.max(150,tall-150)));
   panel.dataset.narrow=String(!isPhone()&&wide<940);panel.dataset.low=String(!isPhone()&&wanted<Math.max(230,(now?.layouts?.length??0)*36+60));resize(wanted);grip.setAttribute('aria-valuenow',String(size));if(fit&&g.margins)lookAtBoard();
  }
  put();paint();tint.redraw();
 }
 function resize(px){if(px!==size||!area.style.getPropertyValue('--hex-size')){size=px;area.style.setProperty('--hex-size',px+'px');}}
 function look(low,range){roll.setView({...roll.view,low,range},{explicit:true});const v=roll.view;fitted={low:v.low,range:v.range};}
 /** Show the pitches that the board has. When those are many, only the ones around the notes, so that their lines stay. */
 function lookAtBoard(){
  if(!now?.board)return;const {notes}=now.board,first=notes[0].pitch,last=notes.at(-1).pitch,all=pitches().filter(p=>p>=first&&p<=last),low=Math.min(...all),high=Math.max(...all);
  const most=Math.min(4800,LINES*now.tuning.period/now.tuning.size),range=Math.max(100,Math.min(last-first,Math.max(most,all.length?high-low+400:0))),centre=clamp(all.length?(low+high)/2:now.root,first+range/2,last-range/2);look(centre-range*.53,range*1.06);
 }
 function show(next){
  if(next===on)return;on=next;remember();panel.hidden=!on;toggle.setAttribute('aria-pressed',String(on));check.checked=on;
  if(on){if(!device.connected){seen=null;now=null;}read();stale=true;arrange(true);}else{release();size=0;area.removeAttribute('data-hex');area.style.removeProperty('--hex-size');fitted=null;}
  roll.render();
 }
 /** Stand 'beside' the notes or 'below' them. A narrow window has the board below. */
 function stand(where){beside=where==='beside';remember();stale=true;if(on){size=0;area.style.removeProperty('--hex-size');arrange(true);}}
 toggle.onclick=()=>show(!on);check.onchange=()=>show(check.checked);

 // The edge above the board: drag it, or use the arrow keys.
 let from=null;
 grip.onpointerdown=e=>{if(e.button)return;grip.setPointerCapture(e.pointerId);from={y:e.clientY,size};};
 grip.onpointermove=e=>{if(from){height=from.size+from.y-e.clientY;arrange();}};
 for(const end of ['pointerup','pointercancel'])grip.addEventListener(end,()=>{if(from){from=null;height=size;remember();}});
 grip.ondblclick=()=>{height=null;remember();arrange();};
 grip.onkeydown=e=>{const by={ArrowUp:16,ArrowDown:-16}[e.key];if(by){e.preventDefault();e.stopPropagation();height=size+by;arrange();height=size;remember();}};

 // ---- Playing on the picture -----------------------------------------------------------------
 // Each finger or the mouse holds the key it is on, and slides to the next. With Shift, keys stay down until it is let go.
 const pointers=new Map(),held=new Map();let asleep=false,shifted=false;
 const keyUnder=e=>{const n=document.elementFromPoint(e.clientX,e.clientY)?.closest?.('.hex-key');return n&&view.contains(n)?Number(n.dataset.key):null;};
 function press(index,real=false,time=performance.now()){
  if(index===null||held.has(index)||!now?.keys?.has(index))return;const {pitch,step}=now.keys.get(index),v=voice(pitchToHz(pitch),cue?cueTrack(step):undefined);asleep||=!v;held.set(index,{voice:v,stays:false});
  if(cue)onPlayed({key:index,step,down:true,time});else onKeys([...held.keys()],{key:index,real});
 }
 /** The track whose note a key plays while someone practises, among those that are due. */
 function cueTrack(step){for(const ids of [cue.now,cue.next])for(const id of ids){const e=host.snapshot().realized.events.find(x=>x.id===id),pitch=e?steady(e):null;if(pitch!==null&&noteAt(pitch)?.step===step)return trackOf(id);}}
 function settle(shiftKey=shifted,show=paint,time=performance.now()){
  for(const [index,h] of held){h.stays=shiftKey&&(h.stays||[...pointers.values()].includes(index));if(!h.stays&&![...pointers.values()].includes(index)){h.voice?.finish();held.delete(index);if(cue)onPlayed({key:index,step:now?.keys?.get(index)?.step,down:false,time});}}
  show();
 }
 /** Let go of what is held on the picture. A real board says itself when its keys come up. */
 function release(){for(const id of [...pointers.keys()])if(typeof id==='number')pointers.delete(id);over=null;aim=null;settle(false);}
 view.addEventListener('pointerdown',e=>{
  const index=keyUnder(e);if(index===null||e.button)return;
  e.preventDefault();view.setPointerCapture(e.pointerId);over=null;if(!aim?.kept)aim=null;pointers.set(e.pointerId,index);press(index);settle(e.shiftKey);
 });
 view.addEventListener('pointermove',e=>{
  const index=keyUnder(e);
  if(!pointers.has(e.pointerId)){if(e.pointerType==='mouse'&&over!==index){over=index;paint();}return;}
  if(pointers.get(e.pointerId)===index)return;
  // While Shift is down, the key that is left keeps sounding.
  if(e.shiftKey)settle(true);pointers.set(e.pointerId,index);press(index,null);settle(e.shiftKey);
 });
 for(const end of ['pointerup','pointercancel'])view.addEventListener(end,e=>{
  if(!pointers.has(e.pointerId))return;const index=pointers.get(e.pointerId);if(e.shiftKey)settle(true);pointers.delete(e.pointerId);settle(e.shiftKey);
  // A phone lets sound start only when a finger is lifted.
  if(asleep&&end==='pointerup'){asleep=false;void wake().then(()=>{if(index!==null&&now.keys.has(index)){const v=voice(pitchToHz(now.keys.get(index).pitch));setTimeout(()=>v?.finish(),350);}}).catch(err=>status('Audio: '+err.message,true));}
 });
 view.addEventListener('pointerleave',()=>{if(over!==null){over=null;paint();}});
 addEventListener('keydown',e=>{if(e.key==='Shift')shifted=true;});
 addEventListener('keyup',e=>{if(e.key==='Shift'){shifted=false;if(held.size)settle();}});
 addEventListener('blur',()=>{shifted=false;if(held.size)release();});
 view.addEventListener('contextmenu',e=>e.preventDefault());
 // Beside the notes, the wheel moves both.
 view.addEventListener('wheel',e=>{
  if(!levelled()||Math.abs(e.deltaX)>Math.abs(e.deltaY))return;e.preventDefault();const by=e.deltaY*(e.deltaMode===1?18:1)/Math.max(1,view.clientHeight);
  if(e.ctrlKey||e.metaKey)roll.zoom({pitch:Math.exp(by*2)});else roll.pan({pitch:-by});
 },{passive:false});

 // ---- A real board ------------------------------------------------------------------------------
 // Its keys are held like fingers on the picture, and its lights show what is marked there.
 const live=()=>on||wanted||device.connected;
 const device=createHexDevice({onStatus:connection,pages:globalThis.BroadcastChannel?new BroadcastChannel('xenstudio-hexboard'):null,onKnob:what=>({press:onPlay,down:()=>onTurn(1)||walk(1),up:()=>onTurn(-1)||walk(-1)})[what]?.(),onKey(index,down,time){
  if(live()&&!now)read();if(down){pointers.set('board '+index,index);press(index,true,time);}else pointers.delete('board '+index);settle(shifted,soon,time);
 }});
 // The keys of a chord come one after another. They all sound before anything is drawn.
 let again=0,drawing=0;
 function soon(){drawing||=setTimeout(()=>{drawing=0;paint();});}
 function shine(force=false){
  if(device.connected)device.show(hexLights(now?.board?{keys:now.board.keys,outside:now.outside}:{keys:[]},[...marked,...now?.board?parts():[]],{held:new Set(held.keys()),wrong:cue?.wrong,brightness}),{force});
 }
 async function connect(){
  if(device.connected){device.disconnect();return;}
  // Sound can start from this press, and is then ready for the first key.
  void wake().then(warm).catch(e=>status('Audio: '+e.message,true));await device.connect();
 }
 function connection(state,{message,reason}={}){
  const there=state==='connected';plug.disabled=state==='connecting';plug.setAttribute('aria-pressed',String(there));plug.lastChild.textContent=there?'Connected':state==='connecting'?'Connecting':'Connect';
  const help=there?'Give the HexBoard back to itself':'Connect a HexBoard that is plugged in with a USB cable';plug.setAttribute('aria-label',help);plug.dataset.help=help;lamp.hidden=!there;toggle.dataset.connected=String(there);
  clearInterval(again);for(const id of [...pointers.keys()])if(typeof id==='string')pointers.delete(id);settle(false);
  if(there){read();shown='';paint();shine(true);again=setInterval(()=>shine(true),1500);status('The HexBoard is connected.');}
  else if(state==='error')status(message,true);else if(reason)status({user:'The HexBoard is disconnected.',knob:'The HexBoard was disconnected with its knob.',unplugged:'The HexBoard was unplugged.',elsewhere:'Another XenStudio tab has the HexBoard now. Press Connect to use it here.'}[reason],reason==='unplugged');
 }
 bright.value=String(Math.round(brightness*100));bright.oninput=()=>{brightness=bright.valueAsNumber/100;shine();remember();};
 addEventListener('pagehide',()=>device.disconnect());

 // ---- Following the roll ------------------------------------------------------------------------
 let warmed;
 // Notes that the mouse has rested on stay on the board while it goes there, over whatever is between.
 let resting=0,rested=null,left=0;
 roll.on('pointer',({time:at,pitch,note})=>{
  if(!live())return;aim={time:at,pitch:note?steady(note):pitch};over=null;paint();
  if(rested&&!left)left=performance.now();clearTimeout(resting);resting=setTimeout(()=>{rested=aim;left=0;},200);
 });
 roll.element.addEventListener('pointerleave',e=>{
  clearTimeout(resting);if(aim===null)return;
  aim=rested&&e.pointerType==='mouse'&&(!left||performance.now()-left<1500)?{...rested,kept:true}:null;rested=null;left=0;paint();
 });
 roll.on('notes',()=>{
  if(!live())return;read();if(on)markNotes();if(now.board){fingers();paint();}
  // Another track, or another sound for it, is ready before its first key.
  const {instrument}=track();if(device.connected&&instrument!==warmed){warmed=instrument;void warm().catch(()=>{});}
 });
 roll.on('view',()=>{
  if(!live())return;if(on&&stale){const fit=!!picture;draw();markNotes();requestAnimationFrame(()=>arrange(fit));return;}
  if(on)put();paint();
 });
 host.subscribe(({kind})=>{if(kind==='load'){session=new WeakMap();seen=null;now=null;stale=true;}else if(live())queueMicrotask(()=>{if(now?.board)fingers();});});
 const sizes=new ResizeObserver(()=>{if(on)arrange();});for(const part of [area,shell,view])sizes.observe(part);
 if(open)show(true);

 return Object.freeze({
  get on(){return on;},get connected(){return device.connected;},toggle:()=>show(!on),
  /**
   * The board as it is, `{ref,scale,tuning,board,layout,root,quarters}`, or null without a tuning to lay out. `scale` is the
   * one that is chosen in the tuning, or null, and `quarters` is how it lies.
   * While it is `want`ed, it follows the tuning also when it isn't shown.
   */
  want(yes){wanted=yes;if(!yes)asked=null;if(yes)read();if(now)paint();},
  get board(){read();return now?.board?{ref:now.ref,scale:now.scale,tuning:now.board.tuning,board:now.board,layout:now.advanced??now.layout,root:now.root,quarters:quarter()}:null;},
  /** Light the keys of a chord, `root` among them, or none with null. */
  ask(chord){asked=chord;if(now)paint();},
  /**
   * What to light while someone practises, `{now,next,wrong}`: the ids of the notes to play and of those after them, and the
   * keys that are down by mistake. Nothing else is marked then. Null is the end of it.
   */
  cue(next){cue=next&&{now:new Set(next.now),next:new Set(next.next),wrong:new Set(next.wrong)};if(next){asked=null;read();}if(now)paint();},
  /** The step of the board that a note of the piece plays, or null when no key does. */
  stepOf(e){read();const pitch=steady(e);return pitch===null||!now?.board?null:now.board.find(pitch)?.step??null;},
  /** The pitches of the keys that are held down, on the picture or on a real board. */
  get pressed(){return [...held.keys()].map(index=>now?.keys?.get(index)?.pitch).filter(p=>p!==undefined);},
  /** The playhead is at a time, in seconds. */
  position(seconds){if(seconds===time&&ran===playing())return;time=seconds;if(aim?.kept)aim=null;paint();},
  stand
 });
}
