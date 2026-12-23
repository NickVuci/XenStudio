import {test} from 'node:test';
import assert from 'node:assert/strict';
import {tonnetzDocument} from '../tonnetz.mjs';
import {encodePitchDocument,decodePitchDocument} from '../pitch-document.mjs';
import {trackOf} from '../tracks-document.mjs';
import * as R from '../tuning-rail-model.mjs';
import {realizePitchContourProject} from '../../../packages/xen-music/index.mjs';
import {pitchToHz} from '../../../packages/xen-math/index.mjs';

const link=data=>'#tonnetz='+encodeURIComponent(JSON.stringify(data));
test('22edo degrees, inversion, exact beat lengths and repeated chords survive export',()=>{
 const data=[1,22,256,120,[[21,7,13,1,3],[0,6,13,0,2],[0,6,13,0,2]]];
 const saved=encodePitchDocument(tonnetzDocument(link(data)));
 const doc=decodePitchDocument(saved);
 assert.equal(encodePitchDocument(doc),saved);
 assert.deepEqual(doc.tracks.map(t=>t.name),['Bass','Chords']);
 const {events}=realizePitchContourProject(doc.project);
 assert.equal(events.length,12);
 const bass=events.filter(e=>trackOf(doc.tracks,e.id).name==='Bass');
 assert.deepEqual(bass.map(e=>e.start),[0,.75,1.25]);
 assert.deepEqual(bass.map(e=>e.duration),[.75,.5,.5]);
 const hz=e=>pitchToHz(e.pitchCurve[0].pitch);
 assert.ok(Math.abs(hz(bass[0])-64*2**(6/22))<1e-8);
 const upper=events.filter(e=>!e.start&&trackOf(doc.tracks,e.id).name==='Chords').map(hz).sort((a,b)=>a-b);
 assert.equal(upper.length,3);
 for(const [i,step] of [21,28,34].entries())assert.ok(Math.abs(upper[i]-256*2**(step/22))<1e-8);
 for(const e of events)assert.equal(doc.sound.events[e.id].instrument,trackOf(doc.tracks,e.id).instrument);
 assert.ok(doc.project.events.every(e=>e.anchor==='beats'&&e.pitchAnchor.position.referenceId==='tuning'));
});
test('collapsed axes yield one upper note per distinct pitch and one independent bass',()=>{
 const d=tonnetzDocument(link([1,1,260,90,[[0,0,0,2,1]]]));
 assert.equal(d.project.events.length,2);
 assert.equal(d.tracks[1].events.length,1);
});
test('invalid links reject before import',()=>{
 const row=[0,4,7,0,2];
 for(const hash of ['#tonnetz=%', '#tonnetz=null', '#tonnetz='+'x'.repeat(8200),
  ...[[1,12,256,90,[]],[1,12,256,90,Array(129).fill(row)],[1,73,256,90,[row]],
  [1,12,256,90,[[0,4,12,0,2]]],[1,12,256,90,[[0,4,7,3,2]]],[1,12,256,90,[[0,4,7,0,0]]],
  [1,12,256,0,[row]],[2,12,256,90,[row]]].map(link)])assert.throws(()=>tonnetzDocument(hash),/Invalid Tonnetz/);
});

test('v2 supports exact JI tetrads, non-octave divisions and continuous temperament frequencies',()=>{
 for(const [kind,period,row,expected] of [
  ['ji','2/1',[4,2,'1/1','3/2','5/4','7/4'],[80,256,320,384,448]],
  [13,'3/1',[2,1,12,2],[256*3**(2/13-1),256*3**(12/13),256*3**(15/13)]],
  ['hz','2/1',[3,65.4321,261.7284,333.333,391.2],[65.4321,261.7284,333.333,391.2]]
 ]){
  const source=tonnetzDocument(link([2,kind,period,256,120,[row]]));
  const doc=decodePitchDocument(encodePitchDocument(source));
  const {events}=realizePitchContourProject(doc.project);
  assert.equal(events.length,expected.length);
  assert.equal(doc.tracks[1].events.length,expected.length-1);
  const actual=events.map(e=>pitchToHz(e.pitchCurve[0].pitch)).sort((a,b)=>a-b);
  expected.forEach((hz,i)=>assert.ok(Math.abs(hz-actual[i])<1e-7));
  assert.equal(Boolean(doc.project.context),kind!=='hz');
 }
});
test('v2 rejects out of range events, malformed ratios and oversized chords',()=>{
 for(const [kind,row] of [['ji',[4,0,'0/0']],['ji',[4,0,'3/1']],['hz',[4,0,256]],['hz',[4,64,16001]],
   [12,[4,2,0,5]],[12,[4,0,...Array(17).fill(0)]],[312,[2,0,12]]])
  assert.throws(()=>tonnetzDocument(link([2,kind,'2/1',256,120,[row]])),/Invalid Tonnetz/);
});

const voicesLink=(rest={})=>'#tonnetz='+encodeURIComponent(JSON.stringify(Object.values({version:3,divisions:72,period:'2/1',rootHz:261.6255653,bpm:80,
 targets:[[0,'C'],[7,'D\uE313'],[30,'F'],[42,'G'],[65,'B\uE303']],
 voices:[['Lower',[[0,2,0],[2,4,-42]]],['Upper',[[0,2,42],[2,2,65],[4,2,72]]]],...rest})));
test('version 3 names the pitch targets and gives each voice a track',()=>{
 const doc=tonnetzDocument(voicesLink()),{context,events}=doc.project;
 assert.deepEqual(doc.tracks.map(t=>[t.name,t.tuning]),[['Lower','scale'],['Upper','scale']]);
 const hz=[...events].map(e=>261.6255653*2**((Number(e.pitchAnchor.position.memberId.slice(5))+72*Number(e.pitchAnchor.position.periodIndex))/72));
 assert.deepEqual(hz.map(x=>Math.round(72*Math.log2(x/261.6255653))),[0,-42,42,65,72]);
 assert.deepEqual(events.map(e=>R.anchorName(context,e.pitchAnchor)),['C','F','G','B\uE303','C']);
 assert.deepEqual(R.guideLabelFor(context,{referenceId:'scale',memberId:'step-65'}),{text:'B\uE303',index:65,root:false,family:'equal',referenceId:'tuning',named:true});
 assert.equal(R.guideLabelFor(context,{referenceId:'tuning',memberId:'step-1'}).text,'1\\72');
 // Saving keeps every name, and the tuning rail still knows the tuning.
 const again=decodePitchDocument(encodePitchDocument(doc)).project.context,rail=R.readRail(again);
 assert.equal(rail.tuning.label,'72-EDO');assert.deepEqual(rail.scaleIndices,[0,7,30,42,65]);
 assert.equal(R.anchorName(again,events[1].pitchAnchor),'F');
});
test('version 3 rejects unnamed steps, missing roots and unsafe input',()=>{
 for(const rest of [{voices:[['Lower',[[0,2,1]]]]},{targets:[[7,'D']]},{targets:[[0,'C'],[0,'D']]},{targets:[[0,'']]},{targets:[[0,'C\u0000']]},{targets:[[0,'x'.repeat(33)]]},
  {voices:[]},{voices:[['Lower',[]]]},{voices:[['Lower',[[0,0,0]]]]},{voices:[['Lower',[[0,2,72*9]]]]},{divisions:0},{period:'1/1'},{bpm:80.5},{rootHz:0},{extra:1}])
  assert.throws(()=>tonnetzDocument(voicesLink(rest)),RangeError,JSON.stringify(rest));
});
test('names survive a new root and a new scale, and go when the tuning changes',()=>{
 const {context}=tonnetzDocument(voicesLink()).project,equal=divisions=>({family:'equal',divisions}),custom=indices=>({kind:'custom',indices});
 const names=c=>c.collection.references.find(r=>r.id==='tuning').members.flatMap(x=>R.memberName(x)??[]);
 const plan=target=>R.planRail(context,{rootHz:261.6255653,period:'2/1',tuning:equal(72),scale:custom([0,7,30,42,65]),...target});
 assert.equal(plan({}),null,'the named tuning is still the same tuning');
 const before=['C','D\uE313','F','G','B\uE303'];
 assert.deepEqual(names(plan({rootHz:440}).context),before);
 assert.deepEqual(names(plan({scale:custom([0,12,42])}).context),before);
 assert.deepEqual(names(plan({scale:null}).context),before);
 assert.deepEqual(names(plan({tuning:equal(31),scale:null}).context),[]);
});
