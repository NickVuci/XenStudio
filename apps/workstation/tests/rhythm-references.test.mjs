// B.07.3 References model. Oracles are literal exact values (spec §8.2,
// R-021 to R-024), not re-derived through the model under test.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as music from '../../../packages/xen-music/index.mjs';
import * as r from '../../../packages/xen-rhythm/index.mjs';
import {createPitchDocument} from '../pitch-document.mjs';
import {createPitchWorkstationSession} from '../pitch-workstation-session.mjs';
import {presetGrid} from '../rhythm-rail-model.mjs';
import * as M from '../rhythm-references-model.mjs';

const beatEvent=music.createBeatEvent({anchor:'beats',id:'b',startBeat:'1/3',durationBeats:'2',amplitude:.1,pitchCurve:[{offsetBeats:'0',pitch:6000},{offsetBeats:'2',pitch:6200}]});
const secondsEvent=music.createSecondsEvent({id:'s',start:.5,duration:1,amplitude:.1,pitchCurve:[{offsetSeconds:0,pitch:6000},{offsetSeconds:1,pitch:6100}]});
const doc=grids=>createPitchDocument({project:music.createPitchContourProject({tempoMap:r.createConstantTempoMap(120),events:[secondsEvent,beatEvent]}),rhythm:r.createReferenceCollection(grids)});
const onsets=steps=>{let t='0/1';return steps.map(s=>{const o=t;t=r.addBeats(t,s);return o;});};
const equal=(p,o=0)=>r.createReferenceGrid({period:p,origin:o,levels:[r.equalReferenceLevel(p,1)]});
const main=()=>({id:'main',grid:presetGrid('4/4','2')});
function commit(d,plan){const h=createPitchWorkstationSession(d);assert.equal(h.commit(h.prepare(plan.command),plan.label),true);return h;}

test('R-024 alignment read-out equals the exact common repetition and cycle-start coincidence',()=>{
 const two=M.alignment(r.createReferenceCollection([{id:'a',grid:equal(2)},{id:'b',grid:equal(3)}]));
 assert.equal(two.common,'6/1');assert.deepEqual({...two.starts},{phase:'0/1',period:'6/1'});
 assert.equal(two.text,'Alignment: all 2 grids repeat together every 6 beats; their cycle starts coincide every 6 beats, first at beat 0.');
 assert.equal(M.alignment(r.createReferenceCollection([{id:'a',grid:equal('7/2')},{id:'b',grid:equal(4)}])).common,'28/1');
 const shifted=M.alignment(r.createReferenceCollection([{id:'a',grid:equal(2)},{id:'b',grid:equal(3,1)}]));
 assert.deepEqual({...shifted.starts},{phase:'4/1',period:'6/1'});assert.equal(M.alignment(r.createReferenceCollection([{id:'a',grid:equal(2)},{id:'b',grid:equal(3,'1/2')}])).starts,null);
 assert.match(M.alignment(r.createReferenceCollection([{id:'a',grid:equal(2)},{id:'b',grid:equal(2,1)}])).text,/never coincide/);
 assert.equal(M.alignment(null).text,'');assert.equal(M.alignment(r.createReferenceCollection([main()])).text,'Alignment: main repeats every 4 beats.');
});

test('R-021 the grid list describes every grid and level, with depth and accents',()=>{
 const g=presetGrid('7/8','3'),levels=M.gridLevels(g);
 assert.deepEqual(levels.map(l=>[l.id,l.role,l.count,l.depth]),[['cycle','cycle',1,0],['group','group',3,1],['pulse','pulse',7,2],['subdivision','subdivision',21,3]]);
 assert.equal(M.levelChain(g),'group 3 › pulse 7 › subdivision 21');
 assert.equal(M.gridSummary({id:'main',grid:g}),'main · 3.5 beats · origin 0');
});

test('R-022 polyrhythm 3:4 over 4 beats adds two equal-span grids with the literal onsets',()=>{
 const d=doc([main()]),plan=M.planPolyrhythm(d,'3:4','4');
 assert.deepEqual(plan.gridIds,['poly3','poly4']);assert.equal(plan.label,'Add polyrhythm 3:4');
 const grids=Object.fromEntries(plan.command.rhythm.grids.map(e=>[e.id,e.grid]));
 assert.deepEqual(onsets(grids.poly3.levels[0].steps),['0/1','4/3','8/3']);
 assert.deepEqual(onsets(grids.poly4.levels[0].steps),['0/1','1/1','2/1','3/1']);
 assert.equal(JSON.stringify(grids.main),JSON.stringify(d.rhythm.grids[0].grid),'existing grids byte-identical');
 // A second 3:4 never overwrites: new unique IDs.
 const again=M.planPolyrhythm({...d,rhythm:plan.command.rhythm},'3:4','4');
 assert.deepEqual(again.gridIds,['poly3-2','poly4-2']);
 for(const bad of ['3','3:3','0:2','a:b','1:2:3:4:5:6:7:8:9'])assert.throws(()=>M.planPolyrhythm(d,bad,'4'),RangeError,bad);
 assert.throws(()=>M.planPolyrhythm(d,'3:2','-1'),/positive/);
});

test('R-022 duplicate, remove, accents, refinements, shift and rotate are exact one-step edits that never move events',()=>{
 const d=doc([main(),{id:'triples',grid:equal(2)}]);
 const dup=M.planDuplicate(d,'main');assert.equal(dup.gridId,'main-2');assert.equal(dup.label,'Duplicate grid');
 assert.equal(JSON.stringify(dup.command.rhythm.grids.find(e=>e.id==='main-2').grid),JSON.stringify(d.rhythm.grids[0].grid));
 const rm=M.planRemove(d,'triples');assert.equal(rm.confirm,'Remove grid triples (levels cycle, pulse) and its View, Snap and Click choices? Notes never move.');
 assert.deepEqual(rm.command.rhythm.grids.map(e=>e.id),['main']);
 const acc=M.planAccents(d,'main','pulse','2, 1, 0, 1.5');
 assert.deepEqual(acc.command.rhythm.grids[0].grid.levels.find(l=>l.id==='pulse').accents,['2/1','1/1','0/1','3/2']);
 assert.equal(M.planAccents({...d,rhythm:acc.command.rhythm},'main','pulse','').command.rhythm.grids[0].grid.levels.find(l=>l.id==='pulse').accents,null);
 assert.throws(()=>M.planAccents(d,'main','pulse','2,1'),/4 steps/);assert.throws(()=>M.planAccents(d,'main','cycle','1'),/cycle has no accents/);
 const count=M.planAddLevel(d,'main','pulse','tri','count','3').command.rhythm.grids[0].grid.levels.at(-1);
 assert.deepEqual(count.steps.slice(0,3),['1/3','1/3','1/3']);assert.equal(count.parentId,'pulse');
 const perStep=M.planAddLevel(d,'main','pulse','mix','countsByStep','1,2,3,4').command.rhythm.grids[0].grid.levels.at(-1);
 assert.deepEqual(perStep.steps,['1/1','1/2','1/2','1/3','1/3','1/3','1/4','1/4','1/4','1/4']);
 const weighted=M.planAddLevel(d,'main','pulse','sw','weightsByStep','1 | 1,1 | 2,1 | 1').command.rhythm.grids[0].grid.levels.at(-1);
 assert.deepEqual(weighted.steps,['1/1','1/2','1/2','2/3','1/3','1/1']);
 assert.throws(()=>M.planAddLevel(d,'main','pulse','x','countsByStep','1,2'),/One count per parent step/);
 const shift=M.planShift(d,'triples','-1/3');assert.equal(shift.command.rhythm.grids[1].grid.origin,'-1/3');assert.deepEqual(shift.command.rhythm.grids[1].grid.levels,d.rhythm.grids[1].grid.levels);
 assert.equal(M.planShift(d,'triples','0'),null);assert.equal(M.planShift(d,'triples','0.0'),null);
 const seven=doc([{id:'main',grid:presetGrid('7/8')}]);
 assert.deepEqual(M.planRotate(seven,'main','2').command.rhythm.grids[0].grid.levels.find(l=>l.id==='group').steps,['3/2','1/1','1/1']);
 assert.throws(()=>M.planRotate(seven,'main','1/2'),/common explicit level boundary/);
 assert.throws(()=>M.planDuplicate(d,'nope'),/Unknown grid/);
 for(const plan of [dup,rm,acc,shift]){
  const h=commit(d,plan),after=h.snapshot().value;
  assert.equal(JSON.stringify(after.project.events),JSON.stringify(d.project.events),plan.label+' keeps events');
  assert.equal(after.project.tempoMap,d.project.tempoMap);assert.equal(h.snapshot().undoLabel,plan.label);
  assert.equal(h.undo(),true);assert.equal(h.snapshot().value.rhythm,d.rhythm);
 }
});

test('the named-grid form reproduces preset and established grids exactly, and names levels it cannot express',()=>{
 // The established Add / replace construction (unchanged since B.02.6).
 const build=f=>{const list=t=>t.split(/[\s,]+/).filter(Boolean),pulses=r.subdivideDuration(f.period,list(f.weights)),groups=list(f.groups);
  let g=groups.length?r.createGroupedReferenceGrid({pulses,groups:groups.map(Number),origin:f.origin}):r.createReferenceGrid({period:f.period,origin:f.origin,levels:[{id:'pulse',role:'pulse',parentId:'cycle',steps:pulses}]});
  const sub=list(f.subweights);if(sub.length)g=r.appendReferenceSubdivision(g,'pulse',{id:'subdivision',weights:sub});return g;};
 for(const [metre,sub] of [['7/8','swing'],['6/8','3'],['5/4','none'],['3/4','2']]){
  const g=presetGrid(metre,sub),{fields,dropped,unsupported}=M.formFromGrid({id:'x',grid:g});
  assert.deepEqual(dropped,[],metre);assert.equal(JSON.stringify(build(fields)),JSON.stringify(g),metre+' '+sub);
  assert.deepEqual(unsupported,[],metre);
 }
 assert.deepEqual(M.formFromGrid({id:'x',grid:presetGrid('7/8','swing')}).fields,{id:'x',period:'7/2',origin:'0',weights:'1/2,1/2,1/2,1/2,1/2,1/2,1/2',groups:'2,2,3',subweights:'2/3,1/3'});
 const nested=r.appendReferenceSubdivision(presetGrid('4/4','2'),'subdivision',{id:'nested',count:3});
 assert.deepEqual(M.formFromGrid({id:'x',grid:nested}).dropped,['nested']);
 // Accents are not form fields: an accented grid is reported as a lossy load (PR #23 review).
 assert.deepEqual(M.formFromGrid({id:'x',grid:presetGrid('4/4')}).unaccented,[]);
 const plainGrid=presetGrid('4/4','2'),accented=r.createReferenceGrid({period:plainGrid.period,origin:plainGrid.origin,levels:plainGrid.levels.map(l=>l.id==='pulse'?{...l,accents:['2','0','1','1']}:l)});
 const loaded=M.formFromGrid({id:'x',grid:accented});assert.deepEqual(loaded.dropped,[]);assert.deepEqual(loaded.unaccented,['pulse']);
 const wrongRole=r.createReferenceGrid({period:4,levels:[{id:'pulse',role:'meter',parentId:'cycle',steps:['1','1','1','1']}]});
 assert.deepEqual(M.formFromGrid({id:'x',grid:wrongRole}).unsupported,['pulse'],'the form rebuilds the role as pulse');
 const wrongParent=r.createReferenceGrid({period:4,levels:[{id:'pulse',role:'pulse',parentId:null,steps:['1','1','1','1']}]});
 assert.deepEqual(M.formFromGrid({id:'x',grid:wrongParent}).unsupported,['pulse'],'the form rebuilds the parent as cycle');
});

test('R-023 dense guides drop the finest selected levels first; style follows role and grid order',()=>{
 const c=r.createReferenceCollection([main(),{id:'poly3',grid:r.createReferenceGrid({period:4,levels:[r.equalReferenceLevel(4,3)]})}]);
 const all=[{gridId:'main',levelId:'cycle'},{gridId:'main',levelId:'pulse'},{gridId:'main',levelId:'subdivision'},{gridId:'poly3',levelId:'pulse'}];
 const tiers=M.densityTiers(c,all);
 assert.deepEqual(tiers.map(t=>t.selection.map(p=>p.gridId+':'+p.levelId)),[
  ['main:cycle','main:pulse','main:subdivision','poly3:pulse'],['main:cycle','main:pulse','poly3:pulse'],['main:cycle','poly3:pulse'],['main:cycle']]);
 assert.deepEqual(tiers[1].hidden,[{gridId:'main',levelId:'subdivision'}]);
 assert.equal(M.hiddenText(tiers[1].hidden),'Finest guides hidden at this zoom (main subdivision). Snap and click targets are unchanged; zoom in to see them.');
 assert.deepEqual(M.guideStyle([{gridId:'poly3',levelId:'pulse',role:'pulse'},{gridId:'main',levelId:'cycle',role:'cycle'}],['main','poly3']),{role:'cycle',gridIndex:0,gridIds:['poly3','main'],label:'poly3 pulse, main cycle'});
 assert.equal(M.guideStyle([{gridId:'poly3',levelId:'pulse',role:'pulse'}],['main','poly3']).gridIndex,1);
 // Lower bound: the densest single level (main subdivision, 8 per 4 beats) over 100 beats.
 assert.equal(M.minimumGuides(c,all,100),200);assert.equal(M.minimumGuides(c,tiers[3].selection,100),25);
 const unequal=r.createReferenceGrid({period:4,levels:[{id:'dense',role:'pulse',parentId:'cycle',steps:[...Array(255).fill('1/1024'),'3841/1024']}]});
 const unequalCollection=r.createReferenceCollection([{id:'unequal',grid:unequal}]),unequalSelection=[{gridId:'unequal',levelId:'dense'}];
 assert.equal(M.minimumGuides(unequalCollection,unequalSelection,8.04),512);
 assert.equal(r.projectCollectionGuides(unequalCollection,r.createConstantTempoMap(60),1,9.04,{selection:unequalSelection,maxGuides:512}).length,512,'a tier exactly at budget is queried and retained');
 // A closed window of k complete periods holds every step boundary at least k times (PR #23 review: this replaces
 // the average-density bound, which overshot for unequal steps): 25 cycles × 8 subdivisions, and 25 cycle starts.
 const map=r.createConstantTempoMap(120);
 for(const t of tiers)if(M.minimumGuides(c,t.selection,100)>64)assert.throws(()=>r.projectCollectionGuides(c,map,0,50,{maxGuides:64,selection:t.selection}),/limit/,'a skipped tier never fits');
 const preview=M.cyclePreview(presetGrid('6/8','2'));assert.equal(preview.simplified,false);
 assert.deepEqual(preview.marks.filter(m=>m.role!=='subdivision').map(m=>m.phase+' '+m.role),['0/1 cycle','1/2 pulse','1/1 pulse','3/2 group','2/1 pulse','5/2 pulse']);
});

test('PR #23 review: exact-load check, unequal-step density bound, rail maximum',()=>{
 // A kept ID with a different role is not an exact round trip.
 const odd=r.createReferenceGrid({period:4,levels:[{id:'pulse',role:'group',parentId:'cycle',steps:['1','1','1','1']}]});
 const f=M.formFromGrid({id:'x',grid:odd});assert.deepEqual(f.dropped,[]);assert.equal(f.exact,false);
 assert.equal(M.formFromGrid({id:'x',grid:presetGrid('7/8','swing')}).exact,true);
 // 255 steps of 1/1024 and one of 3841/1024 over 4 beats: [1, 9.04] holds exactly 512 guides
 // (all 256 boundaries of the cycles starting at 4 and 8; none of the cycle at 0).
 const steps=[...Array(255).fill('1/1024'),'3841/1024'],g=r.createReferenceGrid({period:4,levels:[{id:'pulse',role:'pulse',parentId:'cycle',steps}]});
 const c=r.createReferenceCollection([{id:'u',grid:g}]),sel=[{gridId:'u',levelId:'pulse'}];
 assert.ok(M.minimumGuides(c,sel,8.04)<=512,'a lower bound never exceeds an achievable count');
});
