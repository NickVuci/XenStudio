import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../../../packages/xen-math/index.mjs';
import * as music from '../../../packages/xen-music/index.mjs';
import * as R from '../tuning-rail-model.mjs';
import {createPitchDocument,encodePitchDocument,decodePitchDocument} from '../pitch-document.mjs';
import {affectedDependencies} from '../event-identity.mjs';
const near=(a,b,tol=1e-6)=>assert.ok(Math.abs(a-b)<=tol,a+' != '+b);
const base={rootHz:220,period:'2/1',scale:null};
function plan(c,t){const p=R.planRail(c,{...base,...t});assert.ok(p,'expected a change');return p.context;}
const roundtrip=c=>decodePitchDocument(encodePitchDocument(createPitchDocument({project:music.createPitchContourProject({context:c})}))).project.context;

test('equal divisions, root and period are created on one fresh root and read back',()=>{
 const c=plan(null,{tuning:{family:'equal',divisions:19}});
 const r=R.readRail(c);
 assert.equal(r.tuning.label,'19-EDO');assert.equal(r.root.hz,220);assert.equal(r.rootId,'R1');
 near(r.tuning.stepCents,1200/19);
 const t=plan(c,{period:'3/1',tuning:{family:'equal',divisions:13}});
 assert.equal(R.readRail(t).tuning.label,'13-EDT');assert.equal(t.roots.length,1);
 assert.equal(R.planRail(t,{...base,period:'3/1',tuning:{family:'equal',divisions:13}}),null,'unchanged target is a no-op');
});

test('scales follow tuning changes: MOS refits, named and custom scales remap',()=>{
 let c=plan(null,{tuning:{family:'equal',divisions:12},scale:{kind:'named',id:'major'}});
 assert.deepEqual(R.readRail(c).scaleIndices,[0,2,4,5,7,9,11]);
 assert.equal(R.readRail(c).scale.kind,'mos','major in 12-EDO is recognised as 5L 2s');
 c=plan(c,{tuning:{family:'equal',divisions:19},scale:R.readRail(c).scale});
 assert.deepEqual(R.readRail(c).scaleIndices,[0,3,6,8,11,14,17]);
 c=plan(c,{tuning:{family:'just',ratios:R.JI_PRESETS[0].ratios},scale:R.readRail(c).scale});
 assert.equal(R.readRail(c).tuning.preset,'5-limit');assert.deepEqual(R.readRail(c).scaleIndices,[0,2,4,5,7,9,11]);
 c=plan(c,{tuning:{family:'just',ratios:R.JI_PRESETS[0].ratios},scale:null});
 assert.equal(R.readRail(c).scaleRef,null);
});

test('just ratios reduce into the period and keep their labels',()=>{
 const c=plan(null,{period:'2/1',tuning:{family:'just',ratios:'1/1 9/4 5/2 3/1 2/1'}});
 const ref=R.readRail(c).tuningRef;
 assert.deepEqual(ref.members.map(x=>x.label),['1/1','9/8','5/4','3/2']);
 const bp=plan(null,{period:'3/1',tuning:{family:'just',ratios:R.JI_PRESETS.find(p=>p.id==='bohlen-pierce').ratios}});
 assert.equal(R.readRail(bp).tuning.preset,'bohlen-pierce');assert.equal(R.readRail(bp).tuning.size,13);
});

test('temperament generator chains are exact, period-reduced and recognised after save/load',()=>{
 const c=roundtrip(plan(null,{tuning:{family:'temperament',generator:'5^(1/4)',count:12,down:3}}));
 const r=R.readRail(c);
 assert.equal(r.tuning.family,'temperament');assert.equal(r.tuning.preset,'meantone-quarter');assert.equal(r.tuning.down,3);
 const cents=r.tuningRef.members.map(x=>R.centsOf(x.interval));
 assert.ok(cents.every((x,i)=>i===0||x>cents[i-1]),'members ascend');
 near(cents[r.tuningRef.members.findIndex(x=>x.id==='g-1')],1200*Math.log2(5)/4);
});

test('interval text: ratios, powers and products are exact',()=>{
 assert.equal(m.intervalValueKey(R.parseIntervalText('2^(7/12)')),'2:7/12');
 assert.equal(R.formatInterval(R.parseIntervalText('(10/3)^(1/3)')),'2^(1/3)·3^(-1/3)·5^(1/3)');
 assert.equal(R.formatInterval(R.parseIntervalText('9/8')),'9/8');
 assert.throws(()=>R.parseIntervalText('1.5'));assert.throws(()=>R.parsePeriod('1/2'));
});

test('MOS options and modes',()=>{
 assert.ok(R.mosOptions(12).some(o=>o.a===5&&o.b===2&&o.L===2&&o.s===1));
 assert.deepEqual(R.mosModes(5,2).map(x=>x.label.split(' · ')[0]),['Lydian','Ionian','Mixolydian','Dorian','Aeolian','Phrygian','Locrian']);
 for(const o of R.mosOptions(31)){const idx=R.mosIndices(o.a,o.b,o.L,o.s,0);assert.equal(idx.length,o.a+o.b);assert.ok(idx.at(-1)<31);}
});

test('turning the tuning off removes only the rail references and its root',()=>{
 let c=plan(null,{tuning:{family:'equal',divisions:12},scale:{kind:'named',id:'minor'}});
 c=plan(c,{tuning:null});
 assert.equal(c.collection.references.length,0);assert.equal(c.roots.length,0);
});

test('visibility and snap targets select the scale and leave other references alone',()=>{
 const c=plan(null,{tuning:{family:'equal',divisions:12},scale:{kind:'named',id:'major-pentatonic'}});
 const s=R.railSelection(c,{pitchVisible:[{referenceId:'other',memberId:'x'},{referenceId:'tuning',memberId:'step-1'}],pitchTargets:[]});
 assert.deepEqual(s.pitchVisible.map(p=>p.referenceId+'/'+p.memberId),['other/x','scale/step-0','scale/step-2','scale/step-4','scale/step-7','scale/step-9']);
 assert.equal(s.pitchTargets.length,5);
 assert.deepEqual(R.guideLabelFor(c,{referenceId:'scale',memberId:'step-7'}),{text:'7\\12',index:7,root:false,family:'equal',referenceId:'tuning'});
});

test('notes bound to the rail tuning are reported as dependencies before a change',()=>{
 const c=plan(null,{tuning:{family:'equal',divisions:12}});
 const identity=m.degreePitchIdentity({referenceId:'tuning',memberId:'step-7',periodIndex:0n});
 const free=music.createSecondsEvent({id:'n1',start:0,duration:1,amplitude:.2,pitchCurve:[{offsetSeconds:0,pitch:m.hzToPitch(330)}]});
 const project=music.createPitchContourProject({context:c,events:[music.bindPitchContour(free,c,identity)]});
 const proposal=R.planRail(c,{...base,tuning:{family:'equal',divisions:5}});
 const affected=affectedDependencies(project,proposal);
 assert.equal(affected.length,1);assert.equal(affected[0].canRetain,false,'step-7 does not exist in 5-EDO');
 assert.equal(affectedDependencies(project,R.planRail(c,{...base,rootHz:440,tuning:{family:'equal',divisions:12}}))[0].canRetain,true);
});

test('CR-006 turning off the rail restores free pitch only when no other snap targets remain',()=>{
 const tuned=plan(null,{tuning:{family:'equal',divisions:12}});
 const off=plan(tuned,{tuning:null});
 const old={snapSource:'tonal',pitchVisible:[],pitchTargets:[{referenceId:'tuning',memberId:'step-0'}]};
 assert.deepEqual(R.railSelection(off,old),{pitchVisible:[],pitchTargets:[],snapSource:'off'});
 const other={referenceId:'other',memberId:'x'};
 assert.deepEqual(R.railSelection(off,{...old,pitchTargets:[other]}),{pitchVisible:[],pitchTargets:[other]});
});

test('CR-007 scale members retain identity across a period change',()=>{
 const tuning={family:'equal',divisions:12},scale={kind:'named',id:'major'};
 const c=plan(null,{tuning,scale});
 const identity=m.degreePitchIdentity({referenceId:'scale',memberId:'step-7',periodIndex:0n});
 const free=music.createSecondsEvent({id:'scale-note',start:0,duration:1,amplitude:.2,pitchCurve:[{offsetSeconds:0,pitch:m.hzToPitch(330)}]});
 const project=music.createPitchContourProject({context:c,events:[music.bindPitchContour(free,c,identity)]});
 const proposal=R.planRail(c,{...base,period:'3/1',tuning,scale});
 assert.ok(proposal.options.retainReferenceIds.includes('scale'));
 const affected=affectedDependencies(project,proposal);
 assert.equal(affected.length,1);assert.equal(affected[0].canRetain,true);
 const removed=R.planRail(c,{...base,tuning,scale:{kind:'custom',indices:[0,2,4]}});
 assert.equal(affectedDependencies(project,removed)[0].canRetain,false);
});

test('CR-008 negative-only generator survives persistence and subsequent root and period edits',()=>{
 const tuning={family:'temperament',generator:'3/2',count:4,down:3};
 let c=roundtrip(plan(null,{tuning}));
 let t=R.readRail(c).tuning;
 assert.equal(t.generator,'3/2');assert.equal(t.down,3);assert.equal(t.count,4);
 c=roundtrip(plan(c,{rootHz:330,tuning:t}));
 assert.equal(R.readRail(c).tuning.generator,'3/2');
 c=roundtrip(plan(c,{rootHz:330,period:'3/1',tuning:R.readRail(c).tuning}));
 assert.equal(R.readRail(c).tuning.generator,'3/2');
 const legacy={...R.readRail(c).tuningRef,members:R.readRail(c).tuningRef.members.map(x=>({...x,label:undefined}))};
 assert.equal(R.describeTuning(legacy).generator,'3/2');
});

test('CR-008 exact period-displaced and degenerate generators never fall back to a preset',()=>{
 for(const tuning of [{family:'temperament',generator:'3/1',count:4,down:3},{family:'temperament',generator:'7/4',count:1,down:0}]){
  const c=roundtrip(plan(null,{tuning})),r=R.readRail(c);
  assert.equal(r.tuning.generator,tuning.generator);assert.equal(r.tuning.count,tuning.count);assert.equal(r.tuning.down,tuning.down);
 }
 const c=plan(null,{tuning:{family:'temperament',generator:'7/4',count:1,down:0}});
 const ref=R.readRail(c).tuningRef;
 assert.equal(R.describeTuning({...ref,members:ref.members.map(x=>({...x,label:undefined}))}).generator,null);
});

test('generator description is cached by immutable reference identity for repeated guide rendering',()=>{
 const tuning={family:'temperament',generator:'3/2',count:100,down:99};
 const c=plan(null,{tuning}),ref=R.readRail(c).tuningRef;
 const description=R.describeTuning(ref);
 assert.equal(description.generator,'3/2');
 for(const member of ref.members){
  assert.strictEqual(R.describeTuning(ref),description);
  assert.ok(R.guideLabelFor(c,{referenceId:'tuning',memberId:member.id}));
 }
 const replaced=plan(c,{rootHz:330,tuning});
 const ref2=R.readRail(replaced).tuningRef;
 assert.notStrictEqual(ref2,ref);
 assert.notStrictEqual(R.describeTuning(ref2),description);
 assert.equal(R.describeTuning(ref2).generator,'3/2');
});

test('guide labels name equal steps as i\\N and just members by ratio, for extra tunings too',()=>{
 const c=plan(null,{tuning:{family:'just',ratios:'1/1 9/8 5/4 3/2'}});
 assert.equal(R.guideLabelFor(c,{referenceId:'tuning',memberId:c.collection.references.find(r=>r.id==='tuning').members[2].id}).text,'5/4');
 const x=R.planExtraTuning(c,{family:'equal',value:'22',period:'2/1'});
 assert.equal(R.guideLabelFor(x.context,{referenceId:x.referenceId,memberId:'step-4'}).text,'4\\22');
 const t=R.planExtraTuning(c,{family:'equal',value:'13',period:'3/1'});
 assert.equal(R.guideLabelFor(t.context,{referenceId:t.referenceId,memberId:'step-1'}).text,'1\\13<3/1>');
});
