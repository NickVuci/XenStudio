import test from 'node:test';
import assert from 'node:assert/strict';
import {lessonKey,lessonDocument,lessonNotes} from '../lesson.mjs';
import {encodePitchDocument} from '../pitch-document.mjs';
import {createPitchWorkstationSession} from '../pitch-workstation-session.mjs';

const tuning={referenceHz:240,equave:'2/1',scale:['1/1','5/4','3/2','7/4']};
test('lesson routes require a recognized exercise and an embedding frame',()=>{
 assert.equal(lessonKey('ji-melody',null),null);
 assert.equal(lessonKey('other',{}),null);
 assert.equal(lessonKey('ji-chord',{}),'ji-chord');
});
test('exercise starts empty on its assigned track, with a native scale and grid',()=>{
 const doc=lessonDocument('ji-chord',{tempo:90,tuning});
 assert.equal(doc.tracks[0].name,'Chords');
 assert.equal(doc.project.events.length,0);
 assert.equal(doc.project.context.collection.references[0].members[3].label,'7/4');
 assert.equal(doc.rhythm.grids[0].id,'main');
 const saved=encodePitchDocument(doc);
 assert.equal(encodePitchDocument(lessonDocument('ji-chord',{saved})),saved);
});
test('lab material keeps beat placement, pitches, and separate track ownership',()=>{
 const note={startBeat:'480/960',durationBeats:'240/960',velocity:100,hz:300};
 const doc=lessonDocument('ji-lab',{tempo:120,tuning,notes:[note,{...note,chord:true,hz:360}]});
 const snapshot=createPitchWorkstationSession(doc).snapshot();
 assert.equal(snapshot.realized.events.length,2);
 const notes=lessonNotes(snapshot);
 assert.equal(notes.length,1);
 assert.equal(notes[0].start,.25);
 assert.equal(notes[0].duration,.125);
 assert.ok(Math.abs(notes[0].hz-300)<1e-8);
 assert.deepEqual(doc.tracks[1].events,['lab-1']);
 assert.ok(encodePitchDocument(doc).includes('startBeat'));
});
