// Real IndexedDB transactions from independent tabs in one origin.
import assert from 'node:assert/strict';
export async function verifyIndexedRecovery(browser,url){
 const context=await browser.newContext(),a=await context.newPage(),b=await context.newPage();
 try{
  const pageUrl=new URL('/apps/workstation/index.html',url).href;
  await Promise.all([a.goto(pageUrl),b.goto(pageUrl)]);
  const init=async name=>{
   const {openRecoveryDatabase,createIndexedRecoveryStore}=await import('/apps/workstation/indexed-recovery-store.mjs');
   const {createTransactionalRecovery}=await import('/apps/workstation/transactional-recovery.mjs');
   const {createPitchDocument}=await import('/apps/workstation/pitch-document.mjs');
   const {createPitchContourProject,createSecondsEvent}=await import('/packages/xen-music/index.mjs');
   const db=await openRecoveryDatabase({name}),store=createIndexedRecoveryStore(db);
   const recovery=await createTransactionalRecovery({store,now:()=>42});
   const doc=n=>createPitchDocument({project:createPitchContourProject({events:[createSecondsEvent({id:'a',start:0,duration:1,amplitude:.2,pitchCurve:[{offsetSeconds:0,pitch:10000+n}]})]})});
   window.__indexedTest={store,recovery,doc,createTransactionalRecovery,db};
  };
  const name='xen-recovery-browser-'+Date.now();
  await Promise.all([a.evaluate(init,name),b.evaluate(init,name)]);
  const race=await Promise.all([a.evaluate(async()=>{const x=window.__indexedTest;x.recovery.queue(x.doc(1),true);return x.recovery.flush();}),
   b.evaluate(async()=>{const x=window.__indexedTest;x.recovery.queue(x.doc(2),false);return x.recovery.flush();})]);
  assert.equal(race.filter(Boolean).length,1);
  const winner=race[0]?a:b,loser=race[0]?b:a;
  assert.equal(await loser.evaluate(()=>window.__indexedTest.recovery.snapshot().conflict),true);
  const second=await winner.evaluate(async()=>{const x=window.__indexedTest;x.recovery.queue(x.doc(3),true);await x.recovery.flush();return JSON.parse(await x.store.read());});
  assert.equal(second.generation,2);assert.ok(second.previous);
  const restored=await loser.evaluate(async()=>{const x=window.__indexedTest;
   const {createPitchDocumentSession}=await import('/apps/workstation/pitch-document-session.mjs');
   const {restorePitchRecovery}=await import('/apps/workstation/pitch-recovery-session.mjs');
   const r=await x.createTransactionalRecovery({store:x.store,now:()=>43}),h=createPitchDocumentSession(x.doc(9));
   const out=await restorePitchRecovery(h,r,'previous');return {restored:out.restored,acknowledged:out.acknowledged,generation:r.snapshot().generation,pitch:h.snapshot().value.project.events[0].event.pitchCurve[0].pitch};});
  assert.equal(restored.restored,true);assert.equal(restored.acknowledged,true);assert.equal(restored.generation,3);assert.equal(restored.pitch,race[0]?10001:10002);
  assert.equal(await winner.evaluate(()=>window.__indexedTest.recovery.externalChange()),false);
  // Exercise full symbolic, mixed-time v5 recovery in each actual engine,
  // after the prior-generation promotion. Reopen the acknowledged slot,
  // explicitly restore it, then publish a complete new mixed document.
  const mixed=await loser.evaluate(async()=>{
   const x=window.__indexedTest;
   const m=await import('/packages/xen-math/index.mjs');
   const music=await import('/packages/xen-music/index.mjs');
   const rhythm=await import('/packages/xen-rhythm/index.mjs');
   const {createPitchDocument,encodePitchDocument,decodePitchDocument}=await import('/apps/workstation/pitch-document.mjs');
   const {createPitchDocumentSession}=await import('/apps/workstation/pitch-document-session.mjs');
   const {restorePitchRecovery,queuePitchRecovery}=await import('/apps/workstation/pitch-recovery-session.mjs');
   const v=(n,d=1n)=>m.normalizeIntervalValue(m.makeRationalExpr(m.BigRational.from(n,d)));
   const context=(a,b)=>{
    const tuning=m.createTuningReference({id:'t',rootHz:240,period:v(2n),members:[{id:'a',interval:a},{id:'b',interval:b}]});
    return m.createPitchIdentityContext([{id:'r',hz:240}],m.createPitchReferenceCollection([m.createTuningPitchReference('ref',tuning)]),[{referenceId:'ref',rootId:'r'}]);
   };
   const c=context(v(4n,3n),v(4n,3n)),tempoMap=rhythm.createTempoMap({points:[{beat:0,bpm:60,interpolation:'linear-bpm'},{beat:2,bpm:120,interpolation:'step'}]});
   const e=music.reconstructPitchContour({anchor:'beats',id:'glide',startBeat:'0/1',durationBeats:'2/1',amplitude:.2,
    pitchAnchor:m.degreePitchIdentity({referenceId:'ref',memberId:'b',periodIndex:-1n}),knotIndex:1,displacementCents:12.5,offsets:[{offsetBeats:'0/1',cents:-300},{offsetBeats:'1/1',cents:0},{offsetBeats:'3/2',cents:150}]},c);
   const d=createPitchDocument({project:music.createPitchContourProject({context:c,tempoMap,events:[e,...x.doc(0).project.events]}),
    rhythm:rhythm.createReferenceCollection([{id:'main',grid:rhythm.createReferenceGrid({period:2,levels:[]})}])});
   const serialized=encodePitchDocument(d),r=await x.createTransactionalRecovery({store:x.store,now:()=>44}),h=createPitchDocumentSession(x.doc(9));
   if(!(await restorePitchRecovery(h,r,'current')).acknowledged)throw Error('prior restore failed');
   h.edit(()=>d);queuePitchRecovery(h,r);
   if(!await r.flush())throw Error('mixed recovery write failed');
   const next=await x.createTransactionalRecovery({store:x.store,now:()=>45}),restored=await next.read('current');
   if(encodePitchDocument(restored.value)!==serialized)throw Error('mixed recovery bytes differ');
   const native=restored.value.project.events[0],history=music.createPitchDependencyHistory(restored.value.project);
   const plan=history.plan(context(v(5n,4n),v(3n,2n)),{retainReferenceIds:['ref']});
   if(!history.commit(plan))throw Error('post-recovery retune failed');
   const realized=music.realizePitchContourProject(history.snapshot().value,{maxErrorCents:.025}).events[0];
   let maxError=0;for(let j=0;j<=1000;j++){
    const t=2*Math.log(2)*j/1000,beat=2*Math.expm1(t/2);
    const expected=1200*Math.log2(180)+12.5-300+300*Math.min(beat,1.5);
    maxError=Math.max(maxError,Math.abs(music.pitchAt(realized,Math.min(t,realized.duration))-expected));
   }
   return {member:native.pitchAnchor.position.memberId,index:String(native.pitchAnchor.position.periodIndex),displacement:native.displacementCents,
    knot:native.knotIndex,dirty:restored.dirty,tempo:restored.value.project.tempoMap.points[0].interpolation,maxError};
  });
  assert.equal(mixed.member,'b');assert.equal(mixed.index,'-1');assert.equal(mixed.displacement,12.5);assert.equal(mixed.knot,1);
  assert.equal(mixed.dirty,true);assert.equal(mixed.tempo,'linear-bpm');
  assert.ok(mixed.maxError<=.025001);
  console.log('IndexedDB mixed recovery passed: '+JSON.stringify(mixed));
  // Abort a real readwrite transaction after queuing a put; previous record
  // must remain unchanged. Quota-specific failure is covered by injected tests.
  const abort=await loser.evaluate(async()=>{const x=window.__indexedTest,before=await x.store.read();
   await new Promise(resolve=>{const t=x.db.transaction('working-copy','readwrite');t.onabort=resolve;t.objectStore('working-copy').put('corrupt','active');t.abort();});
   return (await x.store.read())===before;});
  assert.equal(abort,true);
  await Promise.all([a,b].map(p=>p.evaluate(()=>window.__indexedTest.db.close())));
  console.log('IndexedDB browser recovery passed: two-tab CAS, prior-generation restoration, conflict detection and transaction rollback');
 }finally{await context.close();}
}
