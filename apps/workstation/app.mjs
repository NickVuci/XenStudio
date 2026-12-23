import {installDrawTools,onToolTap} from './draw-tools.mjs';
import {tonnetzDocument} from './tonnetz.mjs';
import {lessonKey,lessonDocument,lessonNotes} from './lesson.mjs';
import {createMicrophone} from './microphone.mjs';
import {takeEnd,playTakes} from './take-audio.mjs';
import {hzToPitch,pitchToHz} from 'xencore';
import {
  createProject,createNote,createEvent,stretchedEvent,findEvent,projectDuration,MAX_POINTS,createPitchContourProject,
  isPitchAnchoredContour
} from 'xencore/music';
import {snapCollectionTime} from 'xencore/rhythm';
import {createXenTransport,MAX_STANDALONE_METRONOME_SECONDS} from 'xencore/transport';
import {
  formatTempoEditor,parseTempoEditor,createPitchDocument,encodePitchDocument,projectEventIds,createPitchWorkstationSession,
  nativeEventId,readTracks,trackRootHz,withNewEvents,assignInstrument,laneSelections,applyLaneChoice,tonalStyleKey,tonalStyleKeys,
  createTransactionalRecovery,queuePitchRecovery,laneChoiceChange,withGuideChange
} from 'xencore/project';
import {createXenAudioEngine,MIN_FREQUENCY,MAX_FREQUENCY} from '@nickvuci/xensound/engine';
import {PLAYBACK_PROFILES} from '@nickvuci/xensound/synthesis';
import {createTrackMix,soundPlayback,renderSong} from '@nickvuci/xensound/project';
import {createXenRoll,findNative,inspectorCommand,pitchSpan,viewportFromRanges,viewportRanges} from '../../xenroll/index.mjs';
import {DEFAULT_VIEW as DEFAULT_RHYTHM_VIEW} from './rhythm-view.mjs';
import {editingState,storedTimeText,anchorSummary,newAnchorText,snapState,hiddenText} from './rhythm-wording.mjs';

import {createPlaybackProfiles,LIVE_PROFILES} from './playback-profile.mjs';
import {createOverloadLog,overloadSummary,describeOverload,loadSummary,loadTrouble,forecastWarning} from './playback-health.mjs';
import {createSoundControls} from './sound-controls.mjs';
import {createTonalEditor} from './tonal-editor.mjs';
import {createTuningRail} from './tuning-rail.mjs';
import {createRhythmRail} from './rhythm-rail.mjs';
import {createRhythmReferences} from './rhythm-references.mjs';
import {createRhythmTempo} from './rhythm-tempo.mjs';
import {createGuidesPanel} from './guides-panel.mjs';
import {createTracksPanel,tuningPairs} from './tracks-panel.mjs';
import {createTransformEditor} from './transform-editor.mjs';
import {createEventIdentityEditor} from './event-identity-editor.mjs';
import {openRecoveryDatabase,createIndexedRecoveryStore} from './indexed-recovery-store.mjs';
// The gestures below move to XenRoll next, and these four imports with them.
import {drawCommand,moveCommand,resizeCommand} from '../../xenroll/commands.mjs';
import {resizeFromLeft,anchoredView} from '../../xenroll/precision.mjs';
import {selectionRect,marqueeIds,groupBounds} from '../../xenroll/selection.mjs';
import {node} from '../../xenroll/dom.mjs';
import {tooltipPosition,installControlHelp} from './tooltips.mjs';
import {installEvaluation} from './evaluation/ui.mjs';
import {createMidiPanel} from './midi-panel.mjs';

const $=id=>document.getElementById(id);
const minPitch=hzToPitch(MIN_FREQUENCY),maxPitch=hzToPitch(MAX_FREQUENCY);
const MIN_DURATION=.025;
let project=createProject(), selected=null, tool='note', gesture=null;
let selectedIds=new Set(),drawSelection=null;
// selected is the sole selected ID, never a hidden primary of a multi-selection.
function setSelection(ids){drawSelection=null;selectedIds=new Set(ids);selected=selectedIds.size===1?selectedIds.values().next().value:null;}
function eventCount(n){return n===1?'event':n+' events';}
let position=0,frame=0,mic=null,clipboard=null;
const viewportDirty=new Set();let viewportKey='',seekDraft=false;
const touchSelection=window.matchMedia('(pointer: coarse)');
const panPointers=new Map();
let panBase=null, overlapIds=[], inspectorEvent=null, inspectorRoot=null, inspectorFields=null;
let loadingRevision=0, durationCache=0;
const MAX_FILE_BYTES=32*1024*1024;
const evaluationParams=new URLSearchParams(location.search);
const testing=evaluationParams.get('xen-tests')==='1';
const scratchKey=evaluationParams.get('xen-recovery-sandbox');
const recoveryOnly=testing&&/^[a-zA-Z0-9-]{12,80}$/.test(scratchKey??'');
const lessonId=testing?null:lessonKey(evaluationParams.get('xen-lesson'),window.frameElement);
let lesson=null;
// A progression opens in a tab of its own, or in a frame of a page from the same origin.
const tonnetzLink=!testing&&(window.top===window||window.frameElement)&&location.hash.startsWith('#tonnetz=')?location.hash:null;
const recoveryName=tonnetzLink?'xen-tonnetz-recovery':lessonId?'xen-lesson-'+lessonId:recoveryOnly?'xen-evaluation-recovery-'+scratchKey:'xen-workstation-recovery';
let evaluation,refreshSystems;
const host=createPitchWorkstationSession(createPitchDocument({project:createPitchContourProject()}),{
 onChange({kind}){if(refreshSystems)queueMicrotask(refreshSystems);evaluation?.observe(kind);}
});
// All snapshots below are immutable derived views; no independent history.
const history=Object.freeze({snapshot(){const h=host.snapshot();return {...h,version:h.revision,value:Object.freeze({music:h.realized,anchored:h.value.project,rhythm:h.value.rhythm})};},
 undo:host.undo,redo:host.redo});
const canonical=()=>host.snapshot().value;
let soundControls=null;
let rhythmRail=null;
// Session-only rhythm functions and playback options; the rail is their only owner (B07-D14).
const rhythmView=()=>rhythmRail?.view()??DEFAULT_RHYTHM_VIEW;
let transformEditor=null,tonalEditor=null,tuningRail=null,guidesPanel=null,tracksPanel=null,identityEditor=null,tonalSnapCache=null;
// The piano roll. This page decides what it draws and snaps to, and which track is edited; everything about
// notes, guides and the view is the roll's. Until the gestures and the selection move there too, they are
// `live`: the roll looks at them here.
const roll=createXenRoll($('canvas'),{session:host,
 settings(){const v=rhythmView();return {timeGuides:v.guides,timeSnap:v.snap,newNotes:v.newAnchor,track:tracksPanel?.active().id};},
 extras:{end:()=>mic?.end()??0,events:()=>mic?.extents()??[]},
 navigators:{time:$('time-navigator'),pitch:$('pitch-navigator'),end(){try{return playbackEnd();}catch{return 0;}}},
 live:{get tool(){return tool;},get gesture(){return gesture;},get selection(){return selectedIds;},
  busy:()=>!!gesture||panPointers.size>0,cancel(){abortGesture();clearPan();}}
});
const svg=roll.element,{plot,x,timeAt,pitchAt,point,inside,fraction}=roll._.camera,{setView,render}=roll;
const {drawNotes:drawEvents,queueNotes:queueEvents,grid:guides}=roll._,hitCandidates=roll._.notes.at;
// What a panel is about to do, shown over the notes before it is applied.
function preview(className,name,limit=Infinity,onDraw=()=>{}){
 let events=null;
 const overlay=roll.addOverlay((layer,{path,visible,node})=>{
  const shown=(events??[]).slice(0,limit),inView=shown.filter(visible);
  layer.append(...inView.map(e=>node('path',{d:path(e),class:className,[name]:e.id})));
  onDraw(shown.length-inView.length);
 });
 return {show(next){if(next!==events){events=next;overlay.redraw();}},shown:()=>!!events};
}
const tonalPreview=preview('tonal-preview-ghost','data-tonal-ghost',128);
const transformPreview=preview('transform-preview-ghost','data-transform-ghost',Infinity,offscreen=>{
 $('transform-viewport-note').textContent=offscreen?offscreen+' preview event(s) outside the visible range; adjust the viewport to inspect them.':'';
});
const identityPreview=preview('identity-preview-ghost','data-identity-ghost');
let recovery=null,recoveryStore=null,recoveryTimer=null,recoveryQueued=false,recoveryBusy=false,recoveryInit=0;
let recoveryChannel=null;
function cancelRecoveryTimer(){if(recoveryTimer!==null){clearTimeout(recoveryTimer);recoveryTimer=null;}}
function queueRecovery(){
 if(testing&&!recoveryOnly)return;
 recoveryQueued=true;
 if(!recovery||recoveryBusy)return;
 try{queuePitchRecovery(host,recovery);recoveryQueued=false;cancelRecoveryTimer();const state=recovery.snapshot();
  if(state.available&&!state.pending&&!state.conflict)recoveryTimer=setTimeout(()=>void flushRecovery(),400);
 }catch(e){recoveryStatus({state:'error',message:'Recovery queue failed. Save a file manually.'});}
}
async function flushRecovery(){
 cancelRecoveryTimer();
 if(!recovery||recoveryBusy)return false;
 const active=recovery;
 try{const done=await active.flush();if(active===recovery){if(done)recoveryChannel?.postMessage('changed');recoveryControls();}return done;}
 catch{return false;}
}
const targetField={show:'rhythmVisible',snap:'rhythmTargets',click:'rhythmClick'};
// B.07.7d: the lanes' Show, Snap and Click choices are saved in the project
// (guides section). The session selectors used for drawing, snapping and
// clicks are derived from the document after every edit, undo, redo and load.
function syncLaneSelections(){
 const doc=host.snapshot().value,next={...laneSelections(doc)},now=host.snapshot().settings;
 // The active track's rhythm lane, when it has one, is the only lane snapped to.
 const lane=tracksPanel?.active().rhythm;
 if(lane&&(doc.rhythm?.grids??[]).some(g=>g.id===lane))for(const k of ['rhythmVisible','rhythmTargets'])next[k]=next[k].filter(p=>p.gridId===lane);
 if(['rhythmVisible','rhythmTargets','rhythmClick'].every(k=>JSON.stringify(now[k])===JSON.stringify(next[k])))return;
 host.configure(next);
}
let tempoEditorKey=null,rhythmReferences=null,rhythmTempo=null;
function protectUnload(e){e.preventDefault();e.returnValue='';}
function updateDocumentUI(){
  lesson?.sync();
  const h=history.snapshot();
  $('undo').disabled=!h.canUndo;$('redo').disabled=!h.canRedo;
  for(const [id,label] of [['undo',h.undoLabel],['redo',h.redoLabel]]){
    const verb=id==='undo'?'Undo':'Redo';
    const name=label?verb+': '+label:verb;
    $(id).dataset.help=name+' · '+(id==='undo'?'Ctrl/Cmd+Z':'Ctrl/Cmd+Shift+Z or Ctrl/Cmd+Y');$(id).setAttribute('aria-label',name);
  }
  $('edit-action').textContent=h.lastAction??'No editing actions';
  // The longest text is mirrored in .document-state-sizer (index.html) to keep the toolbar height fixed.
  $('save').classList.toggle('dirty',h.dirty);
  $('document-state').textContent=h.dirty?'Unsaved changes':'No changes since export/load';
  window.removeEventListener('beforeunload',protectUnload);
  if(h.dirty&&!testing)window.addEventListener('beforeunload',protectUnload);
}
function applyHistory({queue=true}={}){
  const h=history.snapshot();
  project=h.value.music;durationCache=projectDuration(project);
  const existing=new Set(project.events.map(e=>e.id));
  setSelection([...selectedIds].filter(id=>existing.has(id)));
  syncLaneSelections();syncRhythm();tonalEditor?.sync();tuningRail?.sync();guidesPanel?.sync();tracksPanel?.sync();identityEditor?.sync(selectedIds);transformEditor?.sync(selectedIds);
  updateDocumentUI();soundControls?.sync();
  if(queue)queueRecovery();
}
function assignPrepared(plan,label){
 const started=testing?performance.now():0;
 const previous=canonical();if(!host.commit(plan,label)){evaluation?.observe('ineffective');return false;}
 evaluation?.command(plan.kind);
 applyHistory();if(testing)evaluation?.timing('edit',performance.now()-started);return true;
}
function applyCommand(command,label){return assignPrepared(host.prepare(command),label);}
// Remember a visible grid when traversing a history boundary with no lanes.
const shownRhythms=new WeakMap();
function changeHistory(direction){
  abortGesture();stopPlayback();
  const before=canonical().rhythm;
  if(before)shownRhythms.set(before,rhythmView());
  if(history[direction]()){
    applyHistory();
    const previous=!before?.grids.length&&shownRhythms.get(canonical().rhythm);
    if(previous?.guides&&!$('rhythm-show').checked)$('rhythm-show').click();
    if(previous?.snap&&!$('rhythm-snap').checked)$('rhythm-snap').click();
    render();editNotice(history.snapshot().lastAction+'.');
  }
}
function restoreGuideDisplay(){
 const {value:d,settings:s}=host.snapshot();
 if(d.rhythm?.grids.length&&!$('rhythm-show').checked)$('rhythm-show').click();
 if(tracksPanel?.active().tuning)return;
 const refs=d.project.context?.collection.references??[];
 const added=refs.filter(r=>/^(?:equal-|just-|mos-|temperament-|edo|just)\d+(?:-\d+)?$/.test(r.id)&&!s.pitchVisible.some(p=>p.referenceId===r.id));
 if(added.length)configureTonal({pitchVisible:[...s.pitchVisible,...added.flatMap(r=>r.members.map(m=>({referenceId:r.id,memberId:m.id})))]});
}
function afterReplacement({queue=true}={}){
 clipboard=null;looping=false;$('loop').setAttribute('aria-pressed','false');$('track-settings').hidePopover();
 sharedPitch=null;mic?.reset();
 tonalEditor?.cancel();tuningRail?.cancel();identityEditor?.cancel();transformEditor?.cancel();const next=canonical();
 abortGesture();stopPlayback(true);soundControls?.stopPreview();audio.stopAll();lesson?.silence();setSelection([]);overlapIds=[];
 rhythmReferences?.invalidate();tempoEditorKey=null;rhythmRail?.reset();rhythmTempo?.reset();guidesPanel?.reset();tracksPanel?.reset();
 applyHistory({queue});viewportDirty.clear();roll.fit();syncViewportFields(true);
}
function allowReplacement(){
  if(mic?.hasTakes())return window.confirm('Replace this project and discard its audio takes? Save their WAV files first to keep them.');
  return !history.snapshot().dirty||window.confirm('Replace the current unsaved project? Export it first if you want to keep it.');
}
const trackMix=createTrackMix();
// Notes an overload policy skipped or cut short (Mobile profile): counted per run and always shown.
const overloadLog=createOverloadLog();
const audio=createXenAudioEngine({onError:e=>status('Audio: '+e.message,true),onOverload:entry=>{overloadLog.add(entry);showOverloadSoon();}});
// Sound starts from a tap or click where the browser requires one (phones, Safari, Firefox, a fresh
// Chrome): they refuse to start audio from a held touch. There a Turn on sound button, in the middle of
// the canvas, shows whenever audio is not running (on arrival, and again if the browser suspends it),
// and touch strokes do not try to start audio themselves. A browser that lets audio start without a
// tap (a probe context runs at once) keeps the old behaviour.
let lastPointerType='mouse';
const tapForSound=(()=>{
  try{const C=globalThis.AudioContext||globalThis.webkitAudioContext;if(!C)return false;
    const probe=new C(),needed=probe.state!=='running';probe.close?.().catch?.(()=>{});return needed;}
  catch{return true;}
})();
function soundOn(){return audio.getStatus().state==='running';}
function soundLocked(){return tapForSound&&!soundOn();}
function syncSoundButton(){const b=$('enable-sound'),hide=!soundLocked();if(b.hidden!==hide)b.hidden=hide;}
$('enable-sound').addEventListener('click',async()=>{
  // iPhone: play through the silent switch, as music apps do (Safari 17's Audio Session API).
  try{if(navigator.audioSession)navigator.audioSession.type='playback';}catch{}
  try{await audio.prepare({retryResume:true});status('Sound is on.');}
  catch(e){status('Audio: '+e.message,true);}
  syncSoundButton();
});
setInterval(syncSoundButton,500);syncSoundButton();
function clickOnlyEnabled(){const v=rhythmView();return v.click&&v.clickOnly;}
function clickEnd(){
 const end=rhythmView().clickEnd;
 if(!Number.isFinite(end)||end<=0||end>MAX_STANDALONE_METRONOME_SECONDS)throw new RangeError('Click-only end time must be greater than zero and at most 3600 seconds.');
 return end;
}
function playbackEnd(){return clickOnlyEnabled()?clickEnd():Math.max(durationCache,mic?.end()??0);}
function metronomeConfig(){
 const d=history.snapshot().value;
 if(!rhythmView().click||!d.rhythm)return null;
 const standalone=clickOnlyEnabled()?{standaloneEndSeconds:clickEnd()}:{};
 const selection=rhythmSelection('click');
 return {collection:d.rhythm,tempoMap:d.anchored.tempoMap,...standalone,options:{coincidence:rhythmView().coincidence,streams:d.rhythm.grids.map((e,i)=>({id:e.id,selection:selection.filter(s=>s.gridId===e.id),frequencyHz:Math.min(3000,660+i*110),accentHz:Math.min(4500,990+i*165)}))}};
}
let looping=false;
function setLoop(enabled){
 if(mic?.recording()&&enabled){status('Finish recording before looping.',true);return;}
 looping=enabled;$('loop').setAttribute('aria-pressed',String(enabled));
 if(transportActive())seek(transport.currentPosition());
}
$('loop').onclick=()=>setLoop(!looping);
const transport=createXenTransport({audio,getLoop:()=>looping&&!mic?.recording(),getMediaEnd:()=>mic?.end()??0,startMedia:(at,from)=>mic?.start(at,from,trackMix),
  prepareRun:soundPlayback(audio,canonical,{trackMix,onReport:()=>soundControls?.sync(),onForecast:(f,{fromSeconds})=>{const w=forecastWarning(f,fromSeconds);if(w)playbackStatus(w,true);}}),groupId:'transport',getMetronome:metronomeConfig,onChange:transportChanged,
  onNotice:()=>status('Playback timing warning: late note resumed at its current pitch.',true)});
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
// Hover feedback for cell snapping: the cell a click would fill (B.07.6 fix).
const snapCellLayer=roll._.layers.cell;
function hideSnapCell(){snapCellLayer.replaceChildren();}
function drawSnapCell(p){
  if(gesture||!['note','curve'].includes(tool)||!timeSnapEnabled()||!inside(p)){hideSnapCell();return;}
  try{
    const t=timeAt(p.x),start=cellStart(t),end=cellEnd(t,start+MIN_DURATION);
    const a=Math.max(plot.left,x(start)),b=Math.min(plot.right,x(end));
    if(!(b>a)){hideSnapCell();return;}
    const rect=snapCellLayer.firstChild??snapCellLayer.appendChild(node('rect',{class:'snap-cell'}));
    rect.setAttribute('x',a);rect.setAttribute('width',b-a);rect.setAttribute('y',plot.top);rect.setAttribute('height',plot.height);
    rect.dataset.start=String(start);rect.dataset.end=String(end);
  }catch{hideSnapCell();}
}
let noticeTimer;
function status(message,error=false,{edit=false}={}){
  const el=$('status');
  el.textContent=message;
  el.dataset.error=String(error);
  clearTimeout(noticeTimer);
  el.classList.toggle('quiet',edit&&!error);
  el.classList.add('notice');
  if(!edit||error)noticeTimer=setTimeout(()=>el.classList.add('quiet'),error?6500:2400);
  if(error)evaluation?.error(message);
}
function editNotice(message){status(message,false,{edit:true});}
function playbackStatus(message,error=false){$('playback-status').textContent=message;$('playback-status').dataset.error=String(error);if(error)status(message,true);}
function hz(p){return p===minPitch?MIN_FREQUENCY:p===maxPitch?MAX_FREQUENCY:pitchToHz(p);}
function fmt(n){return Number(n.toPrecision(5)).toString();}
// Cents above the first stable tonal root, or null when there are no roots.
function rootPitch(){const root=trackRootHz(canonical(),tracksPanel?.active().id);return root===null?null:hzToPitch(root);}
function fromRoot(pitch){const root=rootPitch();return root===null?'':' · '+(pitch-root).toFixed(3)+' cents from root';}
function rhythmSelection(kind){
 return host.snapshot().settings[targetField[kind]];
}
function timeSnapEnabled(){
 const d=history.snapshot().value;return rhythmView().snap&&!!d.rhythm&&rhythmSelection('snap').length>0;
}
function snapTime(t,options={}){
 const d=history.snapshot().value;if(!timeSnapEnabled())return t;
 const g=snapCollectionTime(d.rhythm,d.anchored.tempoMap,t,{selection:rhythmSelection('snap'),minSeconds:0,...options});
 if(!g)throw new RangeError('No eligible snap guide.');
 if(gesture?.guideBeats)gesture.guideBeats.set(g.seconds,g.beat);
 return g.seconds;
}
function syncTempoEditor(map,force=false){
 if(!force&&map===tempoEditorKey)return;
 tempoEditorKey=map;
 const fields=map?formatTempoEditor(map):{startSeconds:'0',points:'0 120 step'};
 $('rhythm-tempo-origin').value=fields.startSeconds.replace(/\/1$/,'');$('rhythm-tempo-points').value=fields.points;
}
function syncRhythm(){
 const d=history.snapshot().value,m=d.anchored?.tempoMap;
 rhythmRail?.sync();
 rhythmReferences?.sync();syncTempoEditor(m??null);rhythmTempo?.sync();
}
// Effects of a session rhythm function change. Silent changes come from
// reconciliation after an edit (e.g. the last grid was removed); the edit has
// already paused playback and redraws, as before.
function rhythmFunctionChanged(kind,{silent=false}={}){
 if(refreshSystems)queueMicrotask(refreshSystems);
 rhythmReferences?.sync();
 if(silent)return;
 if(kind==='guides'){render();guidesPanel?.sync();}
 else if(kind==='snap'||kind==='newAnchor'){abortGesture();hideSnapCell();drawEvents();syncRhythmSelection();}
 else if(kind==='click'||kind==='coincidence'){stopPlayback();playbackStatus('Metronome setting applied to next playback.');}
 else if(kind==='clickOnly'){abortGesture();stopPlayback(true);roll.drawNavigators();}
 else if(kind==='clickEnd'){abortGesture();stopPlayback(true);try{clickEnd();roll.drawNavigators();}catch(e){status(e.message,true);}}
}
function syncRhythmSelection(){
 // B.07.5: same enablement rules as before; each action states why it is
 // disabled or what it will do (rhythm-editing-model.mjs).
 const d=history.snapshot().value,chosen=d.anchored?.events.filter(e=>selectedIds.has(nativeEventId(e)))??[];
 const st=editingState(chosen,{mapped:!!d.anchored?.tempoMap,grids:d.rhythm?.grids.length??0,snapLevels:rhythmSelection('snap').length,timeSnap:rhythmView().snap,isBound:isPitchAnchoredContour});
 $('rhythm-anchor-state').textContent=st.state;
 for(const [id,key] of [['rhythm-beats','toBeats'],['rhythm-seconds','toSeconds'],['rhythm-quantize','quantize']]){
  $(id).disabled=!st[key].enabled;$(id+'-note').textContent=st.count?st[key].text:'';
 }
 $('rhythm-editing-reason').textContent=st.count?'':'Select notes to anchor or quantize them.';
 $('rhythm-new-anchor-help').textContent=newAnchorText(rhythmView().newAnchor,!!d.anchored?.tempoMap);
 const settings=host.snapshot().settings;
 $('rhythm-snap-state').textContent=snapState({time:rhythmView().snap&&!!d.rhythm,levels:rhythmSelection('snap'),pitch:settings.snapSource,pitchTargets:settings.pitchTargets.length});
}
function rhythmicEdit(label,fn){
 try{abortGesture();const plan=host.prepare(fn(history.snapshot().value));stopPlayback();if(assignPrepared(plan,label)){render();editNotice(label+'.');return true;}return false;}
 catch(err){status(label+': '+err.message,true);return false;}
}
$('rhythm-map-apply').addEventListener('click',()=>rhythmicEdit('Set tempo map',d=>({kind:'tempo',tempoMap:parseTempoEditor($('rhythm-tempo-origin').value,$('rhythm-tempo-points').value)})));
$('rhythm-map-reset').addEventListener('click',()=>syncTempoEditor(history.snapshot().value.anchored?.tempoMap??null,true));
for(const [id,anchor] of [['rhythm-beats','beats'],['rhythm-seconds','seconds']])$(id).addEventListener('click',()=>rhythmicEdit('Anchor to '+anchor,d=>({kind:'convert-time',ids:[...selectedIds],anchor,mode:'numerical'})));
$('rhythm-quantize').addEventListener('click',()=>rhythmicEdit('Quantize group onset',d=>({kind:'move-rhythm',ids:[...selectedIds],snap:true})));
function activeSnap(raw,min=minPitch,max=maxPitch){
 const s=host.snapshot(),source=s.settings.snapSource;
 if(source==='off')return {pitch:raw,source:'off'};
 if(tonalSnapCache?.context===s.value.project.context&&tonalSnapCache.settings===s.settingsRevision&&tonalSnapCache.raw===raw&&tonalSnapCache.min===min&&tonalSnapCache.max===max)return tonalSnapCache.guide;
 const guide=host.snap(raw,min,max);
 if(!guide)throw RangeError('No eligible tonal target.');
 tonalSnapCache={context:s.value.project.context,settings:s.settingsRevision,raw,min,max,guide};return guide;
}
// What the page says about the view, brought up to date each time the roll has been drawn.
let shownView=null;
roll.on('view',({rhythm,tuning,ms})=>{
 const {view,margins}=roll.geometry(),{settings}=host.snapshot(),info=[],changed=!!shownView&&Object.keys(view).some(key=>view[key]!==shownView[key]);
 shownView=view;
 // The exact bounds beside the roll, and the bars around it, line up with its plot.
 if(margins)for(const el of [$('plot-shell'),$('plot-shell').parentElement]){
  el.style.setProperty('--plot-top',margins.top+'px');el.style.setProperty('--plot-bottom',margins.bottom+'px');
 }
 if(margins)$('plot-shell').style.setProperty('--gutter',margins.left+'px');
 $('rhythm-density').textContent=rhythm.error?'Guides hidden: '+rhythm.error.message:hiddenText(rhythm.hidden);
 $('pitch-density').hidden=!tuning.dense;tonalEditor?.setGuides(tuning);
 if(tuning.dense)info.push('Dense tonal guides hidden at this zoom; zoom or hide members. Snap targets unchanged.');
 if(tuning.error)info.push('Tonal guides hidden: '+tuning.error);
 if(settings.snapSource==='tonal')info.push(settings.pitchTargets.length?'Tonal lock · '+settings.pitchTargets.length+' nominal targets.':'Tonal lock · no target selected; drawing cannot snap.');
 $('guide-info').textContent=info.join(' ');
 const time=fmt(view.start)+'–'+fmt(view.start+view.span)+' s';
 $('view').textContent=time+' · '+fmt(hz(view.low))+'–'+fmt(hz(view.low+view.range))+' Hz';$('time-range').textContent=time;
 syncViewportFields();rhythmTempo?.draw();rhythmReferences?.draw();refreshGridTooltip();
 if(changed&&!transportActive()){if(testing)evaluation?.timing('viewport',ms);evaluation?.observe('view');}
});
roll.on('timeline',({end,whole})=>{$('time-domain-end').textContent=fmt(end)+' s';$('time-domain-end').parentElement.hidden=whole;});
roll.on('notice',({message,error})=>status(message,error));
// Every panel that shows the selection or the notes follows the roll.
roll.on('notes',()=>{
  soundControls?.sync();
  $('delete').disabled=selectedIds.size===0;tracksPanel?.sync();syncClipboard();
  $('selection-menu').hidden=!project.events.length;
  if(!project.events.length)$('selection-menu').open=false;
  $('select-all').disabled=!project.events.length;$('fit-selection').disabled=!selectedIds.size;
  $('selection').textContent=selectedIds.size===0?'No selection':selectedIds.size===1?
    '1 event selected':selectedIds.size+' events selected';
  // Overlap cycling is for individual events, not a group operation.
  const ids=new Set(project.events.map(e=>e.id));
  overlapIds=overlapIds.filter(id=>ids.has(id));
  $('cycle-selection').hidden=tool!=='select'||selectedIds.size!==1||overlapIds.length<2;
  syncInspector();
});
function syncInspector(force=false){
  syncRhythmSelection();identityEditor?.sync(selectedIds);transformEditor?.sync(selectedIds);
  const e=selected?findEvent(project,selected):null;
  $('inspector').hidden=!e;
  if(!e){inspectorEvent=null;inspectorFields=null;
    const n=selectedIds.size;
    if(n>1){let first=Infinity,last=0,low=Infinity,high=-Infinity;
      for(const item of project.events)if(selectedIds.has(item.id)){first=Math.min(first,item.start);last=Math.max(last,item.start+item.duration);const b=pitchSpan(item);low=Math.min(low,b.low);high=Math.max(high,b.high);}
      $('selection-summary').textContent=n+' events · '+fmt(first)+'–'+fmt(last)+' s · '+fmt(hz(low))+'–'+fmt(hz(high))+' Hz'+anchorSummary(canonical().project.events.filter(e=>selectedIds.has(nativeEventId(e))));
    }else $('selection-summary').textContent=project.events.length+' events · '+fmt(durationCache)+' s';
    $('selection-summary').hidden=false;return;
  }
  $('selection-summary').hidden=true;
  $('event-stored').textContent=storedTimeText(findNative(canonical(),e.id));
  const root=rootPitch();
  if(!force&&e===inspectorEvent&&root===inspectorRoot)return;
  inspectorEvent=e;inspectorRoot=root;
  $('inspector-title').textContent=e.pitchCurve.length===1?'Selected note':'Selected curve';
  $('event-start').value=String(e.start);$('event-duration').value=String(e.duration);
  $('event-hz').value=String(hz(e.pitchCurve[0].pitch));$('event-gain').value=String(e.amplitude);
  // Capture the DOM's actual displayed strings, not a numeric round trip.
  // Firefox/WebKit may round valueAsNumber differently from String(binary64).
  inspectorFields=Object.fromEntries(['start','duration','hz','gain'].map(key=>[key,$('event-'+key).value]));
  $('event-relative').textContent=(root===null?'':(e.pitchCurve[0].pitch-root).toFixed(3)+' cents relative to root')+
    (e.pitchCurve.length>1?(root===null?'':' · ')+'First pitch transposes the whole curve; duration stretches it.':'');
}
// Sample in display pixels so fast strokes still cross short notes and curves.
// Defer the single deletion command until release. Pinch, Escape and pointer
// cancellation only discard the preview. Hit testing excludes other tracks.
function eraseTo(g,e){
  const from=g.lastPointer??e;
  const length=Math.hypot(e.clientX-from.clientX,e.clientY-from.clientY);
  const count=Math.max(1,Math.ceil(length/5));
  for(let i=1;i<=count;i++){
    const t=i/count;
    const p=point({clientX:from.clientX+(e.clientX-from.clientX)*t,clientY:from.clientY+(e.clientY-from.clientY)*t});
    if(!inside(p))continue;
    const id=hitCandidates(p,g.radius)[0];
    if(id)g.erased.add(id);
  }
  g.lastPointer={x:e.clientX,y:e.clientY,clientX:e.clientX,clientY:e.clientY};
  queueEvents();
}
function effectivePitch(raw){const g=gesture;const current=g?.tool==='note'?g.startPitch:(g?.previewEvents?.get(g.id)?.pitchCurve[0].pitch??g?.previewEvent?.pitchCurve[0].pitch);
 if(current!==undefined)return current;
 if(!['note','curve'].includes(tool))return raw;
 try{return activeSnap(raw).pitch;}catch{return raw;}
}
function readout(p){
  if(!inside(p))return;
  const raw=pitchAt(p.y),t=timeAt(p.x),g=gesture,pitch=effectivePitch(raw);
  const event=g?.draft??g?.previewEvents?.get(g.id)??g?.previewEvent;
  $('pointer-readout').textContent=t.toFixed(4)+' s · '+hz(pitch).toFixed(4)+' Hz'+fromRoot(pitch)+(event?' · Duration '+event.duration.toFixed(4)+' s':'');
}
// The floating tooltip uses literal pointer coordinates; if the active tool
// draws or moves at a different pitch, show that effective pitch separately.
let gridPointer=null;
function hideGridTooltip(){gridPointer=null;$('grid-tooltip').hidden=true;}
function refreshGridTooltip(){
 if(!gridPointer)return;
 const p=point(gridPointer),overlay=$('grid-tooltip');
 if(!inside(p)||!svg.contains(document.elementFromPoint(gridPointer.clientX,gridPointer.clientY))){hideGridTooltip();return;}
 const raw=pitchAt(p.y),effective=effectivePitch(raw);
 $('tooltip-time').textContent=timeAt(p.x).toFixed(4)+' s';
 $('tooltip-hz').textContent=hz(raw).toFixed(4)+' Hz';
 const extra=$('tooltip-effective');extra.hidden=Math.abs(raw-effective)<1e-7;
 if(!extra.hidden)extra.textContent=(gesture?.tool==='move'||gesture?.tool==='resize'?'Event: ':'Draw: ')+hz(effective).toFixed(4)+' Hz';
 const tonal=$('tooltip-tonal');let description='';
 if(['note','curve'].includes(tool)&&host.snapshot().settings.snapSource==='tonal'){try{description=guides.describe(activeSnap(raw));}catch(e){description=e.message;}}
 else{const tolerance=roll.view.range*8/Math.max(1,svg.getBoundingClientRect().height*390/440),nearest=guides.nearest(raw);if(nearest&&Math.abs(nearest.pitch-raw)<=tolerance)description=guides.describe(nearest);}
 tonal.hidden=!description;tonal.textContent=description;
 overlay.hidden=false;
 const where=tooltipPosition({x:gridPointer.clientX,y:gridPointer.clientY},{width:overlay.offsetWidth,height:overlay.offsetHeight},{width:innerWidth,height:innerHeight},{gap:gridPointer.pointerType==='touch'?24:14});
 overlay.style.left=where.x+'px';overlay.style.top=where.y+'px';
}
function trackGridPointer(e){if(panPointers.size)return;gridPointer={clientX:e.clientX,clientY:e.clientY,pointerType:e.pointerType};refreshGridTooltip();}
function drawCursor(options){
  roll.setPlayhead(position,options);
  $('position').textContent=position.toFixed(2)+' s';
  if(!seekDraft)$('seek').value=String(Number(position.toFixed(4)));
  rhythmTempo?.playhead(position);mic?.drawMarker();
}
function transportActive(){return ['playing','starting'].includes(transport.snapshot().state);}
function syncTransportControls(active=transportActive()){
  $('play').disabled=active;$('pause').disabled=!active;
  for(const id of ['sync-delay','apply-sync','reset-sync','profile-choice','calibrate-device'])$(id).disabled=active;
  updateSyncInfo();soundControls?.updateCost();
}
// Device calibration belongs to this browser, never the musical document.
const syncKey='xenroll.extra-output-delay-ms';
let syncSessionOnly=false;
function updateSyncInfo(){
  const reported=audio.outputLatency();
  $('sync-info').textContent=(Number.isFinite(reported)?'Browser buffering: '+Math.round(reported)+' ms. ':'Audio not initialized. ')+'Extra delay: '+audio.getAdditionalOutputDelayMs()+' ms.'+(syncSessionOnly?' Storage unavailable. Applies to this tab only.':'');
}
function applySyncDelay(value,remember=true){
  if(transportActive())return;
  try{
    audio.setAdditionalOutputDelayMs(value);
    $('sync-delay').value=String(value);
    if(remember&&!testing){
      try{localStorage.setItem(syncKey,String(value));syncSessionOnly=false;}
      catch{syncSessionOnly=true;}
    }
    updateSyncInfo();
  }
  catch(error){status('Audio sync: '+error.message,true);$('sync-delay').value=String(audio.getAdditionalOutputDelayMs());}
}
if(!testing){
  const linked=window.top===window?evaluationParams.get('xen-sync-ms'):null;
  let saved=null;
  try{saved=localStorage.getItem(syncKey);}catch{syncSessionOnly=true;}
  const valid=value=>value!==null&&value.trim()!==''&&Number(value)>=0&&Number(value)<=1000;
  if(valid(linked)){
    applySyncDelay(Number(linked));
    // Consume the calibration once so Reset also survives reloading this tab.
    const url=new URL(location.href);url.searchParams.delete('xen-sync-ms');
    try{window.history.replaceState(window.history.state,'',url);}catch{/* local file */}
  }else if(valid(saved))applySyncDelay(Number(saved),false);
}
$('audio-sync').addEventListener('toggle',updateSyncInfo);
// Playback profile and device calibration (XenSound G-3.3, G-0.5): this browser's setting, never the document.
const profiles=createPlaybackProfiles({audio,storage:testing?null:globalThis.localStorage,remember:!testing});
for(const id of LIVE_PROFILES){const o=document.createElement('option');o.value=id;o.textContent=PLAYBACK_PROFILES[id].label;$('profile-choice').append(o);}
function showProfile(){const id=profiles.current();$('profile-choice').value=id;$('profile-description').textContent=PLAYBACK_PROFILES[id].description;$('profile-info').textContent=profiles.summary();}
function applyProfileChoice(id){
  if(transportActive())return;
  try{profiles.apply(id);}catch(e){status('Playback profile: '+e.message,true);}
  showProfile();soundControls?.updateCost();
}
applyProfileChoice(profiles.current());
$('profile-choice').addEventListener('change',e=>applyProfileChoice(e.target.value));
$('calibrate-device').addEventListener('click',async()=>{
  if(transportActive())return;
  const button=$('calibrate-device');button.disabled=true;$('profile-info').textContent='Measuring this device (about 8 s, muted)…';
  try{const r=await profiles.calibrate();showProfile();status('Calibrated: this device held '+r.capacityVoices+' light voices ('+Math.round(r.capacityOVE)+' OVE).');}
  catch(e){status('Calibration: '+e.message,true);showProfile();}
  finally{button.disabled=transportActive();soundControls?.updateCost();}
});
// What playback gave up and how hard the audio thread works (XenSound Stage 1, 1.4). Overloads are shown
// in the status line (once per change, a quarter second apart) and listed in More > Playback profile;
// the load meter updates every second while playing and warns once per run when dropouts appear.
let overloadTimer=null,loadTimer=null,loadWarned=false,overloadShown='';
function showOverload(){
  overloadTimer=null;
  const counts=overloadLog.counts(),summary=overloadSummary(counts),entries=overloadLog.entries();
  // Report lines name each note by its start in the song (the realized project, seconds).
  const starts=new Map(entries.length?(history.snapshot().value.music?.events??[]).map(e=>[e.id,e.start]):[]);
  const noteStart=id=>Number.isFinite(starts.get(id))?starts.get(id):null;
  $('overload-report').hidden=!summary;
  $('overload-summary').textContent=summary??'';
  $('overload-list').replaceChildren(...entries.map(entry=>{const li=document.createElement('li');li.textContent=describeOverload(entry,noteStart);return li;}));
  if(summary&&summary!==overloadShown)playbackStatus(summary,true);
  overloadShown=summary??'';
}
function showOverloadSoon(){if(!overloadTimer)overloadTimer=setTimeout(showOverload,250);}
function showLoad(){
  const load=audio.getStatus().load;
  $('playback-load').textContent=loadSummary(load);
  if(loadTrouble(load)&&!loadWarned){loadWarned=true;status(loadSummary(load),true);}
}
function watchLoad(active){
  if(active&&!loadTimer){loadTimer=setInterval(showLoad,1000);}
  else if(!active&&loadTimer){clearInterval(loadTimer);loadTimer=null;showLoad();}
}
$('apply-sync').addEventListener('click',()=>applySyncDelay($('sync-delay').valueAsNumber));
$('reset-sync').addEventListener('click',()=>applySyncDelay(0));
$('sync-delay').addEventListener('keydown',e=>{
 if(e.key==='Enter'){e.preventDefault();applySyncDelay($('sync-delay').valueAsNumber);}
 else if(e.key==='Escape'){e.preventDefault();$('sync-delay').value=String(audio.getAdditionalOutputDelayMs());}
});
function transportChanged(info){
  position=info.position;
  const active=info.state==='playing'||info.state==='starting';
  if(!active)mic?.stopped();
  syncTransportControls(active);
  cancelAnimationFrame(frame);drawCursor();
  if(info.reason==='starting'){overloadLog.clear();audio.clearOverloadReport?.();loadWarned=false;showOverload();playbackStatus('Preparing audio…');}
  else if(info.reason==='playing'){playbackStatus('Playing.');frameTick();}
  else if(info.reason==='finished')playbackStatus('Playback finished.');
  else if(info.reason==='empty')playbackStatus('Draw a note or curve first.');
  else if(info.reason==='interrupted')playbackStatus('Audio interrupted. Press Play to resume.',true);
  else if(info.reason==='cancelled')playbackStatus('Audio cancelled. Press Play to resume.',true);
  else if(info.error)playbackStatus('Playback: '+info.error.message,true);
  else if(info.reason==='paused')playbackStatus('Paused.');
  else if(info.reason==='stopped')playbackStatus('Stopped.');
  else if(info.reason==='seek')playbackStatus('Position set.');
  evaluation?.observe(info.reason);
  watchLoad(active);
}
function stopPlayback(reset=false){
  if(reset)transport.stop();else if(transportActive())transport.pause();
}
function frameTick(){
  if(transport.snapshot().state!=='playing')return;
  position=transport.currentPosition();soundControls?.updateCost();
  drawCursor({follow:$('follow-playhead').checked||mic?.recording()});
  frame=requestAnimationFrame(frameTick);
}
async function play(){
  if(transportActive())return;
  try{
    if(!playbackEnd()){const hint='Draw a note or curve first, or enable click-only metronome.';playbackStatus(hint);status(hint);return;}
    if(mic?.recording()&&looping)setLoop(false);
    await transport.play(project);
  }catch(e){playbackStatus(e.message,true);}
}
function pausePlayback(){if(transportActive()){stopPlayback();playbackStatus('Paused.');}}
function togglePlayback(){if(transportActive())pausePlayback();else void play();}
function seek(t){
  if(!Number.isFinite(t)||t<0){status('Enter a finite, nonnegative playback position.',true);return;}
  const resume=['playing','starting'].includes(transport.snapshot().state);
  try{const end=playbackEnd();void transport.seek(Math.max(0,t),project);
  if(!resume||t>=end)playbackStatus('Position set.');}catch(e){playbackStatus(e.message,true);}
}
function abortGesture(keepCapture=false){
  if(!gesture)return;
  const g=gesture;gesture=null;cancelAnimationFrame(g.touchFrame);g.voice?.release();if(g.prepared)host.cancel(g.prepared);
  if(g.selectionBefore){setSelection(g.selectionBefore);drawSelection=g.drawBefore??null;overlapIds=g.overlapBefore;}
  if(g.tool==='seek'){void transport.seek(g.origin,project);playbackStatus('Seek cancelled.');}
  if(!keepCapture&&svg.hasPointerCapture(g.pointer))svg.releasePointerCapture(g.pointer);
  drawEvents();
}
function beginAudition(g,p){
  if(!$('audition').checked)return;
  if(lastPointerType!=='mouse'&&soundLocked())return;   // touch on a phone: sound starts from the button only
  try{g.voice=soundControls.startDraw(hz(p),g.tool==='move'?g.id:null,tracksPanel?.active().instrument,trackMix.level(tracksPanel?.active().id));}
  catch(e){status('Audition: '+e.message,true);}
}
function retune(g,p){
  if(!g.voice)return;
  try{g.voice.retuneHz(hz(p));}catch(e){status('Audition: '+e.message,true);}
}
function freshId(){
  let id;
  do{id=globalThis.crypto?.randomUUID?.()??'event-'+Date.now()+'-'+Math.random().toString(36).slice(2);}
  while(project.events.some(e=>e.id===id));
  return id;
}
// Cell snapping: with time snap on, a click or drag fills the grid cells the
// pointer covers. The onset is the guide at or before the pointer and the
// end the guide after it, so the note always sits under the mouse.
function cellStart(t){
  try{return snapTime(t,{direction:'previous'});}catch{return snapTime(t);}
}
function cellEnd(t,min){return snapTime(Math.max(t,min),{direction:'next',minSeconds:min});}
function createDraft(g){
  if(g.tool==='note'){
    if(!timeSnapEnabled()){
      const start=Math.min(g.startTime,g.lastTime),finish=Math.max(g.startTime,g.lastTime);
      return createNote({id:g.id,start,duration:Math.max(MIN_DURATION,finish-start),pitch:g.startPitch});
    }
    // Dragging right extends to the end of the pointer's cell; dragging left
    // starts at the pointer's cell and keeps the onset cell.
    const left=g.lastTime<g.rawStartTime,start=left?cellStart(g.lastTime):g.startTime;
    const finish=cellEnd(left?g.rawStartTime:g.lastTime,start+MIN_DURATION);
    return createNote({id:g.id,start,duration:finish-start,pitch:g.startPitch});
  }
  const last=g.points.at(-1);
  if(!timeSnapEnabled())return createEvent({id:g.id,start:g.startTime,duration:Math.max(MIN_DURATION,last.offsetSeconds),amplitude:.14,pitchCurve:g.points});
  // Sample the actual gesture, then map its entire trajectory onto the snapped
  // interval. Moving the onset earlier/later must not insert a held pitch or
  // discard the part drawn before the snapped onset.
  const min=g.startTime+MIN_DURATION;
  // When onset snaps forward, the raw pointer may still precede it. Query
  // at least the minimum release time so the next eligible guide exists.
  const end=cellEnd(g.rawStartTime+last.offsetSeconds,min);
  const duration=end-g.startTime;
  const pitchCurve=last.offsetSeconds===0?g.points:g.points.map((p,i)=>({
    offsetSeconds:i===g.points.length-1?duration:(p.offsetSeconds/last.offsetSeconds)*duration,pitch:p.pitch
  }));
  return createEvent({id:g.id,start:g.startTime,duration,amplitude:.14,pitchCurve});
}
function prepareGesture(g){
 const doc=canonical(),opts={snap:timeSnapEnabled(),selection:rhythmSelection('snap'),guideBeats:g.guideBeats};
 if(g.draft)g.prepared=host.prepare(drawCommand(doc,g.draft,rhythmView().newAnchor,opts));
 else if(g.previewEvent){
  g.prepared=host.prepare(resizeCommand(doc,g.original,g.side,g.previewEvent,opts));
  g.previewEvent=findEvent(g.prepared.realized,g.id);
 }else if(g.moveCommand){
  g.prepared=host.prepare(g.moveCommand);
  g.previewEvents=new Map(g.prepared.realized.events.filter(e=>g.originals.some(o=>o.id===e.id)).map(e=>[e.id,e]));
 }
}
function updateGesture(e){
  const g=gesture;if(!g||e.pointerId!==g.pointer)return;
  const p=point(e),t=timeAt(p.x),rawPitch=pitchAt(p.y);
  if(g.tool==='erase'){eraseTo(g,e);return;}
  if(g.tool==='seek'){g.target=t;position=t;drawCursor();return;}
  try{
    if(g.prepared)host.cancel(g.prepared);g.prepared=null;g.moveCommand=null;g.lastPointer={x:e.clientX,y:e.clientY};if(g.guideBeats){const onset=g.guideBeats.get(g.startTime);g.guideBeats.clear();if(onset!==undefined)g.guideBeats.set(g.startTime,onset);}
    const pitch=g.tool==='curve'?activeSnap(rawPitch).pitch:rawPitch;
    if(g.tool==='note'){g.lastTime=t;g.draft=createDraft(g);}
    else if(g.tool==='curve'){
      const offset=t-g.rawStartTime,last=g.points.at(-1);
      if(offset>last.offsetSeconds&&g.points.length<MAX_POINTS){
        g.points.push({offsetSeconds:offset,pitch});retune(g,pitch);
      }
      g.draft=createDraft(g);
    }else if(g.tool==='marquee'){
      if(Math.hypot(e.clientX-g.clientX,e.clientY-g.clientY)>=(g.touch?6:3))g.dragged=true;
      if(g.dragged){
        g.marquee=selectionRect(g.startTime,g.startPitch,t,rawPitch);
        setSelection(marqueeIds(project.events,g.marquee,g.additive?g.selectionBefore:[]));
      }
    }else if(g.tool==='toggle'){
      // A modifier click toggles membership; it cannot accidentally move music.
    }else if(g.tool==='move'){
      if(Math.hypot(e.clientX-g.clientX,e.clientY-g.clientY)>=(g.touch?6:3))g.dragged=true;
      if(g.dragged){
        if(g.touch&&!selectedIds.has(g.id))setSelection([g.id]);
        stopPlayback();
        g.moveCommand=moveCommand(canonical(),g.originals,g.original.pitchCurve[0].pitch,g.bounds,t-g.startTime,rawPitch-g.startPitch,
         {vertical:Math.abs(e.clientY-g.clientY)>=2,horizontal:e.clientX!==g.clientX,snap:timeSnapEnabled(),pitchSource:host.snapshot().settings.snapSource,pitchSnap:(p,min,max)=>activeSnap(p,min,max).pitch});
        g.previewEvents=null;
      }
    }else if(g.tool==='resize'){
      if(g.touch&&!g.dragged&&Math.abs(e.clientX-g.clientX)<4)return;
      g.dragged=true;
      if(e.clientX!==g.clientX)stopPlayback();
      const original=g.original,min=Math.min(MIN_DURATION,original.duration);
      let edge=g.side==='left'?original.start:original.start+original.duration;
      let target=edge+t-g.startTime;
      if(e.clientX!==g.clientX&&timeSnapEnabled()){
        target=g.side==='left'?snapTime(Math.max(0,Math.min(target,original.start+original.duration-min)),{maxSeconds:original.start+original.duration-min}):snapTime(Math.max(original.start+min,target),{minSeconds:original.start+min});
      }
      g.previewEvent=e.clientX===g.clientX?null:(g.side==='left'?resizeFromLeft(original,target,MIN_DURATION):stretchedEvent(original,Math.max(min,target-original.start)));
    }
    prepareGesture(g);if(g.tool==='move'&&g.previewEvents)retune(g,g.previewEvents.get(g.id).pitchCurve[0].pitch);g.error=null;readout(p);queueEvents();
  }catch(err){if(g.prepared)host.cancel(g.prepared);g.error=err;g.prepared=null;g.previewEvent=null;g.previewEvents=null;status(err.message,true);queueEvents();}
}
// Coalesce simultaneous contacts for pinch. A drag or tap resolves immediately.
function startTouch(g){
  if(gesture!==g)return;
  cancelAnimationFrame(g.touchFrame);gesture=null;
  beginStroke(g.contact);
  if(gesture)gesture.touchPoint=g.touchPoint;
}
svg.addEventListener('contextmenu',e=>{if(inside(point(e)))e.preventDefault();});
svg.addEventListener('pointerdown',e=>{
  lastPointerType=e.pointerType;
  if(e.button!==0&&!(e.button===2&&e.pointerType==='mouse'&&inside(point(e))))return;
  if(e.pointerType==='touch'){
    if(gesture?.touchPoint){
      const {pointer,touchPoint}=gesture;
      abortGesture(true);
      panPointers.set(pointer,touchPoint);
    }
    if(panPointers.size){
      e.preventDefault();hideGridTooltip();hideSnapCell();
      if(panPointers.size<2)beginPan(e);
      return;
    }
    if(gesture||!e.isPrimary)return;
    const p=point(e);
    if(tool!=='pan'||!inside(p)){
      e.preventDefault();svg.focus({preventScroll:true});svg.setPointerCapture(e.pointerId);
      const g=gesture={pointer:e.pointerId,tool:'touch',touchPoint:p,contact:e};
      if(inside(p)&&$('audition').checked&&(tool==='note'||tool==='curve')){
        // A touch cannot start audio on a phone; the Turn on sound button does (see tapForSound).
        if(soundLocked())status('Sound is off: tap Turn on sound to hear notes while you draw.');
        // Elsewhere, unlock audio on the original input, in parallel with touch recognition.
        else if(!soundOn())void audio.prepare({retryResume:true}).catch(()=>{});
      }
      g.touchFrame=requestAnimationFrame(()=>startTouch(g));
      return;
    }
  }
  if(gesture)return;
  beginStroke(e);
});
function beginStroke(e){
  const p=point(e);
  if(p.x>=plot.left&&p.x<=plot.right&&p.y>=0&&p.y<plot.top&&!panPointers.size){
    e.preventDefault();svg.focus({preventScroll:true});
    const snapshot=transport.snapshot(),resume=['playing','starting'].includes(snapshot.state);
    if(resume)stopPlayback();
    gesture={pointer:e.pointerId,tool:'seek',origin:snapshot.position,target:timeAt(p.x),resume};
    if(e.pointerType!=='touch')svg.setPointerCapture(e.pointerId);
    position=gesture.target;drawCursor();playbackStatus('Seeking…');return;
  }
  if(tool==='pan'&&e.button!==2){beginPan(e);return;}
  if(p.x<plot.left||p.x>plot.right||p.y>plot.bottom)return;
  e.preventDefault();svg.focus({preventScroll:true});
  if(p.y<plot.top)return;
  const t=timeAt(p.x),pitch=pitchAt(p.y);
  if(tool==='erase'||e.button===2){
    gesture={pointer:e.pointerId,tool:'erase',erased:new Set(),radius:e.pointerType==='touch'?10:6};
    eraseTo(gesture,e);
  }else if(tool==='select'){
    const selectionBefore=[...selectedIds],overlapBefore=overlapIds.slice();
    const touch=e.pointerType==='touch',additive=e.shiftKey||touch;
    const left=e.target.closest('[data-left-resize-id]')?.dataset.leftResizeId;
    const resize=e.shiftKey?null:left??e.target.closest('[data-resize-id]')?.dataset.resizeId;
    overlapIds=hitCandidates(p);
    const hit=resize??overlapIds[0];
    const common={pointer:e.pointerId,startTime:t,startPitch:pitch,clientY:e.clientY,clientX:e.clientX,
      selectionBefore,overlapBefore,additive,touch,guideBeats:new Map()};
    if(!hit){
      if(!additive)setSelection([]);
      gesture={...common,tool:'marquee'};
    }else if(e.shiftKey){
      gesture={...common,tool:'toggle',id:hit};
    }else{
      if(!touch&&!selectedIds.has(hit))setSelection([hit]);
      const original=findEvent(project,hit);
      const originals=selectedIds.has(hit)?project.events.filter(e=>selectedIds.has(e.id)):[original];
      gesture={...common,tool:resize?'resize':'move',side:left?'left':'right',id:hit,original,originals,bounds:groupBounds(originals)};
      if(!resize&&originals.length===1&&!transportActive())beginAudition(gesture,original.pitchCurve[0].pitch);
    }
  }else{
    const selectionBefore=[...selectedIds],overlapBefore=overlapIds.slice();
    let drawn;try{drawn=activeSnap(pitch).pitch;}catch(err){status(err.message,true);drawEvents();return;}
    const drawBefore=drawSelection;
    stopPlayback();setSelection([]);overlapIds=[];
    let onset;try{onset=timeSnapEnabled()?cellStart(t):t;}catch(err){status(err.message,true);return;}
    gesture={pointer:e.pointerId,tool,id:freshId(),startTime:onset,rawStartTime:t,lastTime:t,startPitch:drawn,selectionBefore,overlapBefore,drawBefore,
      points:[{offsetSeconds:0,pitch:drawn}],guideBeats:new Map()};
    try{
      if(timeSnapEnabled())snapTime(t);
      gesture.draft=createDraft(gesture);
      beginAudition(gesture,drawn);
      prepareGesture(gesture);
    }catch(err){abortGesture();status(err.message,true);return;}
  }
  if(e.pointerType!=='touch')svg.setPointerCapture(e.pointerId);
  drawEvents();
}
svg.addEventListener('pointermove',e=>{
  if(panPointers.size){
    if(panPointers.has(e.pointerId))movePan(e);
    return;
  }
  if(gesture?.pointer===e.pointerId&&gesture.touchPoint){
    gesture.touchPoint=point(e);
    if(gesture.tool==='touch'){
      const down=gesture.contact;
      if(Math.hypot(e.clientX-down.clientX,e.clientY-down.clientY)<4)return;
      startTouch(gesture);
    }
  }
  if(gesture)updateGesture(e);
  else{const p=point(e);readout(p);drawSnapCell(p);}
  trackGridPointer(e);
});
svg.addEventListener('pointerdown',trackGridPointer);
svg.addEventListener('pointerup',e=>{if(e.pointerType==='touch')hideGridTooltip();else trackGridPointer(e);});
for(const type of ['pointerleave','pointercancel','lostpointercapture'])svg.addEventListener(type,hideGridTooltip);
svg.addEventListener('pointerleave',hideSnapCell);svg.addEventListener('pointerdown',hideSnapCell);
window.addEventListener('scroll',hideGridTooltip,true);
window.addEventListener('blur',hideGridTooltip);
document.addEventListener('visibilitychange',hideGridTooltip);
document.addEventListener('pointerdown',e=>{if(!svg.contains(e.target))hideGridTooltip();},true);
svg.addEventListener('pointerup',e=>{
  if(panPointers.has(e.pointerId)){endPan(e);return;}
  if(gesture?.pointer===e.pointerId&&gesture.tool==='touch')startTouch(gesture);
  if(!gesture||gesture.pointer!==e.pointerId)return;
  if(!gesture.lastPointer||gesture.lastPointer.x!==e.clientX||gesture.lastPointer.y!==e.clientY)updateGesture(e);
  const g=gesture;gesture=null;
  if(g.error)g.voice?.release();else g.voice?.finish();
  if(g.tool==='seek'){
    if(svg.hasPointerCapture(e.pointerId))svg.releasePointerCapture(e.pointerId);
    void transport.seek(g.target,project);
    if(g.resume){try{if(g.target<playbackEnd())void transport.play(project);}catch(e){playbackStatus(e.message,true);}}
    return;
  }
  try{
    if(g.error)throw g.error;
    if(g.tool==='erase')deleteEvents([...g.erased]);
    else if(g.draft){if(!g.prepared)throw Error('Missing validated draw preview.');assignPrepared(g.prepared,'Draw event');setSelection([g.id]);drawSelection=g.id;editNotice('Event added.');}
    else if(g.touch&&g.tool==='marquee'&&!g.dragged){setSelection([]);overlapIds=[];}
    else if(g.tool==='toggle'||(g.touch&&!g.dragged&&(g.tool==='move'||g.tool==='resize'))){
      const ids=new Set(g.selectionBefore);if(!ids.delete(g.id))ids.add(g.id);setSelection(ids);
    }else if(g.tool==='move'){
      if(!g.dragged)setSelection([g.id]);
      else if(g.previewEvents&&g.prepared&&assignPrepared(g.prepared,'Move '+eventCount(g.originals.length)))
        editNotice(g.originals.length===1?'Event moved.':'Moved '+g.originals.length+' events.');
    }else if(g.previewEvent&&g.prepared&&assignPrepared(g.prepared,'Resize event'))editNotice('Event resized.');
  }catch(err){if(g.selectionBefore){setSelection(g.selectionBefore);drawSelection=g.drawBefore??null;overlapIds=g.overlapBefore;}status(err.message,true);}
  if(svg.hasPointerCapture(e.pointerId))svg.releasePointerCapture(e.pointerId);
  render();
});
svg.addEventListener('pointercancel',e=>{if(panPointers.has(e.pointerId))endPan(e);if(gesture?.pointer===e.pointerId)abortGesture();});
svg.addEventListener('lostpointercapture',e=>{if(panPointers.has(e.pointerId))endPan(e);if(gesture?.pointer===e.pointerId)abortGesture();});
touchSelection.addEventListener('change',updateToolHint);
function updateToolHint(){
 $('hint').textContent=tool==='note'?'Drag to draw a note.':tool==='curve'?'Draw a curve from left to right.':tool==='erase'?'Tap or swipe to erase notes on this track.':tool==='pan'?'Drag to pan; pinch to zoom.':touchSelection.matches?'Tap to toggle notes. Drag a box to add notes, or tap empty space to clear.':'Drag to select; Shift extends or toggles.';$('hint').title=$('hint').textContent;
}
const syncDrawTool=installDrawTools(setTool);
function setTool(next){
  syncDrawTool(next);
  hideSnapCell();
  if(next===tool)return;
  roll.stopNavigating();abortGesture();clearPan();
  // A just-drawn note is highlighted for quick edits, not a prior tap.
  if(next==='select'&&drawSelection&&touchSelection.matches)setSelection([]);
  tool=next;overlapIds=[];svg.classList.toggle('select',tool==='select');svg.classList.toggle('pan',tool==='pan');
  svg.classList.toggle('erase',tool==='erase');
  updateToolHint();
  drawEvents();refreshGridTooltip();
}
function syncClipboard(){
 const n=selectedIds.size,canSelect=tool==='select'&&project.events.length>0;
 const bar=$('clipboard-tools');
 // Keep the canvas geometry fixed until release, even on a wrapping phone layout.
 if(gesture)return;
 bar.hidden=!n&&!clipboard&&!canSelect;
 const count=n?n+' selected':canSelect?(touchSelection.matches?'Tap notes or drag a box':'Click notes or drag a box'):'';
 if($('quick-count').textContent!==count)$('quick-count').textContent=count;
 $('quick-count').hidden=!count;
 $('quick-select').hidden=!!n||!canSelect;
 for(const id of ['copy-notes','duplicate-notes','quick-delete','deselect']){
  $(id).hidden=$(id).disabled=!n;
 }
 $('paste-notes').hidden=$('paste-notes').disabled=!clipboard;
}
function selectedClip(){return {source:canonical(),ids:[...selectedIds]};}
function copyNotes(){
 if(!selectedIds.size)return;
 clipboard=selectedClip();syncClipboard();
 status('Copied '+eventCount(clipboard.ids.length)+'. Place the playhead and paste.');
}
function pasteNotes(duplicate=false){
 if(duplicate?!selectedIds.size:!clipboard)return;
 abortGesture();clearPan();stopPlayback();
 const clip=duplicate?selectedClip():clipboard,newIds=clip.ids.map(()=>freshId());
 try{
  const command=duplicate?{kind:'duplicate',...clip,newIds}:{kind:'paste',...clip,newIds,target:position};
  if(!applyCommand(command,(duplicate?'Duplicate ':'Paste ')+eventCount(newIds.length)))return;
  setTool('select');setSelection(newIds);overlapIds=[];
  const inserted=project.events.filter(e=>selectedIds.has(e.id));
  const first=Math.min(...inserted.map(e=>e.start)),last=Math.max(...inserted.map(e=>e.start+e.duration));
  const {view}=roll;if(first<view.start||last>view.start+view.span)setView({...view,start:Math.max(0,first-view.span*.08)});
  if(!duplicate)seek(last);
  render();editNotice((duplicate?'Duplicated ':'Pasted ')+eventCount(newIds.length)+'.');
 }catch(error){status(error.message,true);}
}
onToolTap($('copy-notes'),copyNotes);
onToolTap($('paste-notes'),()=>pasteNotes());
onToolTap($('duplicate-notes'),()=>pasteNotes(true));
onToolTap($('quick-select'),selectAll);
onToolTap($('quick-delete'),deleteSelected);
onToolTap($('deselect'),()=>{abortGesture();setSelection([]);overlapIds=[];drawEvents();});
function deleteEvents(ids){
  if(!ids.length)return;
  stopPlayback();
  applyCommand({kind:'delete',ids},'Delete '+eventCount(ids.length));overlapIds=[];
  editNotice(ids.length===1?'Event deleted.':'Deleted '+ids.length+' events.');
}
function deleteSelected(){
  abortGesture();if(!selectedIds.size)return;
  deleteEvents([...selectedIds]);render();
}
$('delete').addEventListener('click',deleteSelected);
function selectAll(){abortGesture();clearPan();setTool('select');setSelection(project.events.map(e=>e.id));overlapIds=[];drawEvents();}
$('select-all').addEventListener('click',selectAll);
onToolTap($('undo'),()=>changeHistory('undo'));
onToolTap($('redo'),()=>changeHistory('redo'));
$('play').addEventListener('click',()=>{abortGesture();clearPan();void play();});
$('pause').addEventListener('click',()=>{abortGesture();clearPan();pausePlayback();});
function stopAndReset(){seekDraft=false;roll.stopNavigating();abortGesture();clearPan();stopPlayback(true);soundControls?.stopPreview();audio.stopAll();lesson?.silence();playbackStatus('Stopped.');}
$('stop').addEventListener('click',stopAndReset);
$('center-playhead').addEventListener('click',()=>setView({...roll.view,start:Math.max(0,position-roll.view.span/2)}));
let priorPropertiesOpen=true;
function toggleCanvasFocus(){
 roll.stopNavigating();abortGesture();clearPan();
 const button=$('focus-canvas'),active=button.getAttribute('aria-pressed')==='true';
 if(active){document.querySelector('main').classList.remove('canvas-focus');$('selection-menu').open=priorPropertiesOpen;}
 else{priorPropertiesOpen=$('selection-menu').open;$('selection-menu').open=false;document.querySelector('main').classList.add('canvas-focus');}
 if(active)document.querySelector('.mixer-row').append($('clipboard-tools'));
 else document.querySelector('.roll-controls').prepend($('clipboard-tools'));
 lesson?.focus(!active);
 button.setAttribute('aria-pressed',String(!active));$('exit-focus').hidden=active;
 svg.focus({preventScroll:true});
}
$('exit-focus').onclick=toggleCanvasFocus;
$('focus-canvas').addEventListener('click',toggleCanvasFocus);
$('seek').addEventListener('input',()=>{seekDraft=true;});
function commitSeek(){const t=$('seek').valueAsNumber;seekDraft=false;abortGesture();seek(t);drawCursor();roll.drawNavigators();}
let skipSeekChange=false;
$('seek').addEventListener('change',()=>{if(!skipSeekChange)commitSeek();});
$('seek').addEventListener('blur',()=>{seekDraft=false;drawCursor();});
$('seek').addEventListener('keydown',e=>{if(e.key==='Enter'||e.key==='Escape'){
 e.preventDefault();skipSeekChange=true;
 if(e.key==='Enter'&&seekDraft)commitSeek();else{seekDraft=false;drawCursor();}
 $('seek').blur();skipSeekChange=false;svg.focus({preventScroll:true});
}});
$('audition').addEventListener('change',()=>{if(!$('audition').checked){gesture?.voice?.release();if(gesture)gesture.voice=null;audio.cancelGroup('draw');}});
document.addEventListener('keydown',e=>{
  // Modal and evaluation interactions must never edit or play the background project.
  if(e.defaultPrevented||e.isComposing||document.querySelector('dialog[open]')||e.target.closest?.('.evaluation-panel,.evaluation-links'))return;
  // Native activation belongs to every focused interactive control, not only contextual panels.
  if((e.code==='Space'||e.key===' '||e.key==='Enter')&&e.target.closest?.('button,summary,a[href]'))return;
  if(e.target.closest?.('input,textarea,select,[contenteditable]:not([contenteditable=false])'))return;
  if((e.ctrlKey||e.metaKey)&&!e.altKey&&!e.shiftKey){
    const key=e.key.toLowerCase();
    if((key==='c'||key==='d')&&selectedIds.size||key==='v'&&clipboard){
      e.preventDefault();
      if(!e.repeat){if(key==='c')copyNotes();else pasteNotes(key==='d');}
      return;
    }
  }
  if((e.ctrlKey||e.metaKey)&&!e.altKey&&e.key.toLowerCase()==='a'){
    e.preventDefault();if(!e.repeat)selectAll();return;
  }
  if((e.ctrlKey||e.metaKey)&&!e.altKey&&['z','y'].includes(e.key.toLowerCase())){
    e.preventDefault();changeHistory(e.shiftKey||e.key.toLowerCase()==='y'?'redo':'undo');return;
  }
  if(e.key==='Delete'||e.key==='Backspace'){e.preventDefault();if(!e.repeat)deleteSelected();return;}
  if(e.key==='Escape'&&document.querySelector(':popover-open'))return;
  if(e.key==='Escape'){e.preventDefault();if(roll.navigating()){roll.stopNavigating({revert:true});return;}if(gesture||panPointers.size){abortGesture();clearPan();}else{setSelection([]);overlapIds=[];drawEvents();}return;}
  if(!e.ctrlKey&&!e.metaKey&&!e.altKey){
    if(e.key.toLowerCase()==='l'){e.preventDefault();if(!e.repeat)setLoop(!looping);return;}
    const shortcuts={n:'note',c:'curve',v:'select',e:'erase',h:'pan'};
    if(shortcuts[e.key.toLowerCase()]){e.preventDefault();setTool(shortcuts[e.key.toLowerCase()]);}
    else if(e.code==='Space'||e.key===' '){e.preventDefault();if(!e.repeat){abortGesture();clearPan();togglePlayback();}}
    else if(e.key==='Home'){e.preventDefault();if(!e.repeat)stopAndReset();}
    else if(e.key.toLowerCase()==='t'&&!e.shiftKey){e.preventDefault();if(!e.repeat){if(innerWidth<=950&&rhythmRail.expanded())rhythmRail.toggle();tuningRail.toggle();}}
    else if(e.key.toLowerCase()==='r'&&!e.shiftKey){e.preventDefault();if(!e.repeat){if(innerWidth<=950&&tuningRail.expanded())tuningRail.toggle();rhythmRail.toggle();}}
    else if(e.key.toLowerCase()==='f'){e.preventDefault();if(!e.repeat){if(e.shiftKey)toggleCanvasFocus();else roll.fit();}}
    else if(e.key==='ArrowLeft'){e.preventDefault();roll.pan({time:-.2});}
    else if(e.key==='ArrowRight'){e.preventDefault();roll.pan({time:.2});}
    else if(e.key==='ArrowUp'){e.preventDefault();roll.pan({pitch:.2});}
    else if(e.key==='ArrowDown'){e.preventDefault();roll.pan({pitch:-.2});}
  }
});
function panMetrics(){
  const a=[...panPointers.values()],p=a[0],q=a[1]??p;
  // Measure pinch distance in screen pixels. SVG units are stretched on phones.
  const rect=svg.getBoundingClientRect();
  return {x:(p.x+q.x)/2,y:(p.y+q.y)/2,distance:Math.hypot((q.x-p.x)*rect.width/1000,(q.y-p.y)*rect.height/440)};
}
function resetPan(){panBase=panPointers.size?{...panMetrics(),view:roll.view}:null;}
function beginPan(e){
  const p=point(e);if((!panPointers.size&&!inside(p))||panPointers.size>=2)return;
  e.preventDefault();svg.focus({preventScroll:true});panPointers.set(e.pointerId,p);svg.setPointerCapture(e.pointerId);resetPan();
}
function movePan(e){
  panPointers.set(e.pointerId,point(e));
  // A lifted finger must not turn the remaining contact back into a stroke.
  if(!panBase||(tool!=='pan'&&panPointers.size<2))return;
  const m=panMetrics(),a=fraction(panBase),b=fraction(m),v=panBase.view;
  const scale=panPointers.size===2&&panBase.distance>0?panBase.distance/Math.max(1,m.distance):1;
  const span=clamp(v.span*scale,.25,roll._.camera.longest(v.span)),range=clamp(v.range*scale,120,roll._.camera.widest);
  setView(anchoredView(v,{timeFraction:a.t,pitchFraction:a.p,span,range,nextTimeFraction:b.t,nextPitchFraction:b.p}),{keep:true});
}
function endPan(e){panPointers.delete(e.pointerId);if(svg.hasPointerCapture(e.pointerId))svg.releasePointerCapture(e.pointerId);resetPan();}
function clearPan(){const ids=[...panPointers.keys()];panPointers.clear();panBase=null;for(const id of ids)if(svg.hasPointerCapture(id))svg.releasePointerCapture(id);}
for(const [id,fn] of Object.entries({'time-left':()=>roll.pan({time:-.4}),'time-right':()=>roll.pan({time:.4}),'time-in':()=>roll.zoom({time:.65}),'time-out':()=>roll.zoom({time:1/.65}),
 'axis-plus':()=>roll.zoom({pitch:.8}),'axis-minus':()=>roll.zoom({pitch:1.25}),fit:()=>roll.fit(),'fit-selection':()=>roll.fitSelection(),'fit-time':()=>roll.fit({axis:'time'}),
 'fit-pitch':()=>roll.fit({axis:'pitch'}),'reset-camera'(){roll.resetView();syncViewportFields(true);}}))$(id).addEventListener('click',fn);
svg.addEventListener('wheel',e=>{
  e.preventDefault();
  const p=point(e),f=fraction(p),zoom=e.ctrlKey||e.metaKey,delta=e.deltaY||e.deltaX;
  if(!delta)return;
  if(p.x>=plot.left&&p.x<=plot.right&&p.y<plot.top){if(zoom)roll.zoom({time:delta>0?1.12:1/1.12,at:f.t});else roll.pan({time:delta>0?.15:-.15});return;}
  if(p.x<plot.left&&p.y>=plot.top&&p.y<=plot.bottom){if(zoom)roll.zoom({pitch:delta>0?1.12:1/1.12,at:f.p});else roll.pan({pitch:delta>0?-.12:.12});return;}
  if((e.ctrlKey||e.metaKey)&&e.shiftKey)roll.zoom({pitch:e.deltaY>0?1.12:1/1.12,at:f.p});
  else if(e.ctrlKey||e.metaKey)roll.zoom({time:e.deltaY>0?1.12:1/1.12,at:f.t});
  else if(e.shiftKey||Math.abs(e.deltaX)>Math.abs(e.deltaY))roll.pan({time:(e.deltaX||e.deltaY)>0?.15:-.15});
  else roll.pan({pitch:e.deltaY>0?-.12:.12});
},{passive:false});
const rangeFields=[['view-start','start'],['view-end','end'],['view-low','lowHz'],['view-high','highHz']];
function syncViewportFields(force=false){
  const {view}=roll,key=[view.start,view.span,view.low,view.range].join('/');
  if(!force&&key===viewportKey)return;
  const r=viewportRanges(view);
  for(const [id,name] of rangeFields)if(force||!viewportDirty.has(id))$(id).value=String(Number(r[name].toPrecision(12)));
  if(force)viewportDirty.clear();viewportKey=key;
  updateRangeActions();
}
function updateRangeActions(){document.querySelector('.viewport-apply').hidden=!viewportDirty.size;}
for(const [id] of rangeFields){
  $(id).addEventListener('input',()=>{viewportDirty.add(id);updateRangeActions();});
  $(id).addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();$('viewport-form').requestSubmit();}else if(e.key==='Escape'){e.preventDefault();syncViewportFields(true);svg.focus({preventScroll:true});}});
}
$('reset-view').addEventListener('click',()=>syncViewportFields(true));
$('viewport-form').addEventListener('submit',e=>{
 e.preventDefault();
 try{
  const r=viewportRanges(roll.view);
  for(const [id,name] of rangeFields)if(viewportDirty.has(id))r[name]=$(id).valueAsNumber;
  const next=viewportFromRanges(r);
  setView(next,{explicit:true});syncViewportFields(true);status('View range updated.');
 }catch(error){status('View: '+error.message,true);}
});
$('cycle-selection').addEventListener('click',()=>{
  abortGesture();if(overlapIds.length<2)return;
  setSelection([overlapIds[(overlapIds.indexOf(selected)+1)%overlapIds.length]]);drawEvents();
});
$('reset-event').addEventListener('click',()=>syncInspector(true));
for(const [form,reset] of [['inspector',()=>syncInspector(true)]]){
 $(form).addEventListener('keydown',e=>{if(e.isComposing||!e.target.matches('input[type=number],input[type=text]'))return;
  if(e.key==='Enter'){e.preventDefault();$(form).requestSubmit();}
  else if(e.key==='Escape'){e.preventDefault();reset();svg.focus({preventScroll:true});}
 });
}
$('inspector').addEventListener('submit',e=>{
  e.preventDefault();const original=selected?findEvent(project,selected):null;if(!original)return;
  try{
    if(original!==inspectorEvent||!inspectorFields)throw Error('Stale inspector draft; reset the event fields.');
    const fields={};
    for(const [key,name] of [['start','start'],['duration','duration'],['hz','frequencyHz'],['gain','gain']]){
      const input=$('event-'+key);
      if(input.value!==inspectorFields[key])fields[name]=input.valueAsNumber;
    }
    const command=inspectorCommand(canonical(),original,fields,{snap:timeSnapEnabled(),selection:rhythmSelection('snap')});
    abortGesture();const plan=host.prepare(command);stopPlayback();assignPrepared(plan,'Numerical event edit');render();syncInspector(true);editNotice('Event updated.');
  }catch(error){status('Event: '+error.message,true);}
});
$('master-volume').addEventListener('input',()=>{
  const value=$('master-volume').valueAsNumber;audio.setMasterVolume(value);$('volume-value').textContent=Math.round(value*100)+'%';
});
function configureTonal(patch){
 abortGesture();host.configure(patch);tonalEditor?.sync();tuningRail?.sync();guidesPanel?.sync();identityEditor?.sync(selectedIds);transformEditor?.sync(selectedIds);render();
}
function downloadText(text,name){
 const type=name.endsWith('.csv')?'text/csv':name.endsWith('.txt')?'text/plain':'application/json';
 const url=URL.createObjectURL(new Blob([text],{type})),a=document.createElement('a');
 a.href=url;a.download=name;a.hidden=true;document.body.append(a);
 try{a.click();}catch(e){URL.revokeObjectURL(url);throw e;}finally{a.remove();}
 setTimeout(()=>URL.revokeObjectURL(url),60000);
}
function downloadBytes(bytes,name,type){
 const url=URL.createObjectURL(new Blob([bytes],{type})),a=document.createElement('a');
 a.href=url;a.download=name;a.hidden=true;document.body.append(a);
 try{a.click();}catch(e){URL.revokeObjectURL(url);throw e;}finally{a.remove();}
 setTimeout(()=>URL.revokeObjectURL(url),60000);
}
// MIDI export reads the committed document; it never edits it.
createMidiPanel({$,getDocument:()=>{abortGesture();return host.snapshot().value;},download:downloadBytes,status});
function exportWorkingCopy(){
 abortGesture();let token;
 try{
  token=host.beginSave();
  downloadText(token.text,'xen-workstation.json');
  if(!host.completeSave(token,{success:true}))throw Error('Export requested, but working document changed; baseline unchanged.');
  updateDocumentUI();queueRecovery();void flushRecovery();status(mic?.hasTakes()?'Project saved without audio takes. Save WAV from the microphone menu.':'Project export requested.');
 }catch(error){if(token)host.completeSave(token,{success:false});status('Export failed: '+error.message,true);}
}
// A trusted touch pointerup is itself a user activation. Some mobile taps
// deliver pointerup/touchend but suppress the compatibility click after scroll.
const saveButton=$('save');
let saveTouch=null,skipSaveClick=false;
saveButton.addEventListener('pointerdown',e=>{
  skipSaveClick=false;saveTouch=e.pointerType==='touch'&&e.isPrimary?{id:e.pointerId,x:e.clientX,y:e.clientY}:null;
});
saveButton.addEventListener('pointermove',e=>{
  if(saveTouch?.id===e.pointerId&&Math.hypot(e.clientX-saveTouch.x,e.clientY-saveTouch.y)>10)saveTouch=null;
});
saveButton.addEventListener('pointercancel',()=>{saveTouch=null;});
saveButton.addEventListener('pointerup',e=>{
  const g=saveTouch;saveTouch=null;
  if(!g||g.id!==e.pointerId||!e.isTrusted||Math.hypot(e.clientX-g.x,e.clientY-g.y)>10||!saveButton.contains(document.elementFromPoint(e.clientX,e.clientY)))return;
  skipSaveClick=true;exportWorkingCopy();
});
saveButton.addEventListener('click',e=>{
  if(skipSaveClick&&e.detail!==0){skipSaveClick=false;return;}
  skipSaveClick=false;exportWorkingCopy();
});
$('load').addEventListener('click',()=>{$('file').click();});
$('file').addEventListener('change',async()=>{
  const file=$('file').files?.[0];$('file').value='';
  if(!file)return;
  const request=++loadingRevision,baseVersion=host.snapshot().revision,token=host.beginLoad();
  status('Loading project…');
  try{
    if(file.size>MAX_FILE_BYTES)throw new RangeError('Project file exceeds 32 MiB.');
    const bytes=new Uint8Array(await file.arrayBuffer());
    if(request!==loadingRevision)return;
    if(host.snapshot().revision!==baseVersion){host.cancelLoad(token);status('Load cancelled; document changed while reading.');return;}
    // Preserve original bytes: File.text() silently replaces malformed UTF-8.
    const candidate=host.prepareLoad(token,bytes);
    if(!allowReplacement()){host.cancelLoad(candidate);status('Load cancelled; current project unchanged.');return;}
    try{host.commitLoad(candidate,{discardDirty:true});}catch(e){host.cancelLoad(candidate);throw e;}
    afterReplacement();restoreGuideDisplay();void flushRecovery();status('Project loaded.');
  }catch(e){host.cancelLoad(token);if(request===loadingRevision)status('Load: '+e.message,true);}
});
window.addEventListener('blur',()=>{roll.stopNavigating({revert:true});abortGesture();clearPan();});
window.addEventListener('pagehide',e=>{
  mic?.hide();
  void flushRecovery();roll.stopNavigating({revert:true});abortGesture();clearPan();stopPlayback();soundControls?.stopPreview();audio.stopAll();lesson?.silence();
  if(!e.persisted){transport.dispose();void audio.dispose().catch(()=>{});}
});
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){
    mic?.hide();void flushRecovery();
    const active=['playing','starting'].includes(transport.snapshot().state);
    roll.stopNavigating({revert:true});abortGesture();clearPan();if(active)stopPlayback();soundControls?.stopPreview();audio.stopAll();lesson?.silence();
    if(active)playbackStatus('Playback paused while hidden.');
  }
});
soundControls=createSoundControls({audio,document:canonical,selection:()=>selectedIds,
  commit(transform,label){
    abortGesture();stopPlayback();
    if(host.editSound(transform,label)){evaluation?.command('sound-edit');applyHistory();editNotice(label+'.');}
    else evaluation?.observe('ineffective');
  },notice:status});
identityEditor=createEventIdentityEditor(host,{
 onBegin:()=>{abortGesture();tonalEditor?.cancel();transformEditor?.cancel();},
 onCommit:(plan,label)=>{abortGesture();const changed=assignPrepared(plan,label);if(changed){stopPlayback();render();editNotice(label+'.');}},
 onPreview:identityPreview.show,onError:message=>status(message,true)
});
tonalEditor=createTonalEditor(host,{
 onBegin:()=>{abortGesture();identityEditor?.cancel();transformEditor?.cancel();},
 onCommit:(plan,label)=>{abortGesture();const changed=assignPrepared(plan,label);if(changed){stopPlayback();render();editNotice('Tonal reference transaction applied.');}},
 onSettings:configureTonal,
 onPreview:tonalPreview.show,
 onError:message=>status(message,true)
});
tuningRail=createTuningRail(host,{
 onBegin:()=>{abortGesture();tonalEditor?.cancel();identityEditor?.cancel();transformEditor?.cancel();},
 onCommit:(plan,label)=>{abortGesture();const changed=assignPrepared(plan,label);if(changed){stopPlayback();render();editNotice(label+'.');}},
 onSettings:configureTonal,
 onError:message=>status(message,true)
});
rhythmRail=createRhythmRail(host,{
 onCommit:(command,label)=>rhythmicEdit(label,()=>command),
 onFunctions:rhythmFunctionChanged,
 onLayout:()=>{abortGesture();clearPan();rhythmReferences?.cancelGesture();},
 onError:message=>status(message,true),
 onEditMain:()=>rhythmReferences.select('main'),
 onToggle:()=>{rhythmTempo?.cancel();rhythmTempo?.sync();rhythmTempo?.draw();rhythmReferences?.sync();rhythmReferences?.draw();},
 onSection:name=>{if(name==='references')rhythmReferences?.activate();}
});
const plotGeometry=()=>{const {view,client}=roll.geometry();return client&&{start:view.start,span:view.span,...client};};
rhythmReferences=createRhythmReferences({
 snapshot:()=>host.snapshot(),
 edit:rhythmicEdit,
 run:(plan,after)=>rhythmRail.run(plan,after),
 // One undoable guides edit: a lane's Show/Snap/Click choice or its style.
 choose:(change,label)=>{
  abortGesture();const d=host.snapshot().value;
  try{if(!host.editGuides(g=>applyLaneChoice(g,change,d),label))return;}catch(e){status(e.message,true);return;}
  if(change.style&&Object.hasOwn(change.style,'levels'))stopPlayback();
  applyHistory();render();editNotice(label+'.');
 },
 geometry:plotGeometry,
 expanded:()=>rhythmRail.expanded(),
 functions:()=>rhythmView(),
 onTempoLane:()=>{if(!rhythmRail.expanded())rhythmRail.open('references');$('rhythm-tempo-lane-toggle').click();rhythmReferences.sync();},
 onError:message=>status(message,true)
});
rhythmReferences.sync();
guidesPanel=createGuidesPanel({host,
 onGuides:()=>{applyHistory();render();},
 onReference:(plan,label)=>{abortGesture();if(assignPrepared(plan,label)){stopPlayback();render();editNotice(label+'.');}},
 onSettings:configureTonal,
 rhythmOn:()=>rhythmView().guides,
 turnRhythmOn:()=>{if(!$('rhythm-show').checked)$('rhythm-show').click();},
 openLanes:()=>{rhythmRail.open('references');$('rhythm-section-references').focus({preventScroll:false});},
 onError:message=>status(message,true)});
let sharedPitch=null;
tracksPanel=createTracksPanel({host,trackMix,selectedIds:()=>selectedIds,recording:id=>mic?.recordingOn(id),
 onEdit:label=>{applyHistory();render();editNotice(label+'.');},
 onActive:track=>{
  // A track's tuning is what is drawn and snapped to while it is active.
  const pairs=track.tuning?tuningPairs(host.snapshot().value.project.context,track.tuning):null;
  const {settings:s,value:d}=host.snapshot();
  let patch={trackRootHz:track.rootHz??null};
  if(pairs){
   sharedPitch??={pitchVisible:s.pitchVisible,pitchTargets:s.pitchTargets,snapSource:s.snapSource};
   Object.assign(patch,{pitchVisible:pairs,pitchTargets:pairs,snapSource:'tonal'});
  }else if(sharedPitch){
   const refs=d.project.context?.collection.references??[];
   const valid=p=>refs.some(r=>r.id===p.referenceId&&r.members.some(m=>m.id===p.memberId));
   const targets=sharedPitch.pitchTargets.filter(valid);
   Object.assign(patch,{pitchVisible:sharedPitch.pitchVisible.filter(valid),pitchTargets:targets,snapSource:targets.length?sharedPitch.snapSource:'off'});
   sharedPitch=null;
  }
  configureTonal(patch);
  mic?.selectTrack(track.id);
  syncLaneSelections();render();status('Editing on '+track.name+'.');
 },
 onError:message=>status(message,true)});
// Notes drawn while a track is active join it and play its instrument, in the same undo step.
host.onNewEvents((before,next)=>{
 const track=tracksPanel?.active();if(!track)return null;
 const old=new Set(projectEventIds(before.project)),added=projectEventIds(next.project).filter(id=>!old.has(id));
 if(!added.length)return null;
 const tracks=withNewEvents(next.tracks,track.id,added);
 let sound=next.sound;
 if(track.instrument&&next.sound?.instruments?.[track.instrument])sound=assignInstrument(next.sound,added,track.instrument);
 if(tracks===next.tracks&&sound===next.sound)return null;
 return createPitchDocument({...next,tracks,sound});
});
// B.07.4: point table, read-outs and the tempo lane. The lane shares the plot's
// measured time area (B07-D17); its snap targets are the active time-snap levels.
rhythmTempo=createRhythmTempo({
 snapshot:()=>host.snapshot(),
 run:plan=>rhythmRail.run(plan),
 geometry:plotGeometry,
 position:()=>position,
 snapBeat:(t,map)=>{const d=history.snapshot().value;if(!timeSnapEnabled())return null;return snapCollectionTime(d.rhythm,map,t,{selection:rhythmSelection('snap')})?.beat??null;},
 expanded:()=>rhythmRail.expanded(),
 onLayout:()=>{abortGesture();clearPan();rhythmReferences?.cancelGesture();},
 // Make room for the lane instead of squeezing the sections (view state only).
 onLane:on=>{if(on)rhythmRail.ensureHeight(300);},
 onError:message=>status(message,true)
});
transformEditor=createTransformEditor(host,{
 onBegin:()=>{abortGesture();identityEditor?.cancel();tonalEditor?.cancel();},
 onCommit:(plan,label)=>{abortGesture();const changed=assignPrepared(plan,label);if(changed){stopPlayback();render();editNotice(label+'.');}},
 onPreview:transformPreview.show,onError:message=>status(message,true)
});
mic=createMicrophone({audio,host,panelTracks:tracksPanel,track:()=>tracksPanel.active(),transport,position:()=>position,
 play,pause:()=>stopPlayback(),clickOnly:clickOnlyEnabled,roll,download:downloadBytes,status});
applyHistory({queue:false});render();updateDocumentUI();syncTransportControls();updateToolHint();
installControlHelp($('control-tooltip'));
function recoveryStatus(info){
 $('recovery-status').textContent=info.message;$('recovery-status').dataset.state=info.state;
 $('recovery-message').textContent=info.message;
 $('recovery-indicator').textContent=['pending','restore'].includes(info.state)?'•':(['error','conflict','unavailable'].includes(info.state)?'!':'');
 $('recovery-menu').querySelector('summary').dataset.help='Local recovery: '+info.message;
}
function recoveryControls(){
 const r=recovery?.snapshot(),pending=!!r?.pending,select=$('recovery-source'),old=select.value;
 const options=[];
 const describe=(label,info)=>label+(info?.corrupt?' (corrupt)':info?' · '+new Date(info.savedAt).toLocaleString()+' · '+(info.dirty?'unsaved':'saved'):'');
 if(pending&&r.current)options.push(['current',describe('Current generation',r.currentInfo)]);
 if(pending&&r.previous)options.push(['previous',describe('Previous generation',r.previousInfo)]);
 select.replaceChildren(...options.map(([value,label])=>{const o=document.createElement('option');o.value=value;o.textContent=label;return o;}));
 if(options.some(([value])=>value===old))select.value=old;
 $('recovery-source-label').hidden=!options.length||!!r?.conflict;
 $('restore-recovery').hidden=!options.length||!!r?.conflict;
 $('discard-recovery').hidden=!pending||!r?.available||r.conflict;
 $('export-recovery-raw').hidden=!(pending||r?.conflict);
 $('reopen-recovery').hidden=!(r?.conflict||!r?.available);
 for(const id of ['restore-recovery','discard-recovery','export-recovery-raw','reopen-recovery','recovery-source'])$(id).disabled=recoveryBusy;
}
async function connectRecovery(){
 if(testing&&!recoveryOnly)return;
 const generation=++recoveryInit;
 cancelRecoveryTimer();recovery?.dispose();recoveryStore?.close();recovery=null;recoveryStore=null;
 recoveryStatus({state:'initializing',message:'Opening local recovery…'});recoveryControls();
 try{
  if(!globalThis.crypto?.subtle||!globalThis.crypto?.randomUUID)throw Error('Recovery cryptography unavailable.');
  const db=await openRecoveryDatabase({name:recoveryName}),store=createIndexedRecoveryStore(db);
  if(generation!==recoveryInit){store.close();return;}
  recoveryStore=store;
  const next=await createTransactionalRecovery({store,onStatus:info=>{if(generation===recoveryInit)recoveryStatus(info);}});
  if(generation!==recoveryInit){next.dispose();store.close();return;}
  recovery=next;
  if(!next.snapshot().available)throw Error('Transactional recovery unavailable.');
  if(recoveryQueued||host.snapshot().dirty)queueRecovery();
 }catch{
  if(generation!==recoveryInit)return;
  recovery?.dispose();recoveryStore?.close();recovery=null;recoveryStore=null;
  recoveryStatus({state:'unavailable',message:'Recovery unavailable. Save files manually.'});
 }
 recoveryControls();
}
async function recoveryChanged(){
 if(!recovery||recoveryBusy)return;
 const active=recovery;
 try{const ok=await active.externalChange();if(!ok&&active===recovery)recoveryControls();}catch{}
}
if(!testing||recoveryOnly){try{recoveryChannel=new BroadcastChannel(recoveryName);recoveryChannel.onmessage=()=>void recoveryChanged();}catch{}}
window.addEventListener('focus',()=>void recoveryChanged());
$('restore-recovery').addEventListener('click',async()=>{
 if(recoveryBusy)return;
 const source=$('recovery-source').value;
 if(!allowReplacement())return;
 recoveryBusy=true;cancelRecoveryTimer();recoveryControls();
 try{
  if(recovery){
   const active=recovery,token=host.beginLoad();let candidate;
   try{
    const ticket=await active.read(source);
    if(!ticket){host.cancelLoad(token);return;}
    candidate=host.prepareValidatedLoad(token,ticket.value,{dirty:ticket.dirty});
    host.commitLoad(candidate,{discardDirty:true});
    // Publish the accepted in-memory state before awaiting storage I/O.
    // Any later edits are queued while acknowledgment is in flight.
    loadingRevision++;recoveryQueued=false;afterReplacement({queue:false});restoreGuideDisplay();
    let acknowledged=false;
    try{acknowledged=await active.acknowledge(ticket);}catch{}
    if(acknowledged){$('recovery-menu').open=false;recoveryChannel?.postMessage('changed');status('Working copy restored.');}
    else status('Working copy restored in memory; recovery acknowledgment failed. Save a file manually.',true);
   }catch(e){host.cancelLoad(candidate??token);throw e;}
  }
 }catch(e){status('Recovery: '+e.message,true);}
 finally{recoveryBusy=false;if(recoveryQueued)queueRecovery();recoveryControls();}
});
$('discard-recovery').addEventListener('click',async()=>{
 if(recoveryBusy||!recovery||!window.confirm('Discard the previous local recovery copy?'))return;
 recoveryBusy=true;cancelRecoveryTimer();recoveryControls();
 try{if(await recovery.discard({confirmed:true})){$('recovery-menu').open=false;recoveryChannel?.postMessage('changed');recoveryQueued=true;}}
 catch(e){status('Recovery: '+e.message,true);}
 finally{recoveryBusy=false;if(recoveryQueued)queueRecovery();recoveryControls();}
});
$('export-recovery-raw').addEventListener('click',()=>{
 try{const copies=recovery?recovery.capturedRawCopies():{indexed:null};
  const raw=JSON.stringify(copies);downloadText(raw,'xen-recovery-raw.json');status('Raw recovery export requested.');
 }catch(e){status('Recovery export: '+e.message,true);}
});
$('reopen-recovery').addEventListener('click',()=>{if(!recoveryBusy&&window.confirm('Reconnect recovery without replacing the working project? Existing copies require explicit restore or discard.'))void connectRecovery();});
// The recovery disclosure must not obstruct the existing controls.
{
 const menu=$('recovery-menu');
 document.addEventListener('pointerdown',e=>{if(menu.open&&!menu.contains(e.target))menu.open=false;},true);
 menu.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();menu.open=false;menu.querySelector('summary').focus();}});
}
if(testing&&!recoveryOnly)$('recovery-menu').hidden=true;
else void connectRecovery();

evaluation=installEvaluation({
 testing,recoveryOnly,download:downloadText,
 snapshot:()=>encodePitchDocument(canonical()),
 beforeListen(){stopAndReset();},
 readState(){
  const h=host.snapshot();
  return {doc:h.value,realized:h.realized,revision:h.revision,view:roll.view,transport:transport.snapshot()};
 },
 stateSummary(){
  const h=host.snapshot(),t=transport.snapshot();
  return {revision:h.revision,events:project.events.length,selected:selectedIds.size,dirty:h.dirty,
    references:h.value.project.context?.collection.references.length??0,
    grids:h.value.rhythm?.grids.length??0,instruments:Object.keys(h.value.sound?.instruments??{}).length,
    tool,transport:t.state,position:t.position,view:roll.view};
 },
 loadFixture(doc,initialView){
  if(!testing)throw Error('Test fixtures require the scratch workstation.');
  const token=host.beginLoad();
  try{host.commitLoad(host.prepareValidatedLoad(token,doc,{dirty:false}),{discardDirty:true});}
  catch(error){host.cancelLoad(token);throw error;}
  loadingRevision++;
  rhythmRail.reset({functions:true});
  setTool('note');afterReplacement({queue:false});
  if(initialView)setView(initialView,{explicit:true});
 }
});

import {watchDeployment} from './live-update.mjs';
if (!testing && !lessonId && typeof __XENCORE_BUILD__ !== 'undefined') {
  watchDeployment(__XENCORE_BUILD__, () => {
    // Keep the live session intact when a reload would discard work or history.
    const h = host.snapshot();
    if (mic?.busy() || !$('reference-editor').hidden || $('export-audio').disabled || h.dirty || h.canUndo || h.canRedo || h.generation || loadingRevision ||
        project.events.length || gesture || roll.navigating() || seekDraft || panPointers.size ||
        viewportDirty.size || transformPreview.shown() || tonalPreview.shown() || identityPreview.shown() ||
        recoveryBusy || recoveryQueued || recoveryTimer || !recovery ||
        transport.snapshot().state !== 'idle') return null;
    const r = recovery.snapshot();
    if (!r.available || r.conflict || r.pending || r.current) return null;
    return {view:roll.view,tool};
  }, saved => {
    if (['note','curve','select','erase','pan'].includes(saved.tool)) setTool(saved.tool);
    if (['start','span','low','range'].every(k => Number.isFinite(saved.view?.[k]))) {
      setView(saved.view,{explicit:true});
    }
  });
}



$('new-project').onclick=()=>{
 if(recoveryBusy||!allowReplacement())return;
 const token=host.beginLoad();
 try{
  const blank=createPitchDocument({project:createPitchContourProject()});
  host.commitLoad(host.prepareValidatedLoad(token,blank,{dirty:false}),{discardDirty:true});
  loadingRevision++;
  rhythmRail.reset({functions:true});setTool('note');afterReplacement();
  setView({start:0,span:8,low:hzToPitch(110),range:3600},{explicit:true});
  for(const menu of document.querySelectorAll('#commands details[open]'))if(menu.id!=='sound-advanced')menu.open=false;
  if(tuningRail.expanded())tuningRail.toggle();
  if(rhythmRail.expanded())rhythmRail.toggle();
  status('New project.');svg.focus();
 }catch(e){host.cancelLoad(token);status(e.message,true);}
};
$('export-audio').onclick=async()=>{
 const button=$('export-audio');
 button.disabled=true;button.textContent='Rendering…';
 try{
  const exported=canonical();
  // Recordings play beside the notes, at the levels the tracks had when the export began.
  const takes=mic.active(),levels=trackMix.snapshot();
  const wav=await renderSong(exported,{volume:$('master-volume').valueAsNumber,trackMix:levels,
   media:takes.length?{end:takeEnd(takes),start:(input,at)=>playTakes(input,takes,at,0,levels)}:null});
  downloadBytes(wav,'XenStudio.wav','audio/wav');status('Exported stereo WAV · 48 kHz');
  if(exported===canonical())lesson?.wav();
 }catch(e){status('Export: '+e.message,true);}
 finally{button.disabled=false;button.textContent='Download WAV';}
};

function guideChoice(kind,id,action,on){
 abortGesture();
 const {value:d,settings:s}=host.snapshot(),context=d.project.context;
 if(kind==='pitch'&&action==='snap'){
  const ref=context.collection.references.find(r=>r.id===(id==='tuning'&&context.collection.references.some(x=>x.id==='scale')?'scale':id));
  const targets=s.snapSource==='tonal'?s.pitchTargets.filter(p=>tonalStyleKey(p.referenceId,context)!==id):[];
  if(on)targets.push(...ref.members.map(m=>({referenceId:ref.id,memberId:m.id})));
  configureTonal({pitchTargets:targets,snapSource:targets.length?'tonal':'off'});
  return;
 }
 const label=(action==='show'?(on?'Show ':'Hide '):(on?'Lock to ':'Unlock '))+id;
 const master=action==='show'?$('rhythm-show'):$('rhythm-snap');
 if(kind==='beat'&&action==='snap'&&on&&tracksPanel?.active().rhythm&&tracksPanel.active().rhythm!==id){
  throw Error('This track uses another rhythm. Change its lane in Track before locking this one.');
 }
 const changed=host.editGuides(g=>{
  if(kind==='pitch')return withGuideChange(g,{kind:'tonal',id,style:{hidden:!on}},
    {tonalIds:tonalStyleKeys(context),rhythmIds:d.rhythm?.grids.map(e=>e.id)??[]});
  // The first lock must not silently enable all other lanes.
  const entries=master.checked?d.rhythm.grids.filter(e=>e.id===id):d.rhythm.grids;
  for(const entry of entries)g=applyLaneChoice(g,laneChoiceChange(d,entry.id,action,entry.id===id&&on),d);
  return g;
 },label);
 if(changed){applyHistory();render();editNotice(label+'.');}
 if(kind==='beat'&&on&&!master.checked)master.click();
 if(kind==='pitch'&&on&&!s.pitchVisible.some(p=>tonalStyleKey(p.referenceId,context)===id)){
  const ref=context.collection.references.find(r=>r.id===id);
  configureTonal({pitchVisible:[...s.pitchVisible,...ref.members.map(m=>({referenceId:id,memberId:m.id}))]});
 }
}
function commitGuide(proposal,id,editing){
 const before=host.snapshot().settings;
 const locked=editing&&before.pitchTargets.some(p=>p.referenceId===id);
 const label=(editing?'Edit ':'Add ')+id;
 abortGesture();
 if(!assignPrepared(host.prepareReference(proposal.context,proposal.options),label))return;
 stopPlayback();
 const ref=proposal.context.collection.references.find(r=>r.id===id);
 const pairs=ref.members.map(m=>({referenceId:id,memberId:m.id}));
 const replace=items=>[...items.filter(p=>p.referenceId!==id),...pairs];
 configureTonal({pitchVisible:replace(before.pitchVisible),...(locked?{pitchTargets:replace(before.pitchTargets)}:{})});
 render();editNotice(label+'.');
}

import {installSystems} from './systems.mjs';
refreshSystems=installSystems({host,commit:commitGuide,choice:guideChoice,pitch:tuningRail,rhythm:rhythmRail,lanes:rhythmReferences,focus:toggleCanvasFocus,status});

// A same-origin lesson owns the exercise controls. All editing, playback,
// history and project serialization still use the normal workstation session.
if(lessonId){
 window.openXenStudioLesson=window.openXenRollLesson=(json,ui)=>{
  if(lesson)throw Error('This exercise is already open.');
  const config=JSON.parse(json),doc=lessonDocument(lessonId,config);
  const token=host.beginLoad();
  try{
   host.commitLoad(host.prepareValidatedLoad(token,doc,{dirty:false}),{discardDirty:true});
  }catch(error){host.cancelLoad(token);throw error;}
  loadingRevision++;
  rhythmRail.reset({functions:true});setTool('note');afterReplacement({queue:false});restoreGuideDisplay();
  if(doc.rhythm&&!$('rhythm-snap').checked)$('rhythm-snap').click();
  const pairs=tuningPairs(doc.project.context,'tuning');
  if(pairs?.length)configureTonal({pitchVisible:pairs,pitchTargets:pairs,snapSource:'tonal'});
  setView({start:0,span:config.bars*240/config.tempo,low:hzToPitch(config.tuning.referenceHz)-135,range:1500},{explicit:true});
  for(const id of ['new-project','save','load'])$(id).hidden=true;
  let previous,voice;
  lesson={
   focus:ui.focus,wav:ui.wav,
   silence(){if(voice){voice.release();voice=null;ui.drone(false);}},
   sync(){
    if(previous===canonical())return;
    previous=canonical();
    if(lessonId!=='ji-lab')ui.notes(lessonNotes(host.snapshot()));
   }
  };
  render();lesson.sync();
  return Object.freeze({
   drone(){
    if(voice)return lesson.silence();
    voice=audio.startVoiceHz(config.tuning.referenceHz,{groupId:'lesson-drone',gain:.05});
    ui.drone(true);
   },
   save(write){
    abortGesture();
    const token=host.beginSave();
    try{write(token.text);}catch(error){host.completeSave(token,{success:false});throw error;}
    host.completeSave(token,{success:true});
    updateDocumentUI();queueRecovery();void flushRecovery();
   }
  });
 };
}

// Only the initial navigation can import a progression. No hashchange or
// message handler can replace an open composition. Use the native Play gesture
// (including on iOS) and keep all ordinary editing and export controls.
if(tonnetzLink){
 try{
  const doc=tonnetzDocument(tonnetzLink);
  const token=host.beginLoad();
  try{host.commitLoad(host.prepareValidatedLoad(token,doc,{dirty:false}),{discardDirty:false});}
  catch(error){host.cancelLoad(token);throw error;}
  loadingRevision++;
  afterReplacement({queue:false});restoreGuideDisplay();
  if(!$('rhythm-snap').checked)$('rhythm-snap').click();
  roll.fit();setView({...roll.view,span:Math.max(.25,durationCache*1.07)},{explicit:true});
  const names=readTracks(doc.tracks).map(t=>t.name);
  setTimeout(()=>status((names.length>1?names.slice(0,-1).join(', ')+' and '+names.at(-1)+' are':names[0]+' is')+' ready. Press Play.'),0);
 }catch(error){
  setTimeout(()=>status('Tonnetz import failed. '+error.message,true),0);
 }
}
