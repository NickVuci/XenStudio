// B.07.4 Tempo section of the Rhythm bar: mode and playhead read-outs, the
// exact point table with preview and revert, and the optional tempo lane
// aligned with the piano roll (B07-D06, D07, D17). The project's one tempo map
// stays canonical: the table, the lane and the exact-text editor all build a
// complete map and commit it as one {kind:'tempo'} edit through the host.
import {TEMPO_INTERPOLATIONS,secondsToBeat} from 'xencore/rhythm';
import {
  tempoRows,tempoMapFromRows,sameTempoMap,tempoChangeCounts,planTempoMap,tempoStartText,rationaliseBeat,tempoAt,
  canonicalSignedText,insertTempoPoint,dragTempoPoint,rationaliseBpm,moveTempoPoint,removeTempoPoint,formatExact
} from 'xencore/project';
import {INTERPOLATION_LABELS,affectedText,modeText,playheadTempo} from './rhythm-wording.mjs';
import {sampleLane,laneRange,bpmToY,laneTicks,yToBpm} from './tempo-lane.mjs';
const $=id=>document.getElementById(id);
const el=(tag,text,attrs={})=>{const n=document.createElement(tag);if(text!==undefined&&text!==null)n.textContent=text;for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);return n;};
const SVG='http://www.w3.org/2000/svg',svgEl=(tag,attrs={},text)=>{const n=document.createElementNS(SVG,tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));if(text!==undefined)n.textContent=text;return n;};
const SHORT={step:'step','linear-bpm':'lin. BPM','linear-period':'lin. period'};
const PAD={top:6,bottom:6};
/** Rows shown in the point table; larger maps are edited as exact text. */
const TABLE_LIMIT=64;

/**
 * @param {object} o
 * @param {()=>object} o.snapshot host snapshot
 * @param {(plan:object|null)=>void} o.run commit a plan through the rail (no-op plans redraw only)
 * @param {()=>({start:number,span:number,left:number,right:number}|null)} o.geometry plot time area in client px
 * @param {()=>number} o.position playhead seconds
 * @param {(seconds:number,map:object)=>string|null} o.snapBeat exact beat of the active time-snap target, if any
 * @param {()=>boolean} o.expanded whether the Rhythm bar is open
 * @param {()=>void} o.onLayout called before the lane changes the layout
 */
export function createRhythmTempo({snapshot,run,geometry,position,snapBeat=()=>null,expanded,onLayout=()=>{},onLane=()=>{},onError=()=>{}}){
 const rail=$('rhythm-panel'),lane=$('rhythm-tempo-lane'),graph=$('rhythm-tempo-graph'),origin=$('rhythm-tempo-origin'),body=$('rhythm-tempo-table').tBodies[0];
 const doc=()=>snapshot().value,map=()=>doc().project.tempoMap;
 let rows=tempoRows(null).map(r=>({...r})),base=undefined,touched=false,candidate=null,draftError=null,gesture=null,laneOn=false,range=null,playheadLine=null,lastHead=null;

 function message(text,error=false){$('rhythm-tempo-message').textContent=text;$('rhythm-tempo-message').dataset.error=String(error);if(error&&text)onError(text);}

 // ---- Point table (draft) ----------------------------------------------------
 const limited=()=>!!map()&&map().points.length>TABLE_LIMIT;
 function renderTable(){
  const big=limited();
  $('rhythm-tempo-table').hidden=big;$('rhythm-points-limit').hidden=!big;
  $('rhythm-points-limit').textContent=big?'This map has '+map().points.length+' points; the table shows up to '+TABLE_LIMIT+'. Edit it as exact text below.':'';
  body.replaceChildren();if(big)return;
  rows.forEach((r,i)=>{
   const tr=el('tr',null,{'data-point-row':String(i)});
   const cell=(field,label)=>{const td=el('td'),input=el('input',null,{type:'text',value:r[field],'data-field':field,inputmode:'decimal',autocomplete:'off',spellcheck:'false','aria-label':'Point '+(i+1)+' '+label});input.value=r[field];td.append(input);return td;};
   const curve=el('select',null,{'data-field':'interpolation','aria-label':'Point '+(i+1)+' curve to next point'});
   for(const k of TEMPO_INTERPOLATIONS)curve.append(el('option',INTERPOLATION_LABELS[k],{value:k}));
   curve.value=r.interpolation;
   const del=el('button','✕',{type:'button','data-point-delete':String(i),'aria-label':'Delete point '+(i+1),title:i===0?'The first point anchors Start seconds':'Delete point '+(i+1)});
   del.disabled=i===0;
   const td=el('td');td.append(curve);tr.append(cell('beat','beat'),cell('bpm','tempo in BPM'),td,el('td'));tr.lastChild.append(del);
   body.append(tr);
  });
 }
 body.addEventListener('input',e=>{
  const tr=e.target.closest('[data-point-row]');if(!tr)return;
  rows[Number(tr.dataset.pointRow)][e.target.dataset.field]=e.target.value;touched=true;preview();
 });
 body.addEventListener('click',e=>{
  const b=e.target.closest('[data-point-delete]');if(!b)return;
  const i=Number(b.dataset.pointDelete);if(i<1)return;
  rows.splice(i,1);if(rows.at(-1).interpolation!=='step')rows.at(-1).interpolation='step';
  touched=true;renderTable();preview();
  body.querySelector('[data-point-row="'+Math.min(i,rows.length-1)+'"] input')?.focus();
 });
 body.addEventListener('keydown',e=>{
  if(e.key==='Enter'&&!e.isComposing&&e.target.matches('input,select')){e.preventDefault();apply();}
  else if(e.key==='Escape'&&!e.isComposing&&e.target.matches('input,select')&&touched){e.preventDefault();e.stopPropagation();revert();}
 });
 origin.addEventListener('input',()=>{touched=true;preview();});
 function compute(){
  candidate=null;draftError=null;
  try{candidate=tempoMapFromRows(origin.value,rows);}catch(e){draftError=e.message;}
 }
 function invalidate(){
  for(const n of body.querySelectorAll('[aria-invalid]'))n.removeAttribute('aria-invalid');
  origin.removeAttribute('aria-invalid');
  if(!draftError)return;
  const m=/^Row (\d+) (beat|♩|curve)/.exec(draftError);
  if(m)body.querySelector('[data-point-row="'+(Number(m[1])-1)+'"] [data-field="'+({beat:'beat','♩':'bpm',curve:'interpolation'})[m[2]]+'"]')?.setAttribute('aria-invalid','true');
  else if(/^Start seconds/.test(draftError))origin.setAttribute('aria-invalid','true');
 }
 /** Candidate map from the draft: impact read-out, lane preview, button states. */
 function preview(){
  if(limited()){
   // Oversized maps are edited as exact text: no table draft may survive.
   candidate=null;draftError=null;touched=false;invalidate();
   for(const id of ['rhythm-points-apply','rhythm-points-revert','rhythm-point-add'])$(id).disabled=true;$('rhythm-tempo-impact').textContent='';
   drawLane();return;
  }
  compute();invalidate();$('rhythm-point-add').disabled=false;
  const current=map(),changed=!!candidate&&!sameTempoMap(candidate,current);
  $('rhythm-points-apply').disabled=!changed;$('rhythm-points-revert').disabled=!touched;
  // Typing errors are shown inline (not as a status error) until Apply is pressed.
  if(draftError&&touched){$('rhythm-tempo-message').textContent=draftError;$('rhythm-tempo-message').dataset.error='true';}
  else if(touched)message('');
  $('rhythm-tempo-impact').textContent=touched&&changed?'Preview: '+affectedText(tempoChangeCounts(doc().project,current,candidate)):'';
  drawLane();
 }
 function apply(){
  if(limited())return;
  preview();
  if(draftError){onError(draftError);return;}
  const plan=candidate?planTempoMap(doc(),candidate,map()?'Set tempo points':'Set tempo map'):null;
  if(!plan){message('No change.');return;}
  touched=false;run(plan);
 }
 function revert(){touched=false;resetDraft(map(),true);message('Points reverted.');}
 function resetDraft(m,force=false){
  base=m;rows=tempoRows(m).map(r=>({...r}));
  if(force)origin.value=tempoStartText(m);
  renderTable();preview();
 }
 $('rhythm-points-apply').addEventListener('click',apply);
 $('rhythm-points-revert').addEventListener('click',revert);
 $('rhythm-point-add').addEventListener('click',()=>{
  if(limited())return;
  const m=map();let beat,bpm;
  try{
   if(m){beat=rationaliseBeat(secondsToBeat(m,position()));bpm=tempoAt(m,beat);}
   else{beat='0/1';bpm='120/1';}
  }catch(e){message('Cannot add a point here: '+e.message,true);return;}
  const b=formatExact(beat);
  if(rows.some(r=>{try{return canonicalSignedText(r.beat)===beat;}catch{return false;}})){message('There is already a point at beat '+b+'.',true);return;}
  let i=rows.findIndex(r=>{try{return cmp(canonicalSignedText(r.beat),beat)>0;}catch{return false;}});if(i<0)i=rows.length;
  const inherit=i===rows.length?'step':i===0?rows[0].interpolation:rows[i-1].interpolation;
  rows.splice(i,0,{beat:b,bpm:formatExact(bpm),interpolation:inherit});touched=true;renderTable();preview();
  body.querySelector('[data-point-row="'+i+'"] [data-field="bpm"]')?.focus();
 });
 function cmp(a,b){const [an,ad]=a.split('/').map(BigInt),[bn,bd]=b.split('/').map(BigInt),d=an*bd-bn*ad;return d<0n?-1:d>0n?1:0;}

 // ---- Read-outs ----------------------------------------------------------------
 function renderMode(){$('rhythm-tempo-mode').textContent=modeText(map());}
 function playhead(seconds=position()){
  if(!expanded())return;
  const m=map(),key=m?seconds+'|'+m.points.length+'|'+m.startSeconds:null;
  if(key!==lastHead){lastHead=key;const p=playheadTempo(m,seconds);$('rhythm-tempo-playhead').textContent=p?'Playhead '+p.text:'Playhead — (no tempo map)';}
  if(playheadLine){
   const g=laneGeometry();if(!g)return;
   const px=g.x(seconds),inside=px>=g.left&&px<=g.right;
   playheadLine.setAttribute('x1',px);playheadLine.setAttribute('x2',px);playheadLine.style.display=inside?'':'none';
  }
 }

 // ---- Tempo lane (B07-D06/D07/D17) ---------------------------------------------
 $('rhythm-tempo-lane-toggle').addEventListener('change',()=>{onLayout();laneOn=$('rhythm-tempo-lane-toggle').checked;lane.hidden=!laneOn;cancelGesture();onLane(laneOn);drawLane();});
 function laneGeometry(frozen=gesture?.geometry){
  const g=frozen??geometry();if(!g)return null;
  const r=graph.getBoundingClientRect();if(!r.width||!r.height)return null;
  const left=g.left-r.left,right=g.right-r.left,width=right-left;if(!(width>1))return null;
  return {...g,left,right,width,height:r.height,top:PAD.top,plotHeight:Math.max(10,r.height-PAD.top-PAD.bottom),
   x:t=>left+(t-g.start)/g.span*width,t:px=>g.start+(px-left)/width*g.span};
 }
 function publishAlignment(g){
  // D17: the lane shares the plot's measured time area, relative to the rail.
  const r=rail.getBoundingClientRect(),client=geometry();if(!client)return;
  rail.style.setProperty('--plot-left',(client.left-r.left)+'px');rail.style.setProperty('--plot-right',(r.right-client.right)+'px');
  if(g)lane.style.setProperty('--lane-gutter',Math.max(0,g.left)+'px');
 }
 function drawLane(){
  playheadLine=null;
  if(!laneOn||!expanded()){graph.replaceChildren();return;}
  const g=laneGeometry(),m=gesture?.base??map(),note=$('rhythm-lane-note');
  publishAlignment(g);graph.replaceChildren();
  if(!g){note.textContent='';return;}
  graph.setAttribute('viewBox','0 0 '+graph.getBoundingClientRect().width+' '+g.height);
  if(!m){note.textContent='No tempo map yet. Set ♩ = in the bar, or apply points.';return;}
  const shown=gesture?.candidate??(touched&&candidate&&!sameTempoMap(candidate,m)?candidate:null);
  let a,b=null;
  try{a=sampleLane(m,g.start,g.span,g.width);if(shown)b=sampleLane(shown,g.start,g.span,g.width);}
  catch(e){note.textContent='Tempo lane unavailable here: '+e.message;return;}
  range=gesture?.range??laneRange(a,b);
  const Y=bpm=>bpmToY(bpm,range,g.top,g.plotHeight),clipId='rhythm-lane-clip';
  const defs=svgEl('defs'),clip=svgEl('clipPath',{id:clipId});clip.append(svgEl('rect',{x:g.left,y:0,width:g.width,height:g.height}));defs.append(clip);graph.append(defs);
  for(const v of laneTicks(range)){
   graph.append(svgEl('line',{x1:g.left,x2:g.right,y1:Y(v),y2:Y(v),class:'tempo-tick'}));
   if(g.left>18)graph.append(svgEl('text',{x:g.left-4,y:Y(v)+3,'text-anchor':'end',class:'tempo-tick-label'},String(v)));
  }
  if(g.left>18)graph.append(svgEl('text',{x:4,y:g.top+8,class:'tempo-axis-title'},'♩'));
  const layer=svgEl('g',{'clip-path':'url(#'+clipId+')'});graph.append(layer);
  const poly=(s,cls)=>svgEl('polyline',{points:s.path.map(q=>g.x(q.t).toFixed(2)+','+Y(q.bpm).toFixed(2)).join(' '),class:cls});
  layer.append(poly(a,b?'tempo-curve has-candidate':'tempo-curve'));
  if(b)layer.append(poly(b,'tempo-candidate'));
  // Interpolation labels for segments wide enough to read.
  const knots=(b??a).knots,shownMap=b?shown:m;
  for(let k=0;k<knots.length;k++){
   const p=knots[k],nx=k+1<knots.length?g.x(knots[k+1].t):g.right,x0=g.x(p.t);
   if(nx-x0>56&&p.index<shownMap.points.length-1)layer.append(svgEl('text',{x:(x0+nx)/2,y:g.height-2,'text-anchor':'middle',class:'tempo-interp'},SHORT[p.interpolation]));
  }
  // Points closer than ~12 px cannot be picked apart: draw the curve only.
  const dense=knots.length>g.width/12;
  // While a table draft is shown, its points are a preview only: their
  // indices belong to the draft, not the committed map (PR #23 review).
  const previewOnly=!gesture&&!!b;
  for(const p of dense?[]:knots){
   const pt=shownMap.points[p.index],c=svgEl('circle',previewOnly?{cx:g.x(p.t),cy:Y(p.bpm),r:5,class:'tempo-point preview','data-preview-index':p.index,'aria-hidden':'true'}:{cx:g.x(p.t),cy:Y(p.bpm),r:5,class:'tempo-point'+(gesture?.index===p.index?' dragging':''),tabindex:'0',role:'button',
    'data-point-index':p.index,'aria-label':'Tempo point '+(p.index+1)+': beat '+formatExact(pt.beat)+', ♩ = '+formatExact(pt.bpm)+', '+INTERPOLATION_LABELS[pt.interpolation].toLowerCase()+(p.index===0?'. Drag up or down to change its tempo.':'. Drag to move; Delete removes it.')});
   c.append(svgEl('title',{},c.getAttribute('aria-label')));graph.append(c);
  }
  playheadLine=svgEl('line',{y1:0,y2:g.height,class:'tempo-playhead'});graph.append(playheadLine);lastHead=null;playhead();
  note.textContent=gesture?'Release to apply; Escape cancels.':previewOnly?'Showing the point draft: Apply or Revert it to edit in the lane.':dense?knots.length+' points in view: zoom in to edit them here, or use the table.':knots.length?'':'No tempo point in view; the curve shows the held tempo.';
 }
 function pointer(e){const r=graph.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top};}
 graph.addEventListener('pointerdown',e=>{
  if(e.button!==0||gesture)return;
  const m=map(),g=laneGeometry();if(!m||!g||!range)return;
  if(touched&&(e.altKey||e.target.closest?.('[data-preview-index]'))){message('Apply or revert the point draft before editing in the lane.',true);return;}
  const circle=e.target.closest?.('[data-point-index]');
  if(!circle){
   if(!e.altKey)return;
   e.preventDefault();
   const t=g.t(pointer(e).x);
   try{
    const snapped=snapBeat(t,m),beat=snapped??rationaliseBeat(secondsToBeat(m,t));
    run(planTempoMap(doc(),insertTempoPoint(m,beat),'Add tempo point'));message('');
   }catch(err){message(err.message,true);}
   return;
  }
  e.preventDefault();onLayout();
  const s=snapshot();
  gesture={id:e.pointerId,index:Number(circle.dataset.pointIndex),base:m,range,geometry:geometry(),revision:s.revision,generation:s.generation,candidate:null};
  graph.setPointerCapture(e.pointerId);circle.focus({preventScroll:true});
  addEventListener('keydown',escape,true);
 });
 graph.addEventListener('pointermove',e=>{
  if(gesture?.id!==e.pointerId)return;
  const g=laneGeometry(),{x,y}=pointer(e);if(!g)return;
  const m=gesture.base,t=g.t(x);
  try{
   let beat=undefined;
   if(gesture.index>0){
    let snapped=null;try{snapped=snapBeat(t,m);}catch{snapped=null;}
    beat=dragTempoPoint(m,gesture.index,secondsToBeat(m,t),snapped)??undefined;
   }
   const bpm=rationaliseBpm(yToBpm(Math.min(g.top+g.plotHeight,Math.max(g.top,y)),gesture.range,g.top,g.plotHeight));
   gesture.candidate=moveTempoPoint(m,gesture.index,{beat,bpm});
   rows=tempoRows(gesture.candidate).map(r=>({...r}));renderTable();
   $('rhythm-tempo-impact').textContent='Preview: '+affectedText(tempoChangeCounts(doc().project,m,gesture.candidate));
  }catch(err){$('rhythm-lane-note').textContent=err.message;}
  drawLane();
 });
 function finish(e){
  if(gesture?.id!==e.pointerId)return;
  const done=gesture;gesture=null;removeEventListener('keydown',escape,true);
  if(graph.hasPointerCapture(e.pointerId))graph.releasePointerCapture(e.pointerId);
  const s=snapshot();
  if(e.type!=='pointerup'||!done.candidate){resetDraft(map());drawLane();return;}
  if(s.revision!==done.revision||s.generation!==done.generation){message('The project changed during the drag; nothing was applied.',true);resetDraft(map());return;}
  const plan=planTempoMap(doc(),done.candidate,'Move tempo point');
  touched=false;
  if(plan)run(plan);else{resetDraft(map());drawLane();}
  graph.querySelector('[data-point-index="'+done.index+'"]')?.focus({preventScroll:true});
 }
 for(const type of ['pointerup','pointercancel','lostpointercapture'])graph.addEventListener(type,finish);
 function cancelGesture(announce=false){
  if(!gesture)return;
  const id=gesture.id;gesture=null;removeEventListener('keydown',escape,true);
  if(graph.hasPointerCapture(id))graph.releasePointerCapture(id);
  resetDraft(map());if(announce)message('Tempo point move cancelled.');
 }
 function escape(e){if(e.key!=='Escape')return;e.preventDefault();e.stopPropagation();cancelGesture(true);}
 graph.addEventListener('keydown',e=>{
  const c=e.target.closest?.('[data-point-index]');if(!c||e.isComposing)return;
  const i=Number(c.dataset.pointIndex),m=map();
  if(e.key==='Delete'||e.key==='Backspace'){
   e.preventDefault();e.stopPropagation();
   if(touched)return;
   if(i===0){message('The first tempo point anchors Start seconds and cannot be deleted.',true);return;}
   try{run(planTempoMap(doc(),removeTempoPoint(m,i),'Delete tempo point'));message('');}catch(err){message(err.message,true);}
   graph.querySelector('[data-point-index="'+Math.min(i,map().points.length-1)+'"]')?.focus({preventScroll:true});
  }else if(e.key==='Enter'||e.key===' '){e.preventDefault();e.stopPropagation();focusRow(i);}
 });
 graph.addEventListener('dblclick',e=>{const c=e.target.closest?.('[data-point-index]');if(c)focusRow(Number(c.dataset.pointIndex));});
 function focusRow(i){
  if(limited()){$('rhythm-tempo-points').focus();return;}
  const input=body.querySelector('[data-point-row="'+i+'"] [data-field="bpm"]');
  if(input){input.scrollIntoView({block:'nearest'});input.focus();input.select?.();}
 }

 // ---- Synchronisation ------------------------------------------------------------
 function sync(){
  const m=map();
  if(gesture){const s=snapshot();if(s.revision!==gesture.revision||s.generation!==gesture.generation)cancelGesture();}
  if(m!==base){
   const kept=tempoRows(m),discarded=touched&&(rows.length!==kept.length||rows.some((r,i)=>r.beat!==kept[i].beat||r.bpm!==kept[i].bpm||r.interpolation!==kept[i].interpolation));
   touched=false;resetDraft(m);
   if(discarded)message('The tempo map changed, so the point draft was reset.');
  }else if(!gesture)preview();
  renderMode();lastHead=null;playhead();
 }
 /** Whole-project replacement: discard drafts and gestures. */
 function reset(){cancelGesture();touched=false;base=undefined;message('');sync();}
 sync();
 return Object.freeze({sync,reset,draw:drawLane,playhead,cancel:()=>cancelGesture(),laneVisible:()=>laneOn&&expanded()});
}
