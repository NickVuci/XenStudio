import test from 'node:test';
import assert from 'node:assert/strict';
import {asXenProject,convertXenProject} from '../import-xen-project.mjs';
import {decodePitchDocument} from '../pitch-document.mjs';
import {createPitchWorkstationSession} from '../pitch-workstation-session.mjs';
import {pitchToHz} from '../../../packages/xen-math/index.mjs';

const source={format:'xen-project',version:1,id:'p1',name:'Old melody',
 tuning:{referenceHz:220,equave:'2/1',scale:['1/1','5/4','3/2','7/4']},
 tempo:120,meter:{numerator:4,denominator:4},ppq:960,lengthTick:7680,loop:true,
 tracks:[
  {id:'t1',name:'Drone',kind:'drone',voice:'bright',level:0.6,mute:false,drone:{on:true,pitch:{degree:0,equaveOffset:-1}}},
  {id:'t2',name:'Chords',kind:'chords',voice:'pad',level:0.7,mute:true},
  {id:'t3',name:'Melody',kind:'melody',voice:'pluck',level:1,mute:false}],
 notes:[
  {id:'n1',trackId:'t3',pitch:{degree:3,equaveOffset:0},startTick:960,durationTick:480,velocity:96},
  {id:'n2',trackId:'t3',pitch:{interval:'702c'},startTick:1920,durationTick:960,velocity:96},
  {id:'n3',trackId:'t2',pitch:{degree:1,equaveOffset:1},startTick:0,durationTick:3840,velocity:80}]};
const bytes=value=>new TextEncoder().encode(JSON.stringify(value));

test('only xen-project files are treated as older projects',()=>{
 assert.equal(asXenProject(bytes({format:'xen-workstation-project-v1'})),null);
 assert.equal(asXenProject(new TextEncoder().encode('not json')),null);
 assert.equal(asXenProject(bytes(source)).name,'Old melody');
});
test('notes keep pitch, time, level and track',()=>{
 const {text,muted}=convertXenProject(source);
 assert.deepEqual(muted,['Chords']);
 const doc=decodePitchDocument(text);
 assert.deepEqual(doc.tracks.map(t=>t.name),['Melody','Chords','Drone']);
 const {events}=createPitchWorkstationSession(doc).snapshot().realized;
 const heard=events.map(e=>[e.id,Math.round(pitchToHz(e.pitchCurve[0].pitch)*100)/100,e.start,e.duration]).sort();
 assert.deepEqual(heard,[['xp-0',385,.5,.25],['xp-1',330.01,1,.5],['xp-2',550,0,2],['xp-3',110,0,4]]);
 assert.ok(Math.abs(doc.project.events.find(e=>e.id==='xp-2').amplitude-.056)<1e-9);
});
test('bad input is refused with a reason',()=>{
 assert.throws(()=>convertXenProject({...source,version:2}),/unsupported version/);
 assert.throws(()=>convertXenProject({...source,notes:[{trackId:'t3',pitch:{degree:9,equaveOffset:0}}]}),/outside its scale/);
});
