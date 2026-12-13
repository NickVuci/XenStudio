// B.07.7 rhythm lanes model. Oracles are literal exact values, not re-derived
// through the model under test.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as music from '../../../packages/xen-music/index.mjs';
import * as r from '../../../packages/xen-rhythm/index.mjs';
import {createPitchDocument,encodePitchDocument,decodePitchDocument} from '../pitch-document.mjs';
import {createPitchWorkstationSession} from '../pitch-workstation-session.mjs';
import {METRES,SUBDIVISIONS,presetGrid} from '../rhythm-rail-model.mjs';
import * as L from '../rhythm-lanes-model.mjs';

const secondsEvent=music.createSecondsEvent({id:'s',start:.5,duration:1,amplitude:.1,pitchCurve:[{offsetSeconds:0,pitch:6000}]});
const beatEvent=music.createBeatEvent({anchor:'beats',id:'b',startBeat:'1/3',durationBeats:'2',amplitude:.1,pitchCurve:[{offsetBeats:'0',pitch:6000},{offsetBeats:'2',pitch:6200}]});
const doc=(grids,{guides=null,tempo=true}={})=>createPitchDocument({project:music.createPitchContourProject({tempoMap:tempo?r.createConstantTempoMap(120):null,events:tempo?[secondsEvent,beatEvent]:[secondsEvent]}),rhythm:grids?r.createReferenceCollection(grids):null,guides});
const main=(m='4/4',s='2')=>({id:'main',grid:presetGrid(m,s)});
function commit(d,plan){const h=createPitchWorkstationSession(d);assert.equal(h.commit(h.prepare(plan.command),plan.label),true);return h.snapshot().value;}
const steps=(d,id,level)=>d.rhythm.grids.find(e=>e.id===id).grid.levels.find(l=>l.id===level)?.steps;

test('every quick preset reads as a lane and rebuilds byte-identically',()=>{
 for(const m of METRES)if(m.id!=='free')for(const s of SUBDIVISIONS){
  const g=presetGrid(m.id,s.id),lane=L.readLane(g);
  assert.ok(lane,m.id+' '+s.id);
  assert.equal(r.serializeReferenceGrid(L.laneGrid(lane)),r.serializeReferenceGrid(g),m.id+' '+s.id);
 }
 assert.equal(L.signatureLabel(L.readLane(presetGrid('7/8','none'))),'7/8');
 assert.equal(L.subLabel(L.readLane(presetGrid('4/4','swing')).sub),'Swing 2:1');
 assert.deepEqual({...L.readLane(presetGrid('6/8','3'))},{mode:'signature',top:6,bottom:8,groups:[3,3],sub:{count:3},origin:'0/1'});
});

test('signatures: any top and bottom, ♩ stays the beat, default and typed groupings',()=>{
 const g98=L.laneGrid({mode:'signature',top:9,bottom:8,groups:L.defaultGroups(9,8),sub:null,origin:0});
 assert.equal(g98.period,'9/2');assert.deepEqual(g98.levels.find(l=>l.id==='group').steps,['3/2','3/2','3/2']);
 const g32=L.laneGrid({mode:'signature',top:3,bottom:2,groups:null,sub:null,origin:0});
 assert.equal(g32.period,'6/1');assert.deepEqual(g32.levels[0].steps,['2/1','2/1','2/1']);
 const g516=L.laneGrid({mode:'signature',top:5,bottom:16,groups:[2,3],sub:null,origin:'1/4'});
 assert.equal(g516.period,'5/4');assert.equal(g516.origin,'1/4');assert.deepEqual(g516.levels.find(l=>l.id==='group').steps,['1/2','3/4']);
 assert.deepEqual([5,6,7,8,9,10,11,12].map(t=>L.defaultGroups(t,8)?.join('+')),['3+2','3+3','2+2+3','3+3+2','3+3+3','3+3+2+2','3+3+3+2','3+3+3+3']);
 assert.equal(L.defaultGroups(4,4),null);assert.equal(L.defaultGroups(6,4),null);assert.deepEqual(L.defaultGroups(5,4),[3,2]);
 assert.deepEqual(L.groupingChoices(7).map(g=>g.join('+')),['2+2+3','2+3+2','3+2+2']);
 assert.deepEqual(L.parseGroups('3 + 3 + 2',8),[3,3,2]);assert.equal(L.parseGroups('none',8),null);assert.equal(L.parseGroups('8',8),null);
 assert.throws(()=>L.parseGroups('3+3',8),/add up to 8/);assert.throws(()=>L.parseGroups('3+x',8),/whole numbers/);
 assert.throws(()=>L.laneGrid({mode:'signature',top:4,bottom:3,groups:null,sub:null,origin:0}),/bottom number/);
 assert.throws(()=>L.laneGrid({mode:'signature',top:33,bottom:4,groups:null,sub:null,origin:0}),/top number/);
 // Labels name a grouping only when it differs from the default.
 assert.equal(L.signatureLabel({mode:'signature',top:7,bottom:8,groups:[3,2,2]}),'7/8 3+2+2');
 assert.equal(L.signatureLabel({mode:'signature',top:7,bottom:8,groups:[2,2,3]}),'7/8');
});

test('pulses over a span read as "N in S" and round-trip; custom grids read as null',()=>{
 const poly=r.createPulseReferenceCollection({period:4,streams:[{id:'p',count:3}]}).grids[0].grid;
 const lane=L.readLane(poly);assert.equal(L.signatureLabel(lane),'3 in 4');
 assert.equal(r.serializeReferenceGrid(L.laneGrid(lane)),r.serializeReferenceGrid(poly));
 const custom=r.createReferenceGrid({period:3,levels:[{id:'pulse',role:'pulse',parentId:'cycle',steps:['2','1']}]});
 assert.equal(L.readLane(custom),null);assert.equal(L.signatureLabel(null),'Custom');
 const weighted=r.appendReferenceSubdivision(presetGrid('3/4','none'),'pulse',{id:'subdivision',weights:['3','2']});
 assert.deepEqual(L.readLane(weighted).sub,{weights:['3','2']});assert.equal(L.subLabel(L.readLane(weighted).sub),'3:2');
});

test('lane edits: signature, grouping, subdivision and offset on any lane, never moving notes',()=>{
 const d0=doc([main(),{id:'other',grid:presetGrid('3/4','none')}]);
 const p1=L.planLane(d0,'other',{top:7,bottom:8});
 const d1=commit(d0,p1);
 assert.equal(d1.rhythm.grids[1].grid.period,'7/2');assert.deepEqual(steps(d1,'other','group'),['1/1','1/1','3/2'],'default 2+2+3');
 assert.equal(JSON.stringify(d1.rhythm.grids[0]),JSON.stringify(d0.rhythm.grids[0]),'other lanes byte-identical');
 assert.equal(d1.project,d0.project,'notes untouched');
 const d2=commit(d1,L.planLane(d1,'other',{groups:[3,2,2]}));assert.deepEqual(steps(d2,'other','group'),['3/2','1/1','1/1']);
 const d3=commit(d2,L.planLane(d2,'other',{sub:{weights:['2','1']}}));assert.deepEqual(steps(d3,'other','subdivision').slice(0,2),['1/3','1/6']);
 const d4=commit(d3,L.planOffset(d3,'other','-1/3'));assert.equal(d4.rhythm.grids[1].grid.origin,'-1/3');
 assert.equal(L.planOffset(d4,'other','-1/3'),null,'no-op offset');assert.equal(L.planLane(d4,'other',{groups:[3,2,2]}),null,'no-op grouping');
 const d5=commit(d4,L.planNudge(d4,'other',L.dragStep(d4.rhythm.grids[1].grid),2));
 assert.equal(L.dragStep(d4.rhythm.grids[1].grid),'1/2','swing is unequal, so the drag steps by the ♪ pulse');
 assert.equal(d5.rhythm.grids[1].grid.origin,'2/3');
 // Span mode and back.
 const d6=commit(d5,L.planLane(d5,'other',{mode:'span'}));assert.equal(L.readLane(d6.rhythm.grids[1].grid).mode,'span');
 assert.throws(()=>L.planLane(doc([{id:'c',grid:r.createReferenceGrid({period:3,levels:[{id:'pulse',role:'pulse',parentId:'cycle',steps:['2','1']}]})}]),'c',{top:3}),/custom grid/);
});

test('strip accents cycle normal → accented → silent → normal on the pulse',()=>{
 const d0=doc([main('4/4','2')]);
 const p1=L.planAccentCycle(d0,'main','pulse',1);assert.equal(p1.label,'Accent beat 2 of main');
 const d1=commit(d0,p1);assert.deepEqual(steps(d1,'main','pulse').length,4);
 assert.deepEqual(d1.rhythm.grids[0].grid.levels.find(l=>l.id==='pulse').accents,['1/1','2/1','1/1','1/1']);
 assert.equal(L.signatureLabel(L.readLane(d1.rhythm.grids[0].grid)),'4/4','accents keep the lane readable');
 const d2=commit(d1,L.planAccentCycle(d1,'main','pulse',1));assert.deepEqual(d2.rhythm.grids[0].grid.levels.find(l=>l.id==='pulse').accents,['1/1','0/1','1/1','1/1']);
 const d3=commit(d2,L.planAccentCycle(d2,'main','pulse',1));assert.equal(d3.rhythm.grids[0].grid.levels.find(l=>l.id==='pulse').accents,null);
 // A signature change that keeps the step count keeps accents.
 const d4=commit(d1,L.planLane(d1,'main',{sub:{count:3}}));assert.deepEqual(d4.rhythm.grids[0].grid.levels.find(l=>l.id==='pulse').accents,['1/1','2/1','1/1','1/1']);
 assert.equal(L.accentLevel(presetGrid('7/8','none')).id,'pulse');
});

test('adding lanes: signature copy, pulses against a lane, duplicate, first lane sets ♩ = 120',()=>{
 const d0=doc([main('7/8','none')]);
 const a=L.planAddLane(d0,{kind:'signature',fromId:'main'});assert.equal(a.gridId,'lane-2');assert.equal(a.label,'Add lane 7/8');
 const pulses=L.planAddLane(d0,{kind:'pulses',fromId:'main',count:3});
 const d1=commit(d0,pulses);assert.deepEqual(d1.rhythm.grids.map(e=>e.id),['main','poly3']);assert.deepEqual(steps(d1,'poly3','pulse'),['7/6','7/6','7/6']);
 const dup=commit(d1,L.planAddLane(d1,{kind:'duplicate',fromId:'main'}));assert.deepEqual(dup.rhythm.grids.map(e=>e.id),['main','main-2','poly3']);
 const empty=doc(null,{tempo:false}),first=L.planAddLane(empty,{kind:'signature'});
 assert.equal(first.gridId,'main');assert.deepEqual(first.command.tempoMap.points.map(p=>p.bpm),['120/1']);
 const e1=commit(empty,first);assert.equal(e1.project.tempoMap.points[0].bpm,'120/1');assert.equal(L.signatureLabel(L.readLane(e1.rhythm.grids[0].grid)),'4/4');
 const over=commit(empty,L.planAddPulses(empty,5,'3'));assert.deepEqual(steps(over,'poly5','pulse'),['3/5','3/5','3/5','3/5','3/5']);
});

test('lane choices: defaults derived, saved only when different, one undoable edit, rename and remove carry them',()=>{
 const d0=doc([main('4/4','2'),{id:'other',grid:presetGrid('3/4','none')}]);
 const sel=L.laneSelections(d0);
 assert.equal(sel.rhythmVisible.length,5);assert.equal(sel.rhythmTargets.length,5);
 assert.deepEqual(sel.rhythmClick.map(p=>p.gridId+':'+p.levelId),['main:cycle','main:pulse','other:cycle','other:pulse']);
 assert.equal(L.laneState(d0,'main','click'),'mixed');assert.equal(L.laneState(d0,'other','click'),'on');
 const h=createPitchWorkstationSession(d0),change=L.choiceChange(d0,'main','click',true);
 assert.equal(h.editGuides(g=>L.applyChoice(g,change,d0),L.choiceLabel('main','click',true)),true);
 const d1=h.snapshot().value;assert.equal(h.snapshot().undoLabel,'Click lane main');
 assert.deepEqual(JSON.parse(JSON.stringify(d1.guides)),{rhythm:{main:{levels:{subdivision:{click:true}}}}});
 assert.equal(L.laneState(d1,'main','click'),'on');assert.equal(L.laneSelections(d1).rhythmClick.length,5);
 // Back to the default writes nothing.
 assert.equal(h.editGuides(g=>L.applyChoice(g,L.choiceChange(d1,'main','click',false,['subdivision']),d1),'Mute'),true);
 assert.equal(h.snapshot().value.guides,null,'defaults write no guides key');
 h.undo();assert.deepEqual(L.laneSelections(h.snapshot().value).rhythmClick.length,5);
 // Off for a whole lane; the file round-trips it.
 const d2=h.snapshot().value,off=L.choiceChange(d2,'other','snap',false);
 h.editGuides(g=>L.applyChoice(g,off,d2),'No snap');const d3=h.snapshot().value;
 assert.deepEqual(L.laneSelections(d3).rhythmTargets.map(p=>p.gridId+':'+p.levelId),['main:cycle','main:pulse','main:subdivision']);
 assert.deepEqual(L.laneSelections(decodePitchDocument(encodePitchDocument(d3))),L.laneSelections(d3));
 // Rename moves style and choices, keeps the lane's place; one edit.
 const styled=createPitchDocument({...d3,guides:{...d3.guides,rhythm:{...d3.guides.rhythm,other:{...d3.guides.rhythm.other,color:'#112233'}}}});
 const rn=L.planRename(styled,'other','threes');assert.equal(rn.label,'Rename lane other to threes');
 const d4=commit(styled,rn);assert.deepEqual(d4.rhythm.grids.map(e=>e.id),['main','threes']);
 assert.deepEqual(JSON.parse(JSON.stringify(d4.guides.rhythm)),{main:{levels:{subdivision:{click:true}}},threes:{color:'#112233',levels:{cycle:{snap:false},pulse:{snap:false}}}});
 assert.equal(L.laneState(d4,'threes','snap'),'off');
 assert.throws(()=>L.planRename(d4,'threes','main'),/already called main/);assert.throws(()=>L.planRename(d4,'threes','2x'),/starts with a letter/);
 assert.equal(L.planRename(d4,'threes','threes'),null);
 const rm=L.planRemoveLane(d4,'threes');assert.match(rm.confirm,/^Remove lane threes \(levels cycle, pulse\)/);
 const d5=commit(d4,rm);assert.deepEqual(JSON.parse(JSON.stringify(d5.guides.rhythm)),{main:{levels:{subdivision:{click:true}}}});
 // A legacy whole-grid hide is off at every level; enabling one level keeps the others hidden.
 const hidden=createPitchDocument({...d0,guides:{rhythm:{main:{hidden:true}}}});
 assert.equal(L.laneState(hidden,'main','show'),'off');
 assert.equal(L.laneSelections(hidden).rhythmVisible.some(p=>p.gridId==='main'),false);
 const one=L.choiceChange(hidden,'main','show',true,['pulse']);
 assert.deepEqual({...one.style},{levels:{cycle:{show:false},subdivision:{show:false}},hidden:null});
 const shown=createPitchDocument({...hidden,guides:L.applyChoice(hidden.guides,one,hidden)});
 assert.deepEqual(L.laneSelections(shown).rhythmVisible,[{gridId:'main',levelId:'pulse'},...L.laneSelections(shown).rhythmVisible.filter(p=>p.gridId!=='main')]);
 assert.deepEqual({...L.choiceChange(hidden,'main','show',true).style},{levels:null,hidden:null});
});

test('guides levels schema: strict, canonical, older files unaffected',()=>{
 const d=doc([main()],{guides:{rhythm:{main:{levels:{pulse:{click:false,snap:true}}}}}});
 const wire=JSON.parse(encodePitchDocument(d));assert.deepEqual(wire.guides,{rhythm:{main:{levels:{pulse:{snap:true,click:false}}}}});
 for(const bad of [{rhythm:{main:{levels:{pulse:{click:'no'}}}}},{rhythm:{main:{levels:{pulse:{mute:true}}}}},{rhythm:{main:{levels:[]}}},{tonal:{t:{levels:{}}}}])
  assert.throws(()=>doc([main()],{guides:bad}),undefined,JSON.stringify(bad));
 assert.equal(doc([main()],{guides:{rhythm:{main:{levels:{pulse:{}}}}}}).guides,null,'empty choices canonicalise away');
});
