// B.07.2 rhythm rail model and the atomic first-metre command (B07-D13).
// Oracles are literal exact values, not re-derived through the model.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as music from '../../../packages/xen-music/index.mjs';
import * as r from '../../../packages/xen-rhythm/index.mjs';
import {createPitchDocument,encodePitchDocument} from '../pitch-document.mjs';
import {createPitchWorkstationSession} from '../pitch-workstation-session.mjs';
import * as R from '../rhythm-rail-model.mjs';

const event=music.createSecondsEvent({id:'e',start:.5,duration:1,amplitude:.1,pitchCurve:[{offsetSeconds:0,pitch:6000},{offsetSeconds:1,pitch:6100}]});
const beatEvent=music.createBeatEvent({anchor:'beats',id:'b',startBeat:'1',durationBeats:'2',amplitude:.1,pitchCurve:[{offsetBeats:'0',pitch:6000},{offsetBeats:'2',pitch:6200}]});
const empty=()=>createPitchDocument({project:music.createPitchContourProject({events:[event]})});
const mapped=(map=r.createConstantTempoMap(120),rhythm=null,events=[event,beatEvent])=>createPitchDocument({project:music.createPitchContourProject({tempoMap:map,events}),rhythm});
const onsets=(g,level)=>{const steps=g.levels.find(l=>l.id===level).steps;let t=r.canonicalBeat(0);return steps.map(s=>{const o=t;t=r.addBeats(t,s);return o;});};

test('metre presets resolve to the approved exact grids (B07-D19)',()=>{
 const four=R.presetGrid('4/4');assert.equal(four.period,'4/1');assert.deepEqual(onsets(four,'pulse'),['0/1','1/1','2/1','3/1']);
 const six=R.presetGrid('6/8');assert.equal(six.period,'3/1');assert.deepEqual(onsets(six,'group'),['0/1','3/2']);assert.equal(six.levels.find(l=>l.id==='pulse').steps.length,6);
 const seven=R.presetGrid('7/8');assert.equal(seven.period,'7/2');assert.deepEqual(onsets(seven,'group'),['0/1','1/1','2/1']);assert.deepEqual(onsets(seven,'pulse'),['0/1','1/2','1/1','3/2','2/1','5/2','3/1']);
 const five=R.presetGrid('5/4');assert.deepEqual(onsets(five,'group'),['0/1','3/1']);
 assert.deepEqual(onsets(R.presetGrid('3/4','3'),'subdivision').slice(0,4),['0/1','1/3','2/3','1/1']);
 assert.deepEqual(R.presetGrid('4/4','swing').levels.find(l=>l.id==='subdivision').steps.slice(0,2),['2/3','1/3']);
 for(const g of [four,six,seven])assert.equal(g.origin,'0/1');
 assert.throws(()=>R.presetGrid('free'),/Free time/);assert.throws(()=>R.presetGrid('9/8'),/Unknown metre/);
});

test('grid main from the established Set grid construction is recognised; anything else is Custom',()=>{
 const pulse=r.equalReferenceLevel(4,4,{id:'pulse',parentId:'cycle'}),g=r.createReferenceGrid({period:4,levels:[pulse]});
 const legacy=r.createReferenceGrid({period:4,levels:[pulse,r.subdivideReferenceLevel(g,'pulse',{id:'subdivision',weights:[1,1]})]});
 assert.deepEqual(R.readMain(r.createReferenceCollection([{id:'main',grid:legacy}])),{metre:'4/4',subdivision:'2'});
 const shifted=r.createReferenceGrid({period:4,origin:'1/2',levels:[pulse]});
 assert.deepEqual(R.readMain(r.createReferenceCollection([{id:'main',grid:shifted}])),{custom:true});
 assert.equal(R.readMain(r.createReferenceCollection([{id:'other',grid:legacy}])),null);assert.equal(R.readMain(null),null);
});

test('exact number input and compact display never round stored values',()=>{
 assert.deepEqual(['120','120.5','241/2','0.125','007'].map(R.exactNumberText),['120','241/2','241/2','1/8','007']);
 for(const bad of ['','abc','-3','1e2','12o','1/2/3'])assert.throws(()=>R.exactNumberText(bad),/positive number/);
 assert.deepEqual(['120/1','241/2','1/3','-7/4','1/8','1/1024'].map(R.formatExact),['120','120.5','1/3','-1.75','0.125','1/1024']);
 assert.equal(r.createConstantTempoMap(R.exactNumberText('120.5')).points[0].bpm,'241/2');
});

test('quick tempo: exact command, no-op for identical map, confirmation for a variable map (B07-D21)',()=>{
 const plan=R.planTempo(empty(),' 241/2 ');assert.equal(plan.command.kind,'tempo');assert.equal(plan.command.tempoMap.points[0].bpm,'241/2');assert.equal(plan.confirm,null);
 assert.equal(R.planTempo(mapped(),'120'),null);
 const variable=r.createTempoMap({points:[{beat:0,bpm:60,interpolation:'linear-bpm'},{beat:4,bpm:120,interpolation:'step'}]});
 assert.match(R.planTempo(mapped(variable),'100').confirm,/Replace the 2-point tempo map with ♩ = 100\?/);
 assert.throws(()=>R.planTempo(empty(),'0'),/positive/);
});

test('first metre without a tempo map is ONE edit setting tempo and grid main (B07-D13)',()=>{
 const doc=empty(),h=createPitchWorkstationSession(doc),plan=R.planMetre(doc,'4/4','2','90');
 assert.equal(plan.command.kind,'rhythm');assert.equal(plan.command.tempoMap.points[0].bpm,'90/1');
 assert.equal(h.commit(h.prepare(plan.command),plan.label),true);
 const after=h.snapshot();assert.equal(after.value.project.tempoMap.points[0].bpm,'90/1');assert.deepEqual(after.value.rhythm.grids.map(e=>e.id),['main']);
 assert.deepEqual(after.value.project.events,doc.project.events,'events untouched');assert.equal(after.undoLabel,'Set main grid');
 assert.equal(h.undo(),true);const back=h.snapshot();assert.equal(back.value.project.tempoMap,null);assert.equal(back.value.rhythm,null);assert.equal(back.canUndo,false);
});

test('metre changes write only main, keep other grids byte-identical and never move events',()=>{
 const other=r.createGroupedReferenceGrid({pulses:['1','1','1','1','1','1','1'],groups:[2,2,3],origin:'-1/3'});
 const doc=mapped(r.createConstantTempoMap(120),r.createReferenceCollection([{id:'additive',grid:other},{id:'main',grid:R.presetGrid('4/4','2')}]));
 assert.equal(R.planMetre(doc,'4/4','2','120'),null,'same preset is a no-op');
 const plan=R.planMetre(doc,'7/8','none','120');assert.equal(plan.confirm,null);assert.equal(Object.hasOwn(plan.command,'tempoMap'),false,'existing tempo map kept');
 const h=createPitchWorkstationSession(doc);h.commit(h.prepare(plan.command),plan.label);
 const next=h.snapshot().value;
 assert.equal(JSON.stringify(next.rhythm.grids.find(e=>e.id==='additive').grid),JSON.stringify(other));
 assert.deepEqual(next.rhythm.grids.map(e=>e.id),['additive','main']);
 assert.equal(JSON.stringify(next.project.events),JSON.stringify(doc.project.events));assert.equal(next.project.tempoMap,doc.project.tempoMap);
 assert.deepEqual(R.readMain(next.rhythm),{metre:'7/8',subdivision:'none'});
});

test('a custom main grid is only replaced after confirmation naming its levels',()=>{
 const custom=r.createReferenceGrid({period:3,levels:[{id:'pulse',role:'pulse',parentId:'cycle',steps:['2','1'],accents:null}]});
 const doc=mapped(r.createConstantTempoMap(120),r.createReferenceCollection([{id:'main',grid:custom}]));
 assert.match(R.planMetre(doc,'3/4','none','120').confirm,/Replace the custom main grid \(levels cycle, pulse\) with 3\/4\? Other grids are kept\./);
 assert.equal(R.planMetre(doc,'free','none','120'),null,'Free is view-only');
});

test('rhythm command tempoMap option: no-op when identical, rejected when inconsistent',()=>{
 const doc=mapped(r.createConstantTempoMap(120),r.createReferenceCollection([{id:'main',grid:R.presetGrid('4/4')}])),h=createPitchWorkstationSession(doc);
 const same=h.prepare({kind:'rhythm',rhythm:doc.rhythm,tempoMap:r.createConstantTempoMap(120)});assert.equal(same.document,doc);assert.equal(h.commit(same),false);
 assert.throws(()=>h.prepare({kind:'rhythm',rhythm:doc.rhythm,tempoMap:null}),/tempo/);
 assert.throws(()=>h.prepare({kind:'rhythm',rhythm:doc.rhythm,tempoMap:{format:'x'}}));
 assert.equal(h.snapshot().canUndo,false);
});

test('summary and state text; compound felt pulse',()=>{
 const off=R.DEFAULT_VIEW,on={...R.DEFAULT_VIEW,guides:true};
 assert.equal(R.summaryText(empty(),off),'Free time');
 const main=mapped(r.createConstantTempoMap('241/2'),r.createReferenceCollection([{id:'main',grid:R.presetGrid('6/8','3')},{id:'x',grid:R.presetGrid('3/4')}]));
 assert.equal(R.summaryText(main,on),'6/8 ÷3 + 1 grid · ♩ = 120.5');assert.equal(R.summaryText(main,off),'6/8 ÷3 + 1 grid (off) · ♩ = 120.5');
 assert.equal(R.stateText(main),'Tempo: 120.5 BPM · 2 independent grids');assert.equal(R.stateText(empty()),'Free time · no tempo map');
 const variable=mapped(r.createTempoMap({points:[{beat:0,bpm:60,interpolation:'linear-bpm'},{beat:4,bpm:120,interpolation:'step'}]}));
 assert.equal(R.summaryText(variable,on),'Free time · Variable tempo');assert.equal(R.stateText(variable),'Variable tempo map · 2 points · no guide grid');
 assert.equal(R.feltPulse('6/8',r.createConstantTempoMap(120)),'♩. = 80');assert.equal(R.feltPulse('4/4',r.createConstantTempoMap(120)),'');
});

test('session view state is reconciled, never persisted, and the rail height is bounded',()=>{
 const view={...R.DEFAULT_VIEW,guides:true,snap:true,click:true,clickOnly:true,newAnchor:'beats'};
 assert.deepEqual(R.reconcileView(view,empty()),{...view,guides:false,snap:false,click:false,clickOnly:false,newAnchor:'seconds'});
 const withGrid=mapped(r.createConstantTempoMap(120),r.createReferenceCollection([{id:'main',grid:R.presetGrid('4/4')}]));
 assert.deepEqual(R.reconcileView(view,withGrid),view);
 // The file depends only on the document: no rail or view keys can appear.
 const text=encodePitchDocument(withGrid);assert.deepEqual(Object.keys(JSON.parse(text)),['format','pitchContext','music','rhythm']);
 for(const key of ['guides','snap','clickOnly','newAnchor','railHeight'])assert.equal(text.includes('"'+key+'"'),false);
 assert.equal(R.clampRailHeight(10,900),140);assert.equal(R.clampRailHeight(10000,900),420);assert.equal(R.clampRailHeight(Infinity,900),420);assert.equal(R.clampRailHeight(Infinity,500),250);assert.equal(R.clampRailHeight(10000,500),250);assert.equal(R.clampRailHeight(NaN,900),220);
});

test('PR #23 review: End (Infinity) resizes to the maximum; NaN falls back to the default',()=>{
 assert.equal(R.clampRailHeight(Infinity,900),420);assert.equal(R.clampRailHeight(Infinity,600),300);
 assert.equal(R.clampRailHeight(NaN,900),220)
});
