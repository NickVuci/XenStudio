import {installDrawTools,onToolTap} from './draw-tools.mjs';
import {tonnetzDocument} from './tonnetz.mjs';
import {lessonKey,lessonDocument,lessonNotes} from './lesson.mjs';
import {createMicrophone} from './microphone.mjs';
import {createPlayheadClock} from './playhead-clock.mjs';
import {playbackTimer,projectMediaSession,requestPlayback} from './background-playback.mjs';
import {soundRecovery} from './sound-recovery.mjs';
import {takeEnd,playTakes} from './take-audio.mjs';
import {hzToPitch,pitchToHz} from 'xencore';
import {
  createProject,findEvent,projectDuration,createPitchContourProject,
  isPitchAnchoredContour
} from 'xencore/music';
import {snapCollectionTime} from 'xencore/rhythm';
import {createXenTransport,MAX_STANDALONE_METRONOME_SECONDS} from 'xencore/transport';
import {
  formatTempoEditor,parseTempoEditor,createPitchDocument,encodePitchDocument,projectEventIds,createPitchWorkstationSession,
  nativeEventId,readTracks,eventsOf,withSongChange,withTrackChange,trackRootHz,withNewEvents,assignInstrument,laneSelections,applyLaneChoice,tonalStyleKey,tonalStyleKeys,
  createTransactionalRecovery,queuePitchRecovery,laneChoiceChange,withGuideChange
} from 'xencore/project';
import {createXenAudioEngine,MIN_FREQUENCY,MAX_FREQUENCY} from '@nickvuci/xensound/engine';
import {PLAYBACK_PROFILES} from '@nickvuci/xensound/synthesis';
import {createTrackMix,soundPlayback,renderSong} from '@nickvuci/xensound/project';
import {createXenRoll,findNative,inspectorCommand,pitchSpan,viewportFromRanges,viewportRanges} from 'xenroll';
import {DEFAULT_VIEW as DEFAULT_RHYTHM_VIEW} from './rhythm-view.mjs';
import {editingState,storedTimeText,anchorSummary,newAnchorText,snapState,hiddenText} from './rhythm-wording.mjs';

import {createPlaybackProfiles,LIVE_PROFILES} from './playback-profile.mjs';
import {createOverloadLog,overloadSummary,describeOverload,loadSummary,loadTrouble,forecastWarning} from './playback-health.mjs';
import {createSoundControls} from './sound-controls.mjs';
import {createTonalEditor} from './tonal-editor.mjs';
import {createTuningSettings} from './tuning-settings.mjs';
import {createRhythmRail} from './rhythm-rail.mjs';
import {createRhythmReferences} from './rhythm-references.mjs';
import {createRhythmTempo} from './rhythm-tempo.mjs';
import {createGuidesPanel} from './guides-panel.mjs';
import {createTracksPanel,createTrackColours,tuningPairs} from './tracks-panel.mjs';
import {createTransformEditor} from './transform-editor.mjs';
import {createEventIdentityEditor} from './event-identity-editor.mjs';
import {openRecoveryDatabase,createIndexedRecoveryStore} from './indexed-recovery-store.mjs';
import {installControlHelp} from './tooltips.mjs';
import {installEvaluation} from './evaluation/ui.mjs';
import {createMidiPanel} from './midi-panel.mjs';

const $=id=>document.getElementById(id);
const minPitch=hzToPitch(MIN_FREQUENCY),maxPitch=hzToPitch(MAX_FREQUENCY);
let project=createProject();
let position=0,frame=0,mic=null;
const viewportDirty=new Set();let viewportKey='',seekDraft=false;
const touchSelection=window.matchMedia('(pointer: coarse)');
let inspectorEvent=null, inspectorRoot=null, inspectorFields=null;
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
// The preview of the dev branch shares the browser's storage with the live Studio. It keeps working copies of its own, since
// what it writes may be something that the live one can't read yet.
const onDev=isPreview();
const recoveryName=(onDev?'xen-dev-':'')+(tonnetzLink?'xen-tonnetz-recovery':lessonId?'xen-lesson-'+lessonId:recoveryOnly?'xen-evaluation-recovery-'+scratchKey:'xen-workstation-recovery');
if(onDev)document.title='XenStudio dev';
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
let transformEditor=null,tonalEditor=null,tuningSettings=null,guidesPanel=null,tracksPanel=null,identityEditor=null;
// The piano roll. This page decides what it draws and snaps to, and which track is edited; everything about
// notes, guides, gestures, the selection and the view is the roll's.
const roll=createXenRoll($('canvas'),{session:host,keys:false,
 settings(){const v=rhythmView();return {timeGuides:v.guides,timeSnap:v.snap,newNotes:v.newAnchor,track:tracksPanel?.active().id};},
 extras:{end:()=>mic?.end()??0,events:()=>mic?.extents()??[]},
 navigators:{time:$('time-navigator'),pitch:$('pitch-navigator'),end(){try{return playbackEnd();}catch{return 0;}}},
 audition(hz,{id,pointerType}){
  if(!$('audition').checked||id&&transportActive())return null;
  if(pointerType!=='mouse'&&soundLocked())return null;   // touch on a phone: sound starts from the button only
  const track=tracksPanel?.active();
  const voice=drawVoice=soundControls.startDraw(hz,id,track?.instrument,trackMix.level(track?.id));
  // Turning audition off in the middle of a stroke silences the rest of it.
  return {retuneHz(next){if(voice===drawVoice)voice.retuneHz(next);},finish:()=>voice.finish(),release:()=>voice.release()};
 }
});
let drawVoice=null;
const {setView,render,setTool}=roll,focusRoll=()=>roll.element.focus({preventScroll:true});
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
  $('save').classList.toggle('dirty',h.dirty);
  $('document-state').textContent=h.dirty?'Unsaved changes':'No changes';
  window.removeEventListener('beforeunload',protectUnload);
  if(h.dirty&&!testing)window.addEventListener('beforeunload',protectUnload);
}
function applyHistory({queue=true}={}){
  const h=history.snapshot();
  project=h.value.music;durationCache=projectDuration(project);
  syncLaneSelections();syncRhythm();tonalEditor?.sync();tuningSettings?.sync();guidesPanel?.sync();tracksPanel?.sync();identityEditor?.sync(roll.selection);transformEditor?.sync(roll.selection);
  updateDocumentUI();soundControls?.sync();
  if(queue)queueRecovery();
}
// Everything beside the roll follows an edit here, whether a panel or the roll made it.
function committed({kind,changed,started}){
 if(!changed){evaluation?.observe('ineffective');return;}
 evaluation?.command(kind);
 applyHistory();if(testing)evaluation?.timing('edit',performance.now()-started);
}
function assignPrepared(plan,label,options){
 const started=performance.now(),changed=host.commit(plan,label,options);
 committed({kind:plan.kind,changed,started});return changed;
}
// Remember a visible grid when traversing a history boundary with no lanes.
const shownRhythms=new WeakMap();
function changeHistory(direction){
  roll.cancel();stopPlayback();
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
 looping=false;$('loop').setAttribute('aria-pressed','false');$('track-settings').hidePopover();
 sharedPitch=viewOf=null;trackView.clear();mic?.reset();
 tonalEditor?.cancel();tuningSettings?.cancel();identityEditor?.cancel();transformEditor?.cancel();
 roll.cancel();stopPlayback(true);soundControls?.stopPreview();audio.stopAll();lesson?.silence();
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
const tapForSound=(()=>{
  try{const C=globalThis.AudioContext||globalThis.webkitAudioContext;if(!C)return false;
    const probe=new C(),needed=probe.state!=='running';probe.close?.().catch?.(()=>{});return needed;}
  catch{return true;}
})();
const wakeSound=soundRecovery(audio,syncSoundButton);
function soundOn(){return audio.getStatus().state==='running';}
function soundLocked(){return (tapForSound||wakeSound.needsTap())&&!soundOn();}
function syncSoundButton(){const b=$('enable-sound'),hide=!soundLocked();if(b.hidden!==hide)b.hidden=hide;}
async function turnOnSound(){
  requestPlayback();
  try{await audio.prepare({retryResume:true});wakeSound.started();}finally{syncSoundButton();}
}
$('enable-sound').addEventListener('click',async()=>{
  try{await turnOnSound();status('Sound is on.');}catch(e){status('Audio: '+e.message,true);}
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
const timer=playbackTimer(audio);
const mediaSession=projectMediaSession({play,pause:pausePlayback,stop:stopAndReset});
const transport=createXenTransport({audio,setTimer:timer.setTimer,clearTimer:timer.clearTimer,getLoop:()=>looping&&!mic?.recording(),getMediaEnd:()=>mic?.end()??0,startMedia:(at,from)=>mic?.start(at,from,trackMix),
  prepareRun:soundPlayback(audio,canonical,{trackMix,onReport:()=>soundControls?.sync(),onForecast:(f,{fromSeconds})=>{const w=forecastWarning(f,fromSeconds);if(w)playbackStatus(w,true);}}),groupId:'transport',getMetronome:metronomeConfig,onChange:transportChanged,
  onNotice:()=>status('Playback timing warning: late note resumed at its current pitch.',true)});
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
 else if(kind==='snap'||kind==='newAnchor'){roll.cancel();render();syncRhythmSelection();}
 else if(kind==='click'||kind==='coincidence'){stopPlayback();playbackStatus('Metronome setting applied to next playback.');}
 else if(kind==='clickOnly'){roll.cancel();stopPlayback(true);roll.drawNavigators();}
 else if(kind==='clickEnd'){roll.cancel();stopPlayback(true);try{clickEnd();roll.drawNavigators();}catch(e){status(e.message,true);}}
}
function syncRhythmSelection(){
 // B.07.5: same enablement rules as before; each action states why it is
 // disabled or what it will do (rhythm-editing-model.mjs).
 const d=history.snapshot().value,chosen=d.anchored?.events.filter(e=>roll.selection.has(nativeEventId(e)))??[];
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
 try{roll.cancel();const plan=host.prepare(fn(history.snapshot().value));stopPlayback();if(assignPrepared(plan,label)){render();editNotice(label+'.');return true;}return false;}
 catch(err){status(label+': '+err.message,true);return false;}
}
$('rhythm-map-apply').addEventListener('click',()=>rhythmicEdit('Set tempo map',d=>({kind:'tempo',tempoMap:parseTempoEditor($('rhythm-tempo-origin').value,$('rhythm-tempo-points').value)})));
$('rhythm-map-reset').addEventListener('click',()=>syncTempoEditor(history.snapshot().value.anchored?.tempoMap??null,true));
for(const [id,anchor] of [['rhythm-beats','beats'],['rhythm-seconds','seconds']])$(id).addEventListener('click',()=>rhythmicEdit('Anchor to '+anchor,d=>({kind:'convert-time',ids:[...roll.selection],anchor,mode:'numerical'})));
$('rhythm-quantize').addEventListener('click',()=>rhythmicEdit('Quantize group onset',d=>({kind:'move-rhythm',ids:[...roll.selection],snap:true})));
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
 syncViewportFields();rhythmTempo?.draw();rhythmReferences?.draw();
 if(changed&&!transportActive()){if(testing)evaluation?.timing('viewport',ms);evaluation?.observe('view');}
});
roll.on('timeline',({end,whole})=>{$('time-domain-end').textContent=fmt(end)+' s';$('time-domain-end').parentElement.hidden=whole;});
roll.on('notice',({message,error,edit})=>status(message,error,{edit}));
roll.on('editstart',()=>stopPlayback());
roll.on('edit',committed);
roll.on('tool',({tool})=>{if(tool!=='hand')chordTool?.stop();syncDrawTool(tool!=='hand'?tool:chordTool?.on?'chord':'note');updateToolHint();});
roll.on('clipboard',()=>syncClipboard());
roll.on('pointer',({time,pitch,note})=>{
 $('pointer-readout').textContent=time.toFixed(4)+' s · '+hz(pitch).toFixed(4)+' Hz'+fromRoot(pitch)+(note?' · Duration '+note.duration.toFixed(4)+' s':'');
});
// A finger came down to draw. Where the browser allows it, that is the moment to start the sound.
roll.on('press',()=>{
 if(!$('audition').checked)return;
 // A touch cannot start audio on a phone; the Turn on sound button does (see tapForSound).
 if(soundLocked())status('Sound is off: tap Turn on sound to hear notes while you draw.');
 else if(!soundOn())void audio.prepare({retryResume:true}).catch(()=>{});
});
// Scrubbing the ruler: playback waits, and goes on from the new place if it was running.
let scrub=null;
roll.on('seek',({phase,time})=>{
 if(phase==='jump'){seek(time);return;}
 if(phase==='start'){scrub={origin:transport.snapshot().position,resume:transportActive()};if(scrub.resume)stopPlayback();playbackStatus('Seeking…');}
 if(phase==='start'||phase==='move'){position=time;showPosition();return;}
 const {origin,resume}=scrub;scrub=null;
 if(phase==='cancel'){void transport.seek(origin,project);playbackStatus('Seek cancelled.');return;}
 void transport.seek(time,project);
 if(resume){try{if(time<playbackEnd())void transport.play(project);}catch(e){playbackStatus(e.message,true);}}
});
// Every panel that shows the selection or the notes follows the roll.
const colourTracks=createTrackColours(roll.element);
roll.on('notes',()=>{
  colourTracks(host.snapshot().value.tracks,tracksPanel?.active().id);
  soundControls?.sync();
  $('delete').disabled=roll.selection.size===0;tracksPanel?.sync();syncClipboard();
  $('select-all').disabled=$('select-all-tracks').disabled=!project.events.length;$('select-all-tracks').hidden=readTracks(canonical().tracks).length<2;$('fit-selection').disabled=!roll.selection.size;
  $('selection').textContent=roll.selection.size===0?'No selection':roll.selection.size===1?
    '1 event selected':roll.selection.size+' events selected';
  $('cycle-selection').hidden=!roll.overlapping;
  syncInspector();
});
// The one selected note, or null when there is none or more than one.
function selectedNote(){return roll.selection.size===1?findEvent(project,[...roll.selection][0]):null;}
function syncInspector(force=false){
  syncRhythmSelection();identityEditor?.sync(roll.selection);transformEditor?.sync(roll.selection);
  const e=selectedNote();
  $('inspector').hidden=!e;
  if(!e){inspectorEvent=null;inspectorFields=null;
    const n=roll.selection.size;
    if(n>1){let first=Infinity,last=0,low=Infinity,high=-Infinity;
      for(const item of project.events)if(roll.selection.has(item.id)){first=Math.min(first,item.start);last=Math.max(last,item.start+item.duration);const b=pitchSpan(item);low=Math.min(low,b.low);high=Math.max(high,b.high);}
      $('selection-summary').textContent=n+' events · '+fmt(first)+'–'+fmt(last)+' s · '+fmt(hz(low))+'–'+fmt(hz(high))+' Hz'+anchorSummary(canonical().project.events.filter(e=>roll.selection.has(nativeEventId(e))));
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
function showPosition(display=position){
  $('position').textContent=display.toFixed(2)+' s';
  if(!seekDraft)$('seek').value=String(Number(position.toFixed(4)));
  rhythmTempo?.playhead(display);mic?.drawMarker();hexBoard?.position(display);
}
function drawCursor(options,display=position){roll.setPlayhead(display,options);showPosition(display);}
function transportActive(){return ['playing','starting'].includes(transport.snapshot().state);}
function syncTransportControls(active=transportActive()){
  $('play').disabled=active;$('pause').disabled=!active;
  for(const id of ['sync-delay','apply-sync','reset-sync','profile-choice','calibrate-device'])$(id).disabled=active;
  updateSyncInfo();soundControls?.updateCost();
}
// Device calibration belongs to this browser, never the musical document.
const syncKey='xenroll.extra-output-delay-ms';
let syncSessionOnly=false,syncDelayMs=0;
const playheadClock=createPlayheadClock();
function updateSyncInfo(){
  const reported=audio.outputLatency();
  $('sync-info').textContent=(Number.isFinite(reported)?'Browser buffering: '+Math.round(reported)+' ms. ':'Audio not initialized. ')+'Extra delay: '+syncDelayMs+' ms.'+(syncSessionOnly?' Storage unavailable. Applies to this tab only.':'');
}
function applySyncDelay(value,remember=true){
  if(transportActive())return;
  try{
    if(!Number.isFinite(value)||Math.abs(value)>1000)throw Error('Enter a delay between −1000 and 1000 ms.');
    // An advance affects only the drawing. Advancing the transport could truncate audio.
    audio.setAdditionalOutputDelayMs(Math.max(0,value));
    syncDelayMs=value;
    $('sync-delay').value=String(value);
    if(remember&&!testing){
      try{localStorage.setItem(syncKey,String(value));syncSessionOnly=false;}
      catch{syncSessionOnly=true;}
    }
    updateSyncInfo();
  }
  catch(error){status('Audio sync: '+error.message,true);$('sync-delay').value=String(syncDelayMs);}
}
if(!testing){
  const linked=window.top===window?evaluationParams.get('xen-sync-ms'):null;
  let saved=null;
  try{saved=localStorage.getItem(syncKey);}catch{syncSessionOnly=true;}
  const valid=value=>value!==null&&value.trim()!==''&&Number(value)>=-1000&&Number(value)<=1000;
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
  if(active&&!loadTimer){loadTimer=setInterval(()=>{showLoad();soundControls?.updateCost();},1000);}
  else if(!active&&loadTimer){clearInterval(loadTimer);loadTimer=null;showLoad();}
}
$('apply-sync').addEventListener('click',()=>applySyncDelay($('sync-delay').valueAsNumber));
$('reset-sync').addEventListener('click',()=>applySyncDelay(0));
$('sync-delay').addEventListener('keydown',e=>{
 if(e.key==='Enter'){e.preventDefault();applySyncDelay($('sync-delay').valueAsNumber);}
 else if(e.key==='Escape'){e.preventDefault();$('sync-delay').value=String(syncDelayMs);}
});
function transportChanged(info){
  if(info.reason==='starting'&&!mic?.recording())requestPlayback();
  timer.sync(info.state==='playing');
  mediaSession(info,mic?.recording());
  position=info.position;
  const active=info.state==='playing'||info.state==='starting';
  if(!active)mic?.stopped();
  syncTransportControls(active);
  cancelAnimationFrame(frame);drawCursor();
  if(info.reason==='starting'){overloadLog.clear();audio.clearOverloadReport?.();loadWarned=false;showOverload();playbackStatus('Preparing audio…');}
  else if(info.reason==='playing'){playbackStatus('Playing.');playheadClock.reset(position);frame=requestAnimationFrame(frameTick);}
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
  const sample=transport.snapshot();
  if(sample.state!=='playing')return;
  position=sample.position;
  const display=playheadClock.read(sample,performance.now(),looping,Math.max(0,-syncDelayMs));
  drawCursor({follow:$('follow-playhead').checked||mic?.recording()},display);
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
function togglePlayback(){if(practice?.on){practice.press();return;}if(transportActive())pausePlayback();else void play();}
function seek(t){
  if(!Number.isFinite(t)||t<0){status('Enter a finite, nonnegative playback position.',true);return;}
  const resume=['playing','starting'].includes(transport.snapshot().state);
  try{const end=playbackEnd();void transport.seek(Math.max(0,t),project);
  if(!resume||t>=end)playbackStatus('Position set.');}catch(e){playbackStatus(e.message,true);}
}
touchSelection.addEventListener('change',updateToolHint);
function updateToolHint(){
 const {tool}=roll;
 $('hint').textContent=tool==='hand'?'Tap to add a note or choose one. Drag a note to move it.':tool==='note'?'Drag to draw a note.':tool==='curve'?'Draw a curve from left to right.':tool==='erase'?'Tap or swipe to erase notes on this track.':tool==='pan'?'Drag to pan; pinch to zoom.':touchSelection.matches?'Tap to toggle notes. Drag a box to add notes, or tap empty space to clear.':'Drag to select; Shift extends or toggles.';$('hint').title=$('hint').textContent;
}
// Chord is the hand tool of a phone with a chord in it (chord-tool.mjs).
let chordTool=null,hexBoard=null,chordBook=null,practice=null;
const syncDrawTool=installDrawTools(tool=>{
 if(tool==='chord'){const quietly=roll.tool==='erase';chordTool?.start({quietly});setTool('hand');}
 else{chordTool?.stop();setTool(tool);}
});
/** Every note on the active track, since the others can't be picked by hand either, or on all tracks when asked for. */
function selectNotes({everyTrack=false}={}){
 const d=canonical(),ids=projectEventIds(d.project);
 if(roll.tool!=='hand')roll.setTool('select');
 roll.select(everyTrack?ids:eventsOf(d.tracks,tracksPanel.active().id,ids));
}
let noteKeys=null;
function syncClipboard(){
 const n=roll.selection.size,canSelect=roll.tool==='select'&&project.events.length>0;
 const bar=$('clipboard-tools');
 // Keep the canvas geometry fixed until release, even on a wrapping phone layout.
 if(roll.busy)return;
 // On a phone the chosen notes have keys of their own (note-keys.mjs).
 const {hands,placing}=document.querySelector('main').dataset,phone=hands==='true',put=placing==='true',keys=n>0&&phone,canPaste=phone?put:roll.canPaste;
 bar.hidden=keys||!n&&!canPaste&&!canSelect;bar.dataset.selected=String(n>0||put);
 const count=put?'Tap where it goes':n?n+' selected':canSelect?(touchSelection.matches?'Tap notes or drag a box':'Click notes or drag a box'):'';
 if($('quick-count').textContent!==count)$('quick-count').textContent=count;
 $('quick-count').hidden=!count;
 $('quick-select').hidden=!!n||!canSelect;
 for(const id of ['copy-notes','duplicate-notes','quick-delete','deselect']){
  $(id).hidden=$(id).disabled=!n;
 }
 if(put)$('deselect').hidden=$('deselect').disabled=false;
 const cancel=put?'Cancel paste':'Deselect';$('deselect').title=put?cancel:'Deselect · Escape';$('deselect').setAttribute('aria-label',cancel);
 $('paste-notes').hidden=$('paste-notes').disabled=!canPaste;
}
for(const [id,act] of [['copy-notes',roll.copy],['paste-notes',()=>noteKeys?.placing?noteKeys.pasteHere(position,tracksPanel?.active().id):roll.paste()],['duplicate-notes',roll.duplicate],['quick-select',()=>selectNotes()],['quick-delete',roll.delete],['deselect',()=>noteKeys?.placing?noteKeys.leave():roll.select([])]])onToolTap($(id),act);
$('delete').addEventListener('click',roll.delete);
$('select-all').addEventListener('click',()=>selectNotes());
$('select-all-tracks').addEventListener('click',()=>selectNotes({everyTrack:true}));
onToolTap($('undo'),()=>changeHistory('undo'));
onToolTap($('redo'),()=>changeHistory('redo'));
$('play').addEventListener('click',()=>{roll.cancel();void play();});
$('pause').addEventListener('click',()=>{roll.cancel();pausePlayback();});
function stopAndReset(){seekDraft=false;roll.cancel();stopPlayback(true);soundControls?.stopPreview();audio.stopAll();lesson?.silence();playbackStatus('Stopped.');}
$('stop').addEventListener('click',stopAndReset);
$('center-playhead').addEventListener('click',()=>setView({...roll.view,start:Math.max(0,position-roll.view.span/2)}));
function toggleCanvasFocus(){
 roll.cancel();
 const button=$('focus-canvas'),active=button.getAttribute('aria-pressed')==='true';
 if(active){document.querySelector('main').classList.remove('canvas-focus');}
 else{for(const set of document.querySelectorAll('.menu-set[open]'))set.open=false;document.querySelector('main').classList.add('canvas-focus');}
 if(active)document.querySelector('.mixer-row').append($('clipboard-tools'));
 else document.querySelector('.roll-controls').prepend($('clipboard-tools'));
 if(active)$('phone-tempo').before($('play-options'));else document.querySelector('.roll-controls').append($('play-options'));
 lesson?.focus(!active);
 button.setAttribute('aria-pressed',String(!active));$('exit-focus').hidden=active;
 focusRoll();
}
$('exit-focus').onclick=toggleCanvasFocus;
$('focus-canvas').addEventListener('click',toggleCanvasFocus);
$('seek').addEventListener('input',()=>{seekDraft=true;});
function commitSeek(){const t=$('seek').valueAsNumber;seekDraft=false;roll.cancel();seek(t);drawCursor();roll.drawNavigators();}
let skipSeekChange=false;
$('seek').addEventListener('change',()=>{if(!skipSeekChange)commitSeek();});
$('seek').addEventListener('blur',()=>{seekDraft=false;drawCursor();});
$('seek').addEventListener('keydown',e=>{if(e.key==='Enter'||e.key==='Escape'){
 e.preventDefault();skipSeekChange=true;
 if(e.key==='Enter'&&seekDraft)commitSeek();else{seekDraft=false;drawCursor();}
 $('seek').blur();skipSeekChange=false;focusRoll();
}});
$('audition').addEventListener('change',()=>{if(!$('audition').checked){drawVoice?.release();drawVoice=null;audio.cancelGroup('draw');}});
document.addEventListener('keydown',e=>{
  // Modal and evaluation interactions must never edit or play the background project.
  if(e.defaultPrevented||e.isComposing||document.querySelector('dialog[open]')||e.target.closest?.('.evaluation-panel,.evaluation-links'))return;
  // Native activation belongs to every focused interactive control, not only contextual panels.
  if((e.code==='Space'||e.key===' '||e.key==='Enter')&&e.target.closest?.('button,summary,a[href]'))return;
  if(e.target.closest?.('input,textarea,select,[contenteditable]:not([contenteditable=false])'))return;
  if((e.ctrlKey||e.metaKey)&&!e.altKey&&['z','y'].includes(e.key.toLowerCase())){
    e.preventDefault();changeHistory(e.shiftKey||e.key.toLowerCase()==='y'?'redo':'undo');return;
  }
  if(e.key==='Escape'&&document.querySelector(':popover-open'))return;
  if(!e.ctrlKey&&!e.metaKey&&!e.altKey){
    if(e.key.toLowerCase()==='l'){e.preventDefault();if(!e.repeat)setLoop(!looping);return;}
    if(e.code==='Space'||e.key===' '){e.preventDefault();if(!e.repeat){roll.cancel();togglePlayback();}return;}
    if(e.key==='Home'&&!practice?.on){e.preventDefault();if(!e.repeat)stopAndReset();return;}
    if(e.key.toLowerCase()==='t'&&!e.shiftKey){e.preventDefault();if(!e.repeat){if(!document.querySelector('main').classList.contains('canvas-focus'))systems.card.toggleTuning();}return;}
    if(e.key.toLowerCase()==='r'&&!e.shiftKey){e.preventDefault();if(!e.repeat){if(!systems.card.tuningDocked())systems.card.close();rhythmRail.toggle();}return;}
    if(e.key.toLowerCase()==='b'&&!e.shiftKey&&!lessonId){e.preventDefault();if(!e.repeat)hexBoard.toggle();return;}
    if(e.key.toLowerCase()==='f'&&e.shiftKey){e.preventDefault();if(!e.repeat)toggleCanvasFocus();return;}
  }
  if((e.ctrlKey||e.metaKey)&&!e.altKey&&e.key.toLowerCase()==='a'){e.preventDefault();if(!e.repeat)selectNotes({everyTrack:e.shiftKey});return;}
  roll.key(e);
});
for(const [id,fn] of Object.entries({'time-left':()=>roll.pan({time:-.4}),'time-right':()=>roll.pan({time:.4}),'time-in':()=>roll.zoom({time:.65}),'time-out':()=>roll.zoom({time:1/.65}),
 'axis-plus':()=>roll.zoom({pitch:.8}),'axis-minus':()=>roll.zoom({pitch:1.25}),fit:()=>roll.fit(),'fit-selection':()=>roll.fitSelection(),'fit-time':()=>roll.fit({axis:'time'}),
 'fit-pitch':()=>roll.fit({axis:'pitch'}),'reset-camera'(){roll.resetView();syncViewportFields(true);}}))$(id).addEventListener('click',fn);
const rangeFields=[['view-start','start'],['view-end','end'],['view-low','lowHz'],['view-high','highHz']];
function syncViewportFields(force=false){
  const {view}=roll,key=[view.start,view.span,view.low,view.range].join('/');
  if(!force&&key===viewportKey)return;
  const r=viewportRanges(view);
  for(const [id,name] of rangeFields)if(force||!viewportDirty.has(id))$(id).value=String(Number(r[name].toPrecision(12)));
  for(const [id,name] of rangeFields.slice(2))if(force||!viewportDirty.has(id))$(id).parentNode.dataset.short=Number(r[name].toFixed(r[name]<1000?1:0));
  if(force)viewportDirty.clear();viewportKey=key;
  updateRangeActions();
}
function updateRangeActions(){document.querySelector('.viewport-apply').hidden=!viewportDirty.size;}
for(const [id] of rangeFields){
  $(id).addEventListener('input',()=>{viewportDirty.add(id);delete $(id).parentNode.dataset.short;updateRangeActions();});
  $(id).addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();$('viewport-form').requestSubmit();}else if(e.key==='Escape'){e.preventDefault();syncViewportFields(true);focusRoll();}});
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
$('cycle-selection').addEventListener('click',roll.cycle);
$('reset-event').addEventListener('click',()=>syncInspector(true));
for(const [form,reset] of [['inspector',()=>syncInspector(true)]]){
 $(form).addEventListener('keydown',e=>{if(e.isComposing||!e.target.matches('input[type=number],input[type=text]'))return;
  if(e.key==='Enter'){e.preventDefault();$(form).requestSubmit();}
  else if(e.key==='Escape'){e.preventDefault();reset();focusRoll();}
 });
}
$('inspector').addEventListener('submit',e=>{
  e.preventDefault();const original=selectedNote();if(!original)return;
  try{
    if(original!==inspectorEvent||!inspectorFields)throw Error('Stale inspector draft; reset the event fields.');
    const fields={};
    for(const [key,name] of [['start','start'],['duration','duration'],['hz','frequencyHz'],['gain','gain']]){
      const input=$('event-'+key);
      if(input.value!==inspectorFields[key])fields[name]=input.valueAsNumber;
    }
    const command=inspectorCommand(canonical(),original,fields,{snap:timeSnapEnabled(),selection:rhythmSelection('snap')});
    roll.cancel();const plan=host.prepare(command);stopPlayback();assignPrepared(plan,'Numerical event edit');render();syncInspector(true);editNotice('Event updated.');
  }catch(error){status('Event: '+error.message,true);}
});
$('master-volume').addEventListener('input',()=>{
  const value=$('master-volume').valueAsNumber;audio.setMasterVolume(value);$('volume-value').textContent=Math.round(value*100)+'%';
});
function configureTonal(patch){
 roll.cancel();host.configure(patch);tonalEditor?.sync();tuningSettings?.sync();guidesPanel?.sync();identityEditor?.sync(roll.selection);transformEditor?.sync(roll.selection);render();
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
createMidiPanel({$,getDocument:()=>{roll.cancel();return host.snapshot().value;},download:downloadBytes,status});
function exportWorkingCopy(){
 roll.cancel();let token;
 try{
  token=host.beginSave();
  const {title}=host.snapshot().value.song??{};downloadText(token.text,(title?.replace(/[\\/:*?"<>|]+/g,' ').trim()||'xen-workstation')+'.json');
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
function wakeIfVisible(){if(!document.hidden)wakeSound.enter();}
window.addEventListener('pageshow',wakeIfVisible);
window.addEventListener('focus',wakeIfVisible);
window.addEventListener('pagehide',e=>{
  wakeSound.leave();
  mic?.hide();
  void flushRecovery();stopPlayback();soundControls?.stopPreview();audio.stopAll();lesson?.silence();
  if(!e.persisted){transport.dispose();void audio.dispose().catch(()=>{});}
});
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){
    wakeSound.leave();
    mic?.hide();void flushRecovery();
    soundControls?.stopPreview();lesson?.silence();
    if(transportActive())audio.cancelGroup('draw');
    else audio.stopAll();
  }else wakeIfVisible();
  timer.visibilityChanged(transport.snapshot().state==='playing');
});
/** The track that the Instrument panel is about when nothing is selected, with its notes. None in a plain project, where that is the project default. */
function soundTrack(){
 const d=canonical(),list=readTracks(d.tracks),on=tracksPanel?.active();
 return on&&(list.length>1||on.instrument)?{...on,events:eventsOf(d.tracks,on.id,projectEventIds(d.project))}:null;
}
soundControls=createSoundControls({audio,document:canonical,realized:()=>host.snapshot().realized,selection:()=>roll.selection,track:soundTrack,
  // `track` also gives a track that instrument, in the same undo step.
  commit(transform,label,track=null){
    roll.cancel();stopPlayback();
    if(track?host.editTracks(t=>withTrackChange(t,{kind:'set',id:track.id,field:'instrument',value:track.instrument}),label,transform):host.editSound(transform,label)){evaluation?.command('sound-edit');applyHistory();editNotice(label+'.');}
    else evaluation?.observe('ineffective');
  },notice:status});
identityEditor=createEventIdentityEditor(host,{
 onBegin:()=>{roll.cancel();tonalEditor?.cancel();transformEditor?.cancel();},
 onCommit:(plan,label)=>{roll.cancel();const changed=assignPrepared(plan,label);if(changed){stopPlayback();render();editNotice(label+'.');}},
 onPreview:identityPreview.show,onError:message=>status(message,true)
});
tonalEditor=createTonalEditor(host,{
 onBegin:()=>{roll.cancel();identityEditor?.cancel();transformEditor?.cancel();},
 onCommit:(plan,label)=>{roll.cancel();const changed=assignPrepared(plan,label);if(changed){stopPlayback();render();editNotice('Tonal reference transaction applied.');}},
 onSettings:configureTonal,
 onPreview:tonalPreview.show,
 onError:message=>status(message,true)
});
tuningSettings=createTuningSettings(host,{
 onBegin:()=>{roll.cancel();tonalEditor?.cancel();identityEditor?.cancel();transformEditor?.cancel();},
 onCommit:(plan,label)=>{roll.cancel();const changed=assignPrepared(plan,label);if(changed){stopPlayback();render();editNotice(label+'.');}},
 onSettings:configureTonal,
 onError:message=>status(message,true)
});
rhythmRail=createRhythmRail(host,{
 onCommit:(command,label)=>rhythmicEdit(label,()=>command),
 onFunctions:rhythmFunctionChanged,
 onLayout:()=>{roll.cancel();rhythmReferences?.cancelGesture();},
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
  roll.cancel();const d=host.snapshot().value;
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
 onReference:(plan,label)=>{roll.cancel();if(assignPrepared(plan,label)){stopPlayback();render();editNotice(label+'.');}},
 onSettings:configureTonal,onRemoveMain:()=>tuningSettings.remove(),
 rhythmOn:()=>rhythmView().guides,
 turnRhythmOn:()=>{if(!$('rhythm-show').checked)$('rhythm-show').click();},
 openLanes:()=>{rhythmRail.open('references');$('rhythm-section-references').focus({preventScroll:false});},
 onError:message=>status(message,true)});
let sharedPitch=null,viewOf=null;
// What is shown and locked on a track, for as long as it keeps its tuning. It lasts until another project opens.
const trackView=new Map();
tracksPanel=createTracksPanel({host,trackMix,selectedIds:()=>roll.selection,recording:id=>mic?.recordingOn(id),onOpen:()=>{if(!noteKeys?.placing)systems.openTrack();},
 onEdit:label=>{applyHistory();render();editNotice(label+'.');},
 onActive:track=>{
  // A track's tuning is what is drawn and snapped to while it is active.
  const pairs=track.tuning?tuningPairs(host.snapshot().value.project.context,track.tuning):null;
  const {settings:s,value:d}=host.snapshot();
  let patch={trackRootHz:track.rootHz??null};
  const arrived=viewOf&&viewOf.id!==track.id;
  if(arrived&&viewOf.tuning)trackView.set(viewOf.id,{tuning:viewOf.tuning,context:d.project.context,pitchVisible:s.pitchVisible,pitchTargets:s.pitchTargets,snapSource:s.snapSource});
  const kept=arrived?trackView.get(track.id):null;
  viewOf={id:track.id,tuning:track.tuning};
  if(pairs){
   sharedPitch??={pitchVisible:s.pitchVisible,pitchTargets:s.pitchTargets,snapSource:s.snapSource};
   Object.assign(patch,{pitchVisible:pairs,pitchTargets:pairs,snapSource:'tonal'});
   if(kept?.tuning===track.tuning){
    // A tuning edited in the meantime comes back with all of its notes.
    const context=d.project.context,now=list=>kept.context===context?list:context.collection.references.filter(r=>list.some(p=>p.referenceId===r.id))
     .flatMap(r=>r.members.map(m=>({referenceId:r.id,memberId:m.id})));
    const targets=now(kept.pitchTargets);
    Object.assign(patch,{pitchVisible:now(kept.pitchVisible),pitchTargets:targets,snapSource:targets.length?kept.snapSource:'off'});
   }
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
/** A setting of the song, as one edit. Going without a tuning or rhythm takes its lines and its lock away as well. */
function editSong(field,value,label){
 if(field==='tuning'&&value===null){
  const none={pitchVisible:[],pitchTargets:[],snapSource:'off'};
  if(sharedPitch)sharedPitch=none;else configureTonal(none);
 }
 if(host.editSong(song=>withSongChange(song,field,value),label)){applyHistory();render();editNotice(label+'.');}
 if(field==='rhythm'){for(const id of value===null?['rhythm-show','rhythm-snap']:['rhythm-show'])if($(id).checked===(value===null)&&!$(id).disabled)$(id).click();}
 if(value===null)refreshSystems?.();
}
// A tuning or rhythm that was asked for from a card is taken up as it is added, in the same undo step: by the song, or by a track.
let adopting=null;
function takeUp(before,next){
 const {kind,to}=adopting,ids=d=>kind==='pitch'?tonalStyleKeys(d.project.context):(d.rhythm?.grids??[]).map(g=>g.id),had=new Set(ids(before)),id=ids(next).find(id=>!had.has(id));
 if(!id)return null;
 if(kind==='beat')adopting=null;   // a tuning can still be swapped for another while its panel is open
 const field=kind==='pitch'?'tuning':'rhythm';
 return createPitchDocument(to?{...next,tracks:withTrackChange(next.tracks,{kind:'set',id:to,field,value:id})}:{...next,song:withSongChange(next.song,field,id)});
}
// Notes drawn while a track is active join it and play its instrument, in the same undo step.
host.onNewEvents((before,next)=>{
 if(adopting){const taken=takeUp(before,next);if(taken)return taken;}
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
 onLayout:()=>{roll.cancel();rhythmReferences?.cancelGesture();},
 // Make room for the lane instead of squeezing the sections (view state only).
 onLane:on=>{if(on)rhythmRail.ensureHeight(300);},
 onError:message=>status(message,true)
});
transformEditor=createTransformEditor(host,{
 onBegin:()=>{roll.cancel();identityEditor?.cancel();tonalEditor?.cancel();},
 onCommit:(plan,label)=>{roll.cancel();const changed=assignPrepared(plan,label);if(changed){stopPlayback();render();editNotice(label+'.');}},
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
  return {revision:h.revision,events:project.events.length,selected:roll.selection.size,dirty:h.dirty,
    references:h.value.project.context?.collection.references.length??0,
    grids:h.value.rhythm?.grids.length??0,instruments:Object.keys(h.value.sound?.instruments??{}).length,
    tool:roll.tool,transport:t.state,position:t.position,view:roll.view};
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

import {watchDeployment,isPreview} from './live-update.mjs';
if (!testing && !lessonId && typeof __XENCORE_BUILD__ !== 'undefined') {
  watchDeployment(__XENCORE_BUILD__, () => {
    // Keep the live session intact when a reload would discard work or history.
    const h = host.snapshot();
    if (mic?.busy() || systems.card.tuningOpen() || $('export-audio').disabled || h.dirty || h.canUndo || h.canRedo || h.generation || loadingRevision ||
        project.events.length || roll.busy || seekDraft ||
        viewportDirty.size || transformPreview.shown() || tonalPreview.shown() || identityPreview.shown() ||
        recoveryBusy || recoveryQueued || recoveryTimer || !recovery ||
        transport.snapshot().state !== 'idle') return null;
    const r = recovery.snapshot();
    if (!r.available || r.conflict || r.pending || r.current) return null;
    return {view:roll.view,tool:roll.tool};
  }, saved => {
    if (['note','curve','select','erase','pan','hand'].includes(saved.tool)) setTool(saved.tool);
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
  systems.card.close();
  if(rhythmRail.expanded())rhythmRail.toggle();
  status('New project.');roll.element.focus();
 }catch(e){host.cancelLoad(token);status(e.message,true);}
};
$('export-audio').onclick=async()=>{
 const button=$('export-audio');
 button.disabled=true;button.setAttribute('aria-busy','true');status('Rendering…');
 try{
  const exported=canonical();
  // Recordings play beside the notes, at the levels the tracks had when the export began.
  const takes=mic.active(),levels=trackMix.snapshot();
  const wav=await renderSong(exported,{volume:$('master-volume').valueAsNumber,trackMix:levels,
   media:takes.length?{end:takeEnd(takes),start:(input,at)=>playTakes(input,takes,at,0,levels)}:null});
  downloadBytes(wav,'XenStudio.wav','audio/wav');status('Exported stereo WAV · 48 kHz');
  if(exported===canonical())lesson?.wav();
 }catch(e){status('Export: '+e.message,true);}
 finally{button.disabled=false;button.removeAttribute('aria-busy');}
};

function guideChoice(kind,id,action,on){
 roll.cancel();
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
 roll.cancel();
 if(!assignPrepared(host.prepareReference(proposal.context,proposal.options),label))return;
 stopPlayback();
 const ref=proposal.context.collection.references.find(r=>r.id===id);
 const pairs=ref.members.map(m=>({referenceId:id,memberId:m.id}));
 const replace=items=>[...items.filter(p=>p.referenceId!==id),...pairs];
 configureTonal({pitchVisible:replace(before.pitchVisible),...(locked?{pitchTargets:replace(before.pitchTargets)}:{})});
 render();editNotice(label+'.');
}

import {installSystems} from './systems.mjs';
import {installPhone,narrow} from './phone.mjs';
import {installNoteKeys} from './note-keys.mjs';
import {installNoteZoom} from './note-zoom.mjs';
import {installChordTool} from './chord-tool.mjs';
import {installSoundWall} from './sound-wall.mjs';
import {installHexBoard} from './hex-board.mjs';
import {installChordBook} from './chord-book.mjs';
import {installPractice} from './practice.mjs';
import {installAxisLabels} from './axis-labels.mjs';
import {installPeriodLines} from './period-lines.mjs';
import {createSecondsEvent,createBeatEvent} from 'xencore/music';
import {inverseProjectedBeat,projectBeat} from 'xencore/rhythm';
import {rationaliseBeat} from 'xencore/project';
const systems=installSystems({host,tracks:()=>tracksPanel,editSong,followed:()=>tracksPanel?.active().tuning&&sharedPitch||host.snapshot().settings,adopt:what=>{adopting=what;},progression:addProgression,commit:commitGuide,edit:(plan,label,options)=>{if(assignPrepared(plan,label,options)){render();editNotice(label+'.');}},undo:()=>changeHistory('undo'),settings:configureTonal,
 replay:()=>{stopPlayback(true);void play();},choice:guideChoice,pitch:tuningSettings,rhythm:rhythmRail,lanes:rhythmReferences,sound:{audio,unlock:turnOnSound,playing:transportActive,stopPlayback},focus:toggleCanvasFocus,status,onTuned:()=>chordBook?.chosen()});
installAxisLabels(roll);installPeriodLines(roll,host);
refreshSystems=systems.refresh;
installPhone({roll,host,rhythm:rhythmRail,card:systems.card});
installSoundWall({host,tracks:tracksPanel,sound:soundControls,card:systems.card,phoneOnly:narrow,onError:message=>status(message,true)});
noteKeys=installNoteKeys({roll,lesson:!!lessonId,phoneOnly:narrow,onPlacing(){syncClipboard();if(noteKeys?.placing)status('Copied. Tap where it goes.');},
 starts(ids){const all=host.snapshot().realized.events.filter(e=>ids.includes(e.id));return {track:tracksPanel?.active().id,start:Math.min(...all.map(e=>e.start)),end:Math.max(...all.map(e=>e.start+e.duration))};},
 // The grid line at or before the tap, as for a new note.
 snapTime(t){
  const {value:{rhythm,project:p},settings}=host.snapshot();if(!rhythmView().snap||!rhythm||!settings.rhythmTargets.length)return t;
  const line=direction=>snapCollectionTime(rhythm,p.tempoMap,t,{selection:settings.rhythmTargets,minSeconds:0,...direction});
  try{return (line({direction:'previous'})??line())?.seconds??t;}catch{return t;}
 }});
installNoteZoom({roll,host});
if(lessonId)document.querySelector('#draw-choices [data-tool=chord]').hidden=true;
chordTool=installChordTool({roll,host,track:tracksPanel.active,status,wake:async()=>{if($('audition').checked&&soundLocked())await turnOnSound();},
 edit:(plan,label,options)=>{stopPlayback();if(assignPrepared(plan,label,options)){render();editNotice(label+'.');}},
 voice:hz=>{const {id,instrument}=tracksPanel.active();return $('audition').checked&&soundOn()&&!transportActive()?soundControls.startDraw(hz,null,instrument,trackMix.level(id)*.8):null;}});
if(lessonId)$('hex-toggle').hidden=true;
else hexBoard=installHexBoard({roll,host,download:downloadText,track:tracksPanel.active,playing:transportActive,status,wake:turnOnSound,onPlay:togglePlayback,onSeek:seek,
 warm:()=>soundControls.warm(tracksPanel.active().instrument),onEdit:label=>{applyHistory();render();editNotice(label+'.');},
 voice:playTrack,onPlayed:how=>practice?.played(how),onTurn:by=>practice?.turn(by)??false,
 onBoard:()=>{chordBook?.board();practice?.board();},onKeys:(keys,how)=>chordBook?.keys(keys,how)});
/** Start a note as a track sounds, the active one unless there is another `of`. Null while sound is off. */
function playTrack(hz,of){
 const {id,instrument}=readTracks(canonical().tracks).find(t=>t.id===of)??tracksPanel.active();return soundLocked()?null:soundControls.startDraw(hz,null,instrument,trackMix.level(id));
}
/** Put notes at the playhead, a beat long, choose them, and move the playhead behind them. */
function addChord(pitches,label){
 roll.cancel();stopPlayback();
 const map=canonical().project.tempoMap,id='chord-'+crypto.randomUUID(),note={id,amplitude:.14},[first]=pitches;let event,end;
 if(map&&rhythmView().newAnchor==='beats'){
  const startBeat=rationaliseBeat(numberOf(inverseProjectedBeat(map,position))),endBeat=rationaliseBeat(numberOf(startBeat)+1);
  event=createBeatEvent({...note,anchor:'beats',startBeat,durationBeats:'1/1',pitchCurve:[{offsetBeats:'0/1',pitch:first}]});end=projectBeat(map,endBeat).seconds;
 }else{
  const beat=map?projectBeat(map,rationaliseBeat(numberOf(inverseProjectedBeat(map,position))+1)).seconds-position:1;
  event=createSecondsEvent({...note,start:position,duration:beat,pitchCurve:[{offsetSeconds:0,pitch:first}]});end=position+beat;
 }
 if(!assignPrepared(host.prepare({kind:'draw',event}),label))return;
 const plan=host.prepare({kind:'chord',ids:[id],pitches,newIds:pitches.map(()=>'chord-'+crypto.randomUUID())});
 assignPrepared(plan,label,{join:true});roll.select([...plan.details.ids]);render();editNotice(label+'.');seek(end);
 const {start,span}=roll.view;if(end<start||end>start+span*.94)roll.setView({...roll.view,start:Math.max(0,end-span*.6)});
}
/** Put a progression at the playhead, `notes` as `{onset,length,pitch}` in chords of two beats, choose it, and move the playhead behind it. Its ids, in order. */
function addProgression(notes,label){
 roll.cancel();stopPlayback();
 const map=canonical().project.tempoMap,inBeats=!!map&&rhythmView().newAnchor==='beats',from=map?numberOf(inverseProjectedBeat(map,position)):0,ids=notes.map(()=>'pump-'+crypto.randomUUID()),at=chords=>map?projectBeat(map,rationaliseBeat(from+2*chords)).seconds:position+chords;
 const events=notes.map(({onset,length,pitch},i)=>inBeats?createBeatEvent({id:ids[i],amplitude:.1,anchor:'beats',startBeat:rationaliseBeat(from+2*onset),durationBeats:rationaliseBeat(2*length),pitchCurve:[{offsetBeats:'0/1',pitch}]}):
  createSecondsEvent({id:ids[i],amplitude:.1,start:at(onset),duration:at(onset+length)-at(onset),pitchCurve:[{offsetSeconds:0,pitch}]}));
 if(!assignPrepared(host.prepare({kind:'insert',events}),label))return [];
 roll.select(ids);render();editNotice(label+'.');
 // All of it in view, from the first chord to the last and from the lowest note to the highest.
 const first=at(0),end=at(Math.max(...notes.map(n=>n.onset+n.length))),all=notes.map(n=>n.pitch),low=Math.min(...all)-120,high=Math.max(...all)+120,view=roll.view,inside=low>=view.low&&high<=view.low+view.range;seek(end);
 setView({...view,start:first,span:Math.max(view.span,(end-first)*1.05),...inside?{}:{low,range:Math.max(view.range,high-low)}},{explicit:true});return ids;
}
const numberOf=text=>{const [a,b=1]=String(text).split('/').map(Number);return a/b;};
if(!lessonId){
 chordBook=installChordBook({roll,host,hexBoard,status,choosing:systems.card.tuningOpen,wake:async()=>{if(soundLocked())await turnOnSound();},drawing:()=>!!chordTool?.on,add:addChord,
  voice:hz=>{const {id,instrument}=tracksPanel.active();return soundLocked()||transportActive()?null:soundControls.startDraw(hz,null,instrument,trackMix.level(id)*.8);},
  join:(ids,pitches,label)=>{stopPlayback();if(assignPrepared(host.prepare({kind:'chord',ids,pitches,newIds:pitches.map(()=>'chord-'+crypto.randomUUID())}),label,{join:true})){render();editNotice(label+'.');}}});
 chordBook.start();
 practice=installPractice({roll,host,hexBoard,audio,run:soundPlayback(audio,canonical,{trackMix}),status,seek,cursor:t=>drawCursor({follow:false},t),wake:async()=>{if(soundLocked()||!soundOn())await turnOnSound();},
  voice:(pitch,of)=>playTrack(pitchToHz(pitch),of),quiet:()=>{roll.cancel();stopPlayback();soundControls?.stopPreview();},aside:chordBook.aside});
}else $('practice-toggle').hidden=true;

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
    roll.cancel();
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
