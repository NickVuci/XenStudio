// Project to sound, end to end, in Chromium: the project model, edits, recovery, transport and
// metronome play through the real XenSound engine and the rendered audio is measured. Nightly.
import {build} from 'esbuild';
import {fileURLToPath,pathToFileURL} from 'node:url';
const playwright=process.env.PLAYWRIGHT_MODULE?await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE).href):await import('playwright');
const bundled=await build({stdin:{contents:`
export * from './packages/xen-music/index.mjs';
export {createPitchWorkstationSession} from './apps/workstation/pitch-workstation-session.mjs';
export {proposeTonalContext} from './apps/workstation/tonal-reference.mjs';
export {parseIdentityTarget,dependencyOptions} from './apps/workstation/event-identity.mjs';
export {transformationCommand} from './apps/workstation/pitch-transform.mjs';
export {openRecoveryDatabase,createIndexedRecoveryStore} from './apps/workstation/indexed-recovery-store.mjs';
export {createTransactionalRecovery} from './apps/workstation/transactional-recovery.mjs';
export {queuePitchRecovery,restorePitchRecovery} from './apps/workstation/pitch-recovery-session.mjs';
export {resizeCommand,moveCommand} from './apps/workstation/canvas-host.mjs';
export {groupBounds} from './apps/workstation/selection.mjs';
export {createPitchDocument,encodePitchDocument,decodePitchDocument} from './apps/workstation/pitch-document.mjs';
export {hzToPitch,intervalPitchIdentity,normalizeIntervalValue,makeRationalExpr,BigRational,createPitchIdentityContext,createPitchReferenceCollection,createTuningReference,createTuningPitchReference,degreePitchIdentity} from './public/xen-tune-core.browser.js';
export {createTempoMap,createReferenceGrid,createReferenceCollection,createPulseReferenceCollection,projectBeat} from './packages/xen-rhythm/index.mjs';
export {metronomeAudioEvents,collectionMetronomeAudioEvents,createXenTransport} from './packages/xen-transport/index.mjs';
export {createXenAudioEngine} from './packages/xen-audio/index.mjs';
`,resolveDir:fileURLToPath(new URL('../../../',import.meta.url)),sourcefile:'integration-entry.js'},bundle:true,format:'esm',platform:'browser',write:false});
const url='data:text/javascript;base64,'+Buffer.from(bundled.outputFiles[0].text).toString('base64');
const browser=await playwright.chromium.launch({headless:true});
try {
  const page=await browser.newPage();
  // The old about:blank evaluation origin is opaque and lacks secure
  // context crypto/IndexedDB. Use an intercepted localhost document,
  // without a network server; browser storage remains native.
  const origin='http://localhost/xen-pcm-test';
  await page.route(origin,route=>route.fulfill({status:200,contentType:'text/html',body:'<!doctype html><title>Native PCM recovery test</title>'}));
  await page.goto(origin);
  const metrics=await page.evaluate(async url=>{
    const {createNote,createEvent,createProject,toAudioEvents,
      hzToPitch,createXenAudioEngine,createTempoMap,createBeatEvent,createAnchoredProject,
      toAnchoredAudioEvents,createReferenceGrid,createReferenceCollection,createPulseReferenceCollection,projectBeat,metronomeAudioEvents,collectionMetronomeAudioEvents,createXenTransport}=await import(url);
    const sr=48000;
    const check=(ok,msg)=>{if(!ok)throw Error(msg);};
    async function render(project,fromSeconds){
      const c=new OfflineAudioContext(1,2*sr,sr);
      const audio=createXenAudioEngine({createContext:()=>({state:'running',currentTime:0,sampleRate:sr,
        destination:c.destination,createGain:c.createGain.bind(c),createOscillator:c.createOscillator.bind(c),
        createWaveShaper:c.createWaveShaper.bind(c)})});
      await audio.prepare();
      const events=project.format==='xen-music-anchored'?
        toAnchoredAudioEvents(project,{audioStartSeconds:.1,fromSeconds,warp:{maxErrorCents:.05}}):
        toAudioEvents(project,{audioStartSeconds:.1,fromSeconds});
      const tokens=audio.scheduleFrequencyVoices(events,{groupId:'transport'});
      check(tokens.length===events.length,'voice count');
      return (await c.startRendering()).getChannelData(0);
    }
    const g=createEvent({id:'glide',start:0,duration:2,amplitude:.2,pitchCurve:[
      {offsetSeconds:0,pitch:hzToPitch(220)},{offsetSeconds:2,pitch:hzToPitch(880)}]});
    const a=await render(createProject([g]),1);
    const z=[];
    for(let i=Math.ceil(.15*sr);i<Math.floor(.95*sr);i++)
      if(a[i-1]<=0&&a[i]>0)z.push((i-1-a[i-1]/(a[i]-a[i-1]))/sr);
    let worst=0;const k=Math.log(2);
    for(let i=1;i<z.length;i++){
      const x=z[i-1],y=z[i],expected=440*(Math.exp(k*(y-.1))-Math.exp(k*(x-.1)))/(k*(y-x));
      worst=Math.max(worst,Math.abs(1200*Math.log2(1/(y-x)/expected)));
    }
    check(z.length>200&&worst<2,'seeked glide tracking: '+worst);
    check(a.slice(Math.ceil(1.2*sr)).every(x=>x===0),'glide tail');
    const notes=[330,550].map(hz=>createNote({id:String(hz),start:0,duration:1,pitch:hzToPitch(hz),amplitude:.15}));
    const b=await render(createProject(notes),0);
    function magnitude(hz){
      let re=0,im=0;
      for(let i=.2*sr;i<.8*sr;i++){const phase=2*Math.PI*hz*i/sr;re+=b[i]*Math.cos(phase);im+=b[i]*Math.sin(phase);}
      return 2*Math.hypot(re,im)/(.6*sr);
    }
    const m330=magnitude(330),m550=magnitude(550);
    check(m330>.1&&m550>.1,'missing overlapping notes');
    check(b.slice(Math.ceil(1.2*sr)).every(x=>x===0),'polyphonic tail');
    // Render a beat-anchored octave glide across a nonlinear 60 -> 120 BPM
    // ramp, seeking into the glide. Oracle is independent analytic inversion:
    // t=2 ln(1+b/2), hence b=2 expm1(t/2), f=220*2^(b/2).
    const map=createTempoMap({points:[{beat:0,bpm:60,interpolation:'linear-bpm'},{beat:2,bpm:120,interpolation:'step'}]});
    const warped=createAnchoredProject({tempoMap:map,events:[createBeatEvent({
      anchor:'beats',id:'warped',startBeat:0,durationBeats:2,amplitude:.2,
      pitchCurve:[{offsetBeats:0,pitch:hzToPitch(220)},{offsetBeats:2,pitch:hzToPitch(440)}]
    })]});
    const {planPitchTranslation,commitPitchEdit}=await import(url);
    const pitchPlan=planPitchTranslation(warped,['warped'],300);
    const edited=commitPitchEdit(warped,pitchPlan);
    const editedPCM=await render(edited,.2),editedCrossings=[];
    for(let i=Math.ceil(.15*sr);i<Math.floor(1.2*sr);i++)if(editedPCM[i-1]<=0&&editedPCM[i]>0)editedCrossings.push((i-1-editedPCM[i-1]/(editedPCM[i]-editedPCM[i-1]))/sr);
    const editedHz=t=>220*2**(.25+Math.expm1((t-.1+.2)/2));
    let pitchEditWorst=0;
    for(let i=1;i<editedCrossings.length;i++){const x=editedCrossings[i-1],y=editedCrossings[i],average=(editedHz(x)+4*editedHz((x+y)/2)+editedHz(y))/6;pitchEditWorst=Math.max(pitchEditWorst,Math.abs(1200*Math.log2(1/(y-x)/average)));}
    check(editedCrossings.length>200&&pitchEditWorst<.5,'translated warped glide tracking: '+pitchEditWorst);
    const pcm=await render(warped,.2),crossings=[];
    for(let i=Math.ceil(.15*sr);i<Math.floor(1.2*sr);i++)
      if(pcm[i-1]<=0&&pcm[i]>0)crossings.push((i-1-pcm[i-1]/(pcm[i]-pcm[i-1]))/sr);
    const expectedHz=t=>220*2**Math.expm1((t-.1+.2)/2);
    let warpWorst=0;
    for(let i=1;i<crossings.length;i++){
      const x=crossings[i-1],y=crossings[i],average=(expectedHz(x)+4*expectedHz((x+y)/2)+expectedHz(y))/6;
      warpWorst=Math.max(warpWorst,Math.abs(1200*Math.log2(1/(y-x)/average)));
    }
    check(crossings.length>200&&warpWorst<.5,'warped beat glide tracking: '+warpWorst);
    check(pcm.slice(Math.ceil(1.5*sr)).every(x=>x===0),'warped glide tail');
    // B.03.5b: explicitly bound beat glide, retuned and exactly transposed;
    // an independent seconds-anchored note remains absolute in the same project.
    const {bindPitchContour,createPitchContourProject,retunePitchContourProject,transposePitchContourProjectExact,toPitchContourAudioEvents,
      createSecondsEvent,intervalPitchIdentity,normalizeIntervalValue,makeRationalExpr,BigRational,createPitchIdentityContext,createPitchReferenceCollection}=await import(url);
    const ratio=(n,d=1n)=>normalizeIntervalValue(makeRationalExpr(BigRational.from(n,d)));
    const context=hz=>createPitchIdentityContext([{id:'root',hz}],createPitchReferenceCollection(),[]);
    const c1=context(220),c2=context(240);
    const bound=bindPitchContour(warped.events[0],c1,intervalPitchIdentity('root',ratio(1n)),{mode:'align'});
    const absolute=createSecondsEvent(createNote({id:'absolute',start:1.55,duration:.3,pitch:hzToPitch(330),amplitude:.2}));
    const originalPitchProject=createPitchContourProject({context:c1,tempoMap:map,events:[bound,absolute]});
    const {createPitchDependencyHistory}=await import(url);
    const dependencyHistory=createPitchDependencyHistory(originalPitchProject);
    const retunePlan=dependencyHistory.plan(c2);
    check(dependencyHistory.commit(retunePlan),'atomic retune commit');
    check(dependencyHistory.undo()&&dependencyHistory.snapshot().value===originalPitchProject,'atomic retune undo');
    check(dependencyHistory.redo()&&dependencyHistory.snapshot().value===retunePlan.project,'atomic retune redo');
    const {createPitchDocument,encodePitchDocument,decodePitchDocument}=await import(url);
    const originalTransposed=transposePitchContourProjectExact(dependencyHistory.snapshot().value,['warped'],ratio(3n,2n));
    const saved=encodePitchDocument(createPitchDocument({project:originalTransposed}));
    const reopened=decodePitchDocument(saved),pitchProject=reopened.project;
    check(encodePitchDocument(reopened)===saved,'v5 native persistence deterministic');
    check(JSON.stringify(toPitchContourAudioEvents(pitchProject))===JSON.stringify(toPitchContourAudioEvents(originalTransposed)),'persisted audio adapter exact parity');
    const pitchContext=new OfflineAudioContext(1,2*sr,sr);
    const pitchAudio=createXenAudioEngine({createContext:()=>({state:'running',currentTime:0,sampleRate:sr,destination:pitchContext.destination,createGain:pitchContext.createGain.bind(pitchContext),createOscillator:pitchContext.createOscillator.bind(pitchContext),createWaveShaper:pitchContext.createWaveShaper.bind(pitchContext)})});
    await pitchAudio.prepare();
    const pitchEvents=toPitchContourAudioEvents(pitchProject,{audioStartSeconds:.1,fromSeconds:.2,warp:{maxErrorCents:.025}});
    check(pitchAudio.scheduleFrequencyVoices(pitchEvents,{groupId:'transport'}).length===2,'anchored mixed voice count');
    const pitchPCM=(await pitchContext.startRendering()).getChannelData(0);
    const crossingsFor=(start,end)=>{const out=[];for(let i=Math.ceil(start*sr);i<Math.floor(end*sr);i++)if(pitchPCM[i-1]<=0&&pitchPCM[i]>0)out.push((i-1-pitchPCM[i-1]/(pitchPCM[i]-pitchPCM[i-1]))/sr);return out;};
    const pitchZ=crossingsFor(.15,1.15),absZ=crossingsFor(1.50,1.69);
    let anchoredContourWorst=0,absoluteContourWorst=0;
    const pitchOracle=t=>360*2**Math.expm1((t-.1+.2)/2);
    for(let i=1;i<pitchZ.length;i++){const x=pitchZ[i-1],y=pitchZ[i],average=(pitchOracle(x)+4*pitchOracle((x+y)/2)+pitchOracle(y))/6;anchoredContourWorst=Math.max(anchoredContourWorst,Math.abs(1200*Math.log2(1/(y-x)/average)));}
    for(let i=1;i<absZ.length;i++)absoluteContourWorst=Math.max(absoluteContourWorst,Math.abs(1200*Math.log2(1/(absZ[i]-absZ[i-1])/330)));
    check(pitchZ.length>300&&anchoredContourWorst<.5,'anchored retuned PCM contour error: '+anchoredContourWorst);
    check(absZ.length>40&&absoluteContourWorst<.5,'absolute PCM independence: '+absoluteContourWorst);
    check(pitchPCM.slice(Math.ceil(1.85*sr)).every(x=>x===0),'anchored mixed silent tail');
    // B.03.5c nominal degree collapse then separation through explicit
    // continuity. Reassign a second-based voice with preserve mode, detach
    // before removing the reference, then render both native time anchors.
    const {createTuningReference,createTuningPitchReference,degreePitchIdentity}=await import(url);
    const degreeContext=(hz,a,b)=>createPitchIdentityContext([{id:'root',hz}],createPitchReferenceCollection([
      createTuningPitchReference('r',createTuningReference({id:'t',rootHz:hz,period:ratio(2n),members:[{id:'a',interval:a},{id:'b',interval:b}]}))
    ]),[{referenceId:'r',rootId:'root'}]);
    const d1=degreeContext(220,ratio(1n),ratio(3n,2n)),d2=degreeContext(240,ratio(4n,3n),ratio(4n,3n)),d3=degreeContext(240,ratio(3n,2n),ratio(5n,4n));
    const degree=id=>degreePitchIdentity({referenceId:'r',memberId:id,periodIndex:0n});
    const da=bindPitchContour(warped.events[0],d1,degree('a'),{mode:'align'});
    const db=bindPitchContour(absolute,d1,degree('b'),{mode:'align'});
    let dh=createPitchDependencyHistory(createPitchContourProject({context:d1,tempoMap:map,events:[da,db]}));
    const collapse=dh.plan(d2,{retainReferenceIds:['r']});
    check(collapse.dependencies.events[0].intervalKey===collapse.dependencies.events[1].intervalKey&&collapse.dependencies.positions.length===2,'nominal identity collapse');
    check(dh.commit(collapse),'degree collapse commit');
    const collapsedFile=encodePitchDocument(createPitchDocument({project:dh.snapshot().value}));
    dh=createPitchDependencyHistory(decodePitchDocument(collapsedFile).project);
    const separation=dh.plan(d3,{retainReferenceIds:['r']});
    check(separation.dependencies.events[0].intervalKey!==separation.dependencies.events[1].intervalKey,'nominal separation');
    check(dh.commit(separation),'degree separation commit');
    const removal=dh.plan(c2,{actions:[{eventId:'warped',kind:'reassign',identity:intervalPitchIdentity('root',ratio(3n,2n)),mode:'follow'},{eventId:'absolute',kind:'detach'}]});
    check(dh.commit(removal)&&removal.dependencies.references.length===0,'reference removal with explicit actions');
    const dc=new OfflineAudioContext(1,2*sr,sr);
    const de=createXenAudioEngine({createContext:()=>({state:'running',currentTime:0,sampleRate:sr,destination:dc.destination,createGain:dc.createGain.bind(dc),createOscillator:dc.createOscillator.bind(dc),createWaveShaper:dc.createWaveShaper.bind(dc)})});
    await de.prepare();const restoredRemoval=decodePitchDocument(encodePitchDocument(createPitchDocument({project:dh.snapshot().value}))).project;const degreeEvents=toPitchContourAudioEvents(restoredRemoval,{audioStartSeconds:.1,fromSeconds:.2,warp:{maxErrorCents:.025}});
    check(de.scheduleFrequencyVoices(degreeEvents,{groupId:'transport'}).length===2,'degree transaction voices');
    const dp=(await dc.startRendering()).getChannelData(0);
    const dz=(lo,hi)=>{const z=[];for(let i=Math.ceil(lo*sr);i<Math.floor(hi*sr);i++)if(dp[i-1]<=0&&dp[i]>0)z.push((i-1-dp[i-1]/(dp[i]-dp[i-1]))/sr);return z;};
    const ga=dz(.15,1.15),gb=dz(1.50,1.69);let degreeTransactionWorst=0,detachedTransactionWorst=0;
    for(let i=1;i<ga.length;i++){const x=ga[i-1],y=ga[i],average=(pitchOracle(x)+4*pitchOracle((x+y)/2)+pitchOracle(y))/6;degreeTransactionWorst=Math.max(degreeTransactionWorst,Math.abs(1200*Math.log2(1/(y-x)/average)));}
    for(let i=1;i<gb.length;i++)detachedTransactionWorst=Math.max(detachedTransactionWorst,Math.abs(1200*Math.log2(1/(gb[i]-gb[i-1])/300)));
    check(ga.length>300&&degreeTransactionWorst<.5,'degree dependency transaction PCM error '+degreeTransactionWorst);
    check(gb.length>40&&detachedTransactionWorst<.5,'detached seconds PCM error '+detachedTransactionWorst);
    check(dp.slice(Math.ceil(1.85*sr)).every(x=>x===0),'degree dependency silent tail');
    // B.03.6b: canvas command bridge resize, displacement, undo/redo and save preserve the middle native anchor
    // survive a persisted nonlinear beat contour, verified independently.
    const {reconstructPitchContour}=await import(url);
    const displaced=reconstructPitchContour({anchor:'beats',id:'displaced',startBeat:'0/1',durationBeats:'1/1',amplitude:.2,
      pitchAnchor:degree('a'),knotIndex:1,displacementCents:0,
      offsets:[{offsetBeats:'0/1',cents:-600},{offsetBeats:'1/2',cents:0},{offsetBeats:'3/4',cents:300}]},d3);
    const {createPitchWorkstationSession,resizeCommand,moveCommand,groupBounds}=await import(url);
    const host=createPitchWorkstationSession(createPitchDocument({project:createPitchContourProject({context:d3,tempoMap:map,events:[displaced]}),rhythm:createReferenceCollection([{id:'main',grid:createReferenceGrid({period:2,levels:[]})}])}));
    const original=host.snapshot().realized.events[0],duration=2*Math.log(2);
    const resizePlan=host.prepare(resizeCommand(host.snapshot().value,original,'right',{...original,duration},{snap:true,guideBeats:new Map([[duration,'2/1']])}));
    check(host.commit(resizePlan)&&host.snapshot().realized===resizePlan.realized,'coordinator resize preview parity');
    const movedOriginal=host.snapshot().realized.events[0];
    const movePlan=host.prepare(moveCommand(host.snapshot().value,[movedOriginal],movedOriginal.pitchCurve[0].pitch,groupBounds([movedOriginal]),0,12.5,host.snapshot().value.reference,{horizontal:false}));
    check(host.commit(movePlan)&&host.snapshot().value===movePlan.document,'coordinator displacement preview parity');
    check(host.undo()&&host.redo()&&host.snapshot().value===movePlan.document,'coordinator single history PCM state');
    const nativeSave=host.beginSave();
    check(host.completeSave(nativeSave,{success:true}),'coordinator save baseline');
    // Persist through actual browser IndexedDB, then reconstruct a fresh
    // canonical session before rendering the same independently known curve.
    const {openRecoveryDatabase,createIndexedRecoveryStore,createTransactionalRecovery,queuePitchRecovery,restorePitchRecovery}=await import(url);
    const recoveryName='xen-pcm-recovery-'+crypto.randomUUID();
    const recoveryStore=createIndexedRecoveryStore(await openRecoveryDatabase({name:recoveryName}));
    let displacedDoc;
    try{
      const recovery=await createTransactionalRecovery({store:recoveryStore});
      queuePitchRecovery(host,recovery);check(await recovery.flush(),'native PCM recovery transaction');
      const reopened=await createTransactionalRecovery({store:recoveryStore});
      const recoveredHost=createPitchWorkstationSession(createPitchDocument({project:createPitchContourProject()}));
      const result=await restorePitchRecovery(recoveredHost,reopened,'current');
      check(result.restored&&result.acknowledged,'native PCM recovery acknowledgment');
      displacedDoc=recoveredHost.snapshot().value;
      check(encodePitchDocument(displacedDoc)===nativeSave.text,'recovered native PCM bytes');
      check(!recoveredHost.snapshot().dirty&&!recoveredHost.snapshot().canUndo,'recovered save baseline and fresh history');
    }finally{recoveryStore.close();indexedDB.deleteDatabase(recoveryName);}
    console.log('Native PCM fixture restored through actual IndexedDB');
    check(displacedDoc.project.events[0].knotIndex===1&&displacedDoc.project.events[0].displacementCents===12.5,'persisted displacement and middle knot');
    const dispContext=new OfflineAudioContext(1,2*sr,sr);
    const dispAudio=createXenAudioEngine({createContext:()=>({state:'running',currentTime:0,sampleRate:sr,destination:dispContext.destination,createGain:dispContext.createGain.bind(dispContext),createOscillator:dispContext.createOscillator.bind(dispContext),createWaveShaper:dispContext.createWaveShaper.bind(dispContext)})});
    await dispAudio.prepare();
    const dispEvents=toPitchContourAudioEvents(displacedDoc.project,{audioStartSeconds:.1,fromSeconds:0,warp:{maxErrorCents:.025}});
    check(dispAudio.scheduleFrequencyVoices(dispEvents,{groupId:'transport'}).length===1,'persisted displaced voice');
    const dispPCM=(await dispContext.startRendering()).getChannelData(0),dispCrossings=[];
    for(let i=Math.ceil(.15*sr);i<Math.floor(1.45*sr);i++)if(dispPCM[i-1]<=0&&dispPCM[i]>0)dispCrossings.push((i-1-dispPCM[i-1]/(dispPCM[i]-dispPCM[i-1]))/sr);
    const dispOracle=t=>360*2**((12.5-600+600*Math.min(2*Math.expm1((t-.1)/2),1.5))/1200);
    let persistedDisplacementWorst=0;
    for(let i=1;i<dispCrossings.length;i++){const x=dispCrossings[i-1],y=dispCrossings[i],avg=(dispOracle(x)+4*dispOracle((x+y)/2)+dispOracle(y))/6;persistedDisplacementWorst=Math.max(persistedDisplacementWorst,Math.abs(1200*Math.log2(1/(y-x)/avg)));}
    check(dispCrossings.length>300&&persistedDisplacementWorst<.5,'coordinator edited and persisted displaced native PCM '+persistedDisplacementWorst);
    let tonalSnapWorst=0;
    {
    // Author a 13edt reference with the same pure editor and snap source
    // as the live host. Draw absolute, save/reopen and retune its root:
    // the note must not follow the root because snapping never binds.
    const {proposeTonalContext,createSecondsEvent}=await import(url);
    const tonalHost=createPitchWorkstationSession(createPitchDocument({project:createPitchContourProject()}));
    const proposal=proposeTonalContext(null,{kind:'create',spec:{kind:'equal',referenceId:'edt',newRoot:true,rootId:'R',rootHz:240,period:'3/1',divisions:'13'}});
    check(tonalHost.commit(tonalHost.prepareReference(proposal.context,proposal.options)),'tonal editor construction');
    tonalHost.configure({snapSource:'tonal',pitchTargets:[{referenceId:'edt',memberId:'step-7'}],pitchVisible:'none'});
    const tonalExpectedHz=240*3**(7/13);
    const tonalSnap=tonalHost.snap(hzToPitch(tonalExpectedHz*1.002));
    const tonalNote=tonalHost.prepare({kind:'draw',event:createSecondsEvent(createNote({id:'tonal-note',start:0,duration:1,pitch:tonalSnap.pitch,amplitude:.2}))});
    check(tonalHost.commit(tonalNote),'tonal absolute note drawing');
    const tonalBeforeRoot=tonalHost.snapshot().value.project.events[0];
    const changedRoot=proposeTonalContext(tonalHost.snapshot().value.project.context,{kind:'root-hz',rootId:'R',hz:260});
    check(tonalHost.commit(tonalHost.prepareReference(changedRoot.context,changedRoot.options)),'tonal stable root retune');
    check(tonalHost.snapshot().value.project.events[0]===tonalBeforeRoot,'tonal absolute note independent of root');
    const savedTonal=decodePitchDocument(encodePitchDocument(tonalHost.snapshot().value));
    const tonalProject=await import(url),tonalPCM=await render(tonalProject.realizePitchContourProject(savedTonal.project),0),tonalCrossings=[];
    for(let i=Math.ceil(.2*sr);i<Math.floor(.95*sr);i++)if(tonalPCM[i-1]<=0&&tonalPCM[i]>0)tonalCrossings.push((i-1-tonalPCM[i-1]/(tonalPCM[i]-tonalPCM[i-1]))/sr);
    tonalSnapWorst=0;
    for(let i=1;i<tonalCrossings.length;i++)tonalSnapWorst=Math.max(tonalSnapWorst,Math.abs(1200*Math.log2(1/(tonalCrossings[i]-tonalCrossings[i-1])/tonalExpectedHz)));
    check(tonalCrossings.length>200&&tonalSnapWorst<.5,'authored 13edt absolute snap PCM '+tonalSnapWorst);
    check(tonalPCM.slice(Math.ceil(1.2*sr)).every(x=>x===0),'tonal note silent tail');
    }
    let identityInteractionWorst=0;
    {
      const {proposeTonalContext,parseIdentityTarget,dependencyOptions,createPitchWorkstationSession,createPitchDocument,encodePitchDocument,decodePitchDocument,createPitchContourProject,createBeatEvent,realizePitchContourProject,isPitchAnchoredContour,openRecoveryDatabase,createIndexedRecoveryStore,createTransactionalRecovery,queuePitchRecovery,restorePitchRecovery}=await import(url);
      const c=proposeTonalContext(null,{kind:'create',spec:{kind:'ratios',referenceId:'ji',rootId:'R',newRoot:true,rootHz:240,period:'2/1',members:'a 1/1\nb 5/4\nc 10/8'}}).context;
      const native=createBeatEvent({anchor:'beats',id:'identity-curve',startBeat:'0/1',durationBeats:'2/1',amplitude:.2,pitchCurve:[{offsetBeats:'0/1',pitch:hzToPitch(220)},{offsetBeats:'1/1',pitch:hzToPitch(275)},{offsetBeats:'3/2',pitch:hzToPitch(330)}]});
      const host=createPitchWorkstationSession(createPitchDocument({project:createPitchContourProject({context:c,tempoMap:map,events:[native]})}));
      const target=id=>parseIdentityTarget(host.snapshot().value.project.context,{kind:'degree',referenceId:'ji',memberId:id,periodIndex:'0'});
      const commit=command=>check(host.commit(host.prepare(command)),'identity interaction command '+command.kind);
      commit({kind:'bind',id:'identity-curve',identity:target('c'),knotIndex:1,mode:'align'});
      commit({kind:'reassign',id:'identity-curve',identity:target('b'),mode:'preserve'});
      const proposal=proposeTonalContext(c,{kind:'root-hz',rootId:'R',hz:264});
      const choices=dependencyOptions(host.snapshot().value.project,proposal,[{eventId:'identity-curve',kind:'retain',mode:'follow'}]);
      check(host.commit(host.prepareReference(proposal.context,choices)),'identity root follow transaction');
      const beforeDetach=host.snapshot().value,pre=encodePitchDocument(beforeDetach);
      const db=createIndexedRecoveryStore(await openRecoveryDatabase({name:'xen-identity-pcm-'+crypto.randomUUID()}));
      let recovered,detachedIdentityProject;
      try{
       const rec=await createTransactionalRecovery({store:db});queuePitchRecovery(host,rec);check(await rec.flush(),'identity recovery flush');
       const fresh=createPitchWorkstationSession(createPitchDocument({project:createPitchContourProject()}));
       const reopened=await createTransactionalRecovery({store:db});
       const result=await restorePitchRecovery(fresh,reopened,'current');check(result.restored&&result.acknowledged,'identity recovery acknowledgment');
       check(encodePitchDocument(fresh.snapshot().value)===pre,'identity recovery canonical bytes');
       recovered=fresh.snapshot().value;
       check(fresh.commit(fresh.prepare({kind:'detach',ids:['identity-curve']})),'identity detach after recovery');
       check(!isPitchAnchoredContour(fresh.snapshot().value.project.events[0]),'absolute after detach');
       check(JSON.stringify(realizePitchContourProject(fresh.snapshot().value.project))===JSON.stringify(realizePitchContourProject(recovered.project)),'detach exact realization');
       detachedIdentityProject=decodePitchDocument(encodePitchDocument(fresh.snapshot().value)).project;
      }finally{db.close();}
      const reopened=decodePitchDocument(encodePitchDocument(recovered));
      const pcm=await render(realizePitchContourProject(reopened.project),0),crossings=[];
      const detachedIdentityPCM=await render(realizePitchContourProject(detachedIdentityProject),0);
      check(pcm.length===detachedIdentityPCM.length&&pcm.every((x,i)=>x===detachedIdentityPCM[i]),'detached/recovered native PCM sample identity');
      for(let i=Math.ceil(.16*sr);i<Math.floor(1.43*sr);i++)if(pcm[i-1]<=0&&pcm[i]>0)crossings.push((i-1-pcm[i-1]/(pcm[i]-pcm[i-1]))/sr);
      // Middle knot aligns to 300 Hz; following a 240->264 root multiplies
      // the entire contour by 1.1. Independent inverse tempo integral.
      const oracle=t=>{const b=Math.max(0,2*Math.expm1((t-.1)/2));return 330*(b<=1?(220/275)**(1-b):(330/275)**Math.min(1,(b-1)*2));};
      for(let i=1;i<crossings.length;i++){const x=crossings[i-1],y=crossings[i],avg=(oracle(x)+4*oracle((x+y)/2)+oracle(y))/6;identityInteractionWorst=Math.max(identityInteractionWorst,Math.abs(1200*Math.log2(1/(y-x)/avg)));}
      check(crossings.length>250&&identityInteractionWorst<.5,'identity binding/reassignment/retune/recovery PCM '+identityInteractionWorst);
      check(pcm.slice(Math.ceil(1.6*sr)).every(x=>x===0),'identity recovery silent tail');
    }
    let transformInteractionWorst=0,transformQuantizeWorst=0,shapeRetuneWorst=0;
    {
     const {proposeTonalContext,parseIdentityTarget,transformationCommand,createPitchWorkstationSession,createPitchDocument,encodePitchDocument,decodePitchDocument,createPitchContourProject,createBeatEvent,realizePitchContourProject,isPitchAnchoredContour,openRecoveryDatabase,createIndexedRecoveryStore,createTransactionalRecovery,queuePitchRecovery,restorePitchRecovery}=await import(url);
     const c=proposeTonalContext(null,{kind:'create',spec:{kind:'ratios',referenceId:'ji',rootId:'R',newRoot:true,rootHz:240,period:'2/1',members:'a 1/1\nb 5/4\nc 10/8'}}).context;
     const ev=createBeatEvent({anchor:'beats',id:'transform-curve',startBeat:'0/1',durationBeats:'2/1',amplitude:.2,pitchCurve:[{offsetBeats:'0/1',pitch:hzToPitch(220)},{offsetBeats:'1/1',pitch:hzToPitch(275)},{offsetBeats:'3/2',pitch:hzToPitch(330)}]});
     const h=createPitchWorkstationSession(createPitchDocument({project:createPitchContourProject({context:c,tempoMap:map,events:[ev]})}));
     check(h.commit(h.prepare({kind:'bind',id:'transform-curve',identity:parseIdentityTarget(c,{kind:'degree',referenceId:'ji',memberId:'c',periodIndex:'0'}),knotIndex:1,mode:'preserve'})),'transform PCM native bind');
     const act=draft=>check(h.commit(h.prepare(transformationCommand(h.snapshot(),['transform-curve'],draft).command)),'transform PCM '+draft.kind);
     act({kind:'interval',interval:'3/2',convert:true});act({kind:'ed',period:'3/1',divisions:'13',steps:'2'});act({kind:'cents',cents:'-37.125'});
     const factor=1.5*3**(2/13)*2**(-37.125/1200);
     const oracle=(t,frequencies)=>{const b=Math.max(0,2*Math.expm1((t-.1)/2));return b<=1?frequencies[0]*(frequencies[1]/frequencies[0])**b:frequencies[1]*(frequencies[2]/frequencies[1])**Math.min(1,(b-1)*2);};
     async function measure(doc,freqs){
      const p=await render(realizePitchContourProject(doc.project),0),zs=[];
      for(let i=Math.ceil(.16*sr);i<Math.floor(1.43*sr);i++)if(p[i-1]<=0&&p[i]>0)zs.push((i-1-p[i-1]/(p[i]-p[i-1]))/sr);
      let worst=0;for(let i=1;i<zs.length;i++){const x=zs[i-1],y=zs[i],avg=(oracle(x,freqs)+4*oracle((x+y)/2,freqs)+oracle(y,freqs))/6;worst=Math.max(worst,Math.abs(1200*Math.log2(1/(y-x)/avg)));}
      check(zs.length>250&&worst<.5,'transform native PCM '+worst);check(p.slice(Math.ceil(1.6*sr)).every(x=>x===0),'transform silent tail');return worst;
     }
     transformInteractionWorst=await measure(decodePitchDocument(encodePitchDocument(h.snapshot().value)),[220*factor,275*factor,330*factor]);
     h.configure({snapSource:'tonal',pitchTargets:[{referenceId:'ji',memberId:'a'}]});
     act({kind:'quantize',eventId:'transform-curve',knotIndex:'1'});
     const quantized=encodePitchDocument(h.snapshot().value),db=createIndexedRecoveryStore(await openRecoveryDatabase({name:'xen-transform-pcm-'+crypto.randomUUID()}));let recovered;
     try{const rec=await createTransactionalRecovery({store:db});queuePitchRecovery(h,rec);check(await rec.flush(),'transform recovery flush');
      const fresh=createPitchWorkstationSession(createPitchDocument({project:createPitchContourProject()})),reopened=await createTransactionalRecovery({store:db});
      const result=await restorePitchRecovery(fresh,reopened,'current');check(result.restored&&result.acknowledged,'transform recovery acknowledgment');recovered=fresh.snapshot().value;check(encodePitchDocument(recovered)===quantized,'transform recovery canonical bytes');
     }finally{db.close();}
     transformQuantizeWorst=await measure(recovered,[384,480,576]);
     h.configure({pitchTargets:'all'});act({kind:'retune',source:'active',detach:true});check(!isPitchAnchoredContour(h.snapshot().value.project.events[0]),'shape retune detach');
     // Geometric midpoint of 300 and 480 Hz is sqrt(144000) < 384 Hz.
     shapeRetuneWorst=await measure(decodePitchDocument(encodePitchDocument(h.snapshot().value)),[480,480,600]);
    }
    const persistedOnsetErrorSamples=Math.abs(dispPCM.findIndex(x=>Math.abs(x)>1e-7)-.1*sr);
    check(persistedOnsetErrorSamples<=3,'persisted onset samples '+persistedOnsetErrorSamples);
    check(dispPCM.slice(Math.ceil(1.6*sr)).every(x=>x===0),'persisted displacement silent tail');
    // Real PCM click under a nonlinear tempo map, after a seek. Verify the
    // onset against an independent analytic integral, and the same beat's
    // musical adapter onset. No click before the seek or at project end.
    const clickGrid=createReferenceGrid({period:2,levels:[{id:'custom-pulse',role:'pulse',steps:[1,1]}]});
    const clickFrom=.2,clickEnd=projectBeat(map,2).seconds,clickAnchor=.1;
    const clicks=metronomeAudioEvents(clickGrid,map,clickFrom,clickEnd);
    check(clicks.length===1,'metronome seek/end boundary');
    const expectedClick=clickAnchor+2*Math.log(1.5)-clickFrom;
    const beatNote=createAnchoredProject({tempoMap:map,events:[createBeatEvent({anchor:'beats',id:'aligned',startBeat:1,durationBeats:'1/2',amplitude:.1,pitchCurve:[{offsetBeats:0,pitch:hzToPitch(330)}]})]});
    const noteOn=toAnchoredAudioEvents(beatNote,{audioStartSeconds:clickAnchor,fromSeconds:clickFrom})[0].onsetAudioSeconds;
    check(Math.abs(noteOn-(clickAnchor+clicks[0].onsetAudioSeconds))<1e-10,'click/music alignment');
    const cc=new OfflineAudioContext(1,2*sr,sr);
    const ca=createXenAudioEngine({createContext:()=>({state:'running',currentTime:0,sampleRate:sr,destination:cc.destination,createGain:cc.createGain.bind(cc),createOscillator:cc.createOscillator.bind(cc),createWaveShaper:cc.createWaveShaper.bind(cc)})});
    await ca.prepare();
    const ct=ca.scheduleFrequencyVoices(clicks.map(e=>({...e,onsetAudioSeconds:e.onsetAudioSeconds+clickAnchor,releaseAudioSeconds:e.releaseAudioSeconds+clickAnchor})),{groupId:'transport'});
    check(ct.length===1,'click voice count');
    const cp=(await cc.startRendering()).getChannelData(0);
    const first=cp.findIndex(x=>Math.abs(x)>1e-7),clickErrorSamples=Math.abs(first-expectedClick*sr);
    check(first>=0&&clickErrorSamples<=3,'native metronome onset error in samples: '+clickErrorSamples);
    check(cp.slice(Math.ceil((expectedClick+.15)*sr)).every(x=>x===0),'metronome silent tail');
    // Concurrent native PCM, independent analytic onset oracle, both policies.
    const multi=createPulseReferenceCollection({period:2,streams:[{id:'A',count:2},{id:'B',count:4}]});
    const streams=[{id:'low',selection:[{gridId:'A',levelId:'pulse'}],frequencyHz:440},{id:'high',selection:[{gridId:'B',levelId:'pulse'}],frequencyHz:1600}];
    async function renderClicks(events){
      const ctx=new OfflineAudioContext(1,2*sr,sr);
      const engine=createXenAudioEngine({createContext:()=>({state:'running',currentTime:0,sampleRate:sr,destination:ctx.destination,createGain:ctx.createGain.bind(ctx),createOscillator:ctx.createOscillator.bind(ctx),createWaveShaper:ctx.createWaveShaper.bind(ctx)})});
      await engine.prepare();
      const tokens=engine.scheduleFrequencyVoices(events.map(e=>({...e,onsetAudioSeconds:e.onsetAudioSeconds+clickAnchor,releaseAudioSeconds:e.releaseAudioSeconds+clickAnchor})),{groupId:'transport'});
      check(tokens.length===events.length,'concurrent click voice count');
      return (await ctx.startRendering()).getChannelData(0);
    }
    const separate=collectionMetronomeAudioEvents(multi,map,clickFrom,clickEnd,{streams,coincidence:'separate'});
    const merged=collectionMetronomeAudioEvents(multi,map,clickFrom,clickEnd,{streams,coincidence:'merge'});
    check(separate.length===4&&merged.length===3,'concurrent coincidence policy counts');
    const expectedOnsets=[.5,1,1.5].map(b=>clickAnchor+2*Math.log1p(b/2)-clickFrom);
    const separatePCM=await renderClicks(separate),mergedPCM=await renderClicks(merged);
    let multiClickErrorSamples=0;
    for(const signal of [separatePCM,mergedPCM]){
      let prior=0;
      for(const onset of expectedOnsets){
        const expected=onset*sr,lo=Math.floor(expected)-8,hi=Math.ceil(expected)+8;
        check(signal.slice(prior,lo).every(x=>x===0),'concurrent silence before click');
        const hit=signal.slice(lo,hi).findIndex(x=>Math.abs(x)>1e-7);
        check(hit>=0,'missing native concurrent onset');
        multiClickErrorSamples=Math.max(multiClickErrorSamples,Math.abs(lo+hit-expected));
        // Existing audio engine fades for 60 ms AFTER the 35 ms scheduled
        // click duration. Silence is required after that natural envelope.
        prior=Math.ceil((onset+.035+.060+.005)*sr);
      }
      check(signal.slice(prior).every(x=>x===0),'concurrent silent tail');
    }
    check(multiClickErrorSamples<=3,'concurrent onset error '+multiClickErrorSamples);
    function component(signal,hz){
      let re=0,im=0;const start=Math.ceil((expectedOnsets[1]+.01)*sr),end=Math.floor((expectedOnsets[1]+.03)*sr);
      for(let i=start;i<end;i++){const p=2*Math.PI*hz*i/sr;re+=signal[i]*Math.cos(p);im+=signal[i]*Math.sin(p);}
      return 2*Math.hypot(re,im)/(end-start);
    }
    const separateHigh=component(separatePCM,1600),mergedHigh=component(mergedPCM,1600),separateLow=component(separatePCM,440);
    check(separateHigh>.003&&separateLow>.003&&separateHigh>4*mergedHigh,'concurrent timbres / merged winner');
    const multiMusicOnsetDifferenceSeconds=Math.abs(noteOn-(clickAnchor+separate.find(e=>e.voiceId.endsWith(':1/1')).onsetAudioSeconds));
    check(multiMusicOnsetDifferenceSeconds<1e-10,'concurrent music onset alignment');
    // Actual transport, empty musical project, native PCM under a ramp.
    // Wide bounded lookahead covers this short fixture in a single pump;
    // the fake timer only prevents further pumps in offline rendering.
    const offline=new OfflineAudioContext(1,2*sr,sr);
    const standaloneAudio=createXenAudioEngine({createContext:()=>({state:'running',currentTime:0,sampleRate:sr,destination:offline.destination,createGain:offline.createGain.bind(offline),createOscillator:offline.createOscillator.bind(offline),createWaveShaper:offline.createWaveShaper.bind(offline)})});
    const standalone=createXenTransport({audio:standaloneAudio,leadSeconds:clickAnchor,lookaheadSeconds:2,setTimer:()=>1,clearTimer:()=>{},getMetronome:()=>({collection:multi,tempoMap:map,standaloneEndSeconds:clickEnd,options:{streams,coincidence:'separate'}})});
    const emptyProject=createProject();
    await standalone.seek(clickFrom,emptyProject);
    check(await standalone.play(emptyProject),'standalone transport starts without music');
    check(standalone.snapshot().statistics.scheduled===4,'standalone native voice count');
    check(standalone.snapshot().duration===clickEnd,'standalone explicit end');
    const standalonePCM=(await offline.startRendering()).getChannelData(0);
    let standaloneErrorSamples=0,prior=0;
    for(const onset of expectedOnsets){
      const expected=onset*sr,lo=Math.floor(expected)-8,hi=Math.ceil(expected)+8;
      check(standalonePCM.slice(prior,lo).every(v=>v===0),'standalone silence before onset');
      const hit=standalonePCM.slice(lo,hi).findIndex(v=>Math.abs(v)>1e-7);
      check(hit>=0,'standalone native onset');
      standaloneErrorSamples=Math.max(standaloneErrorSamples,Math.abs(lo+hit-expected));
      prior=Math.ceil((onset+.1)*sr);
    }
    check(standaloneErrorSamples<=3,'standalone onset error '+standaloneErrorSamples);
    check(standalonePCM.slice(prior).every(v=>v===0),'standalone silent tail');
    check(component(standalonePCM,440)>.003&&component(standalonePCM,1600)>.003,'standalone concurrent native frequencies');
    check(emptyProject.events.length===0,'standalone does not modify project');
    return {transformInteractionWorst,transformQuantizeWorst,shapeRetuneWorst,identityInteractionWorst,tonalSnapWorst,indexedRecoveryNativePitchWorst:persistedDisplacementWorst,canvasHostNativePitchWorst:persistedDisplacementWorst,coordinatorNativePitchWorst:persistedDisplacementWorst,persistedDisplacementWorst,persistedOnsetErrorSamples,degreeTransactionWorst,detachedTransactionWorst,anchoredContourWorst,absoluteContourWorst,pitchEditWorst,standaloneErrorSamples,multiClickErrorSamples,multiMusicOnsetDifferenceSeconds,separateHigh,mergedHigh,separateLow,clickErrorSamples,clickMusicOnsetDifferenceSeconds:Math.abs(noteOn-(clickAnchor+clicks[0].onsetAudioSeconds)),sampleRate:sr,seekedGlideCycles:z.length-1,maxCurveErrorCents:worst,polyphony330:m330,polyphony550:m550,warpedGlideCycles:crossings.length-1,maxWarpedCurveErrorCents:warpWorst};
  },url);
  console.log('Model-to-PCM integration passed:',JSON.stringify(metrics));
}finally{await browser.close();}
