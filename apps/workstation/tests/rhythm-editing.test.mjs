// B.07.5 Editing model: enablement equals the pre-B.07.5 rules, every
// disabled action has a reason, and stored beats read back exactly (B07-D22).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as music from '../../../packages/xen-music/index.mjs';
import * as E from '../rhythm-editing-model.mjs';

const sec=music.createPitchContourProject({events:[music.createSecondsEvent({id:'s',start:.5,duration:1,amplitude:.1,pitchCurve:[{offsetSeconds:0,pitch:6000}]})]}).events[0];
const beat=music.createBeatEvent({anchor:'beats',id:'b',startBeat:'7/2',durationBeats:'1',amplitude:.1,pitchCurve:[{offsetBeats:'0',pitch:6000}]});
const bound=new Set();
const ctx=(o={})=>({mapped:true,grids:1,snapLevels:2,isBound:e=>bound.has(e),...o});

// The rules exactly as app.mjs applied them before B.07.5 (independent oracle).
function legacy(chosen,{mapped,grids,snapLevels,isBound}){
 const anchors=new Set(chosen.map(e=>e.anchor)),n=chosen.length;
 return {toBeats:!(!n||!mapped||anchors.size===1&&anchors.has('beats')||chosen.some(e=>isBound(e)&&e.anchor!=='beats')),
  toSeconds:!(!n||!anchors.has('beats')||chosen.some(e=>isBound(e)&&e.anchor!=='seconds')),
  quantize:!(!n||!grids||anchors.size>1||!snapLevels)};
}

test('R-029 enablement matches the established rules in every combination',()=>{
 const selections=[[],[sec],[beat],[sec,beat]];
 for(const chosen of selections)for(const mapped of [true,false])for(const grids of [0,1])for(const snapLevels of [0,2])for(const b of [[],[sec],[beat],[sec,beat]]){
  bound.clear();for(const e of b)bound.add(e);
  const c=ctx({mapped,grids,snapLevels}),st=E.editingState(chosen,c),want=legacy(chosen,c);
  for(const k of ['toBeats','toSeconds','quantize']){
   assert.equal(st[k].enabled,want[k],k+' '+JSON.stringify({n:chosen.length,mapped,grids,snapLevels,b:b.length}));
   assert.ok(st[k].text.length>10,'every state explains itself');
  }
 }
 bound.clear();
});

test('reasons name the cause; effects name the consequence',()=>{
 assert.equal(E.editingState([sec,beat],ctx()).quantize.text,'Mixed anchors: anchor the selection to one type before quantizing.');
 assert.equal(E.editingState([sec],ctx({mapped:false})).toBeats.text,'Set a tempo first: beat positions need a tempo map.');
 assert.equal(E.editingState([beat],ctx()).toBeats.text,'Already anchored to beats.');
 assert.equal(E.editingState([sec],ctx({snapLevels:0})).quantize.text,'Quantize needs a Snap level: turn on Snap for a lane under Lanes.');
 assert.equal(E.editingState([sec],ctx({grids:0,snapLevels:0})).quantize.text,'Quantize needs a grid: choose a metre or add a lane under Lanes.');
 bound.add(sec);
 assert.match(E.editingState([sec,beat],ctx()).toBeats.text,/^1 note is bound to a pitch identity and keeps its time anchor/);
 bound.clear();
 assert.equal(E.editingState([sec,beat],ctx()).toBeats.text,'1 note will follow tempo changes. Their current timing is kept (numerical conversion).');
 assert.equal(E.editingState([sec,beat],ctx()).toSeconds.text,'1 note will stay put when the tempo changes. Their current timing is kept.');
});

test('quantize follows the Snap time switch',()=>{
 const off=E.editingState([sec],ctx({timeSnap:false}));
 assert.equal(off.quantize.enabled,false);assert.equal(off.quantize.text,'Quantize follows Snap time: turn on Snap time in the Rhythm bar.');
 assert.equal(off.toBeats.enabled,true,'anchoring does not depend on snapping');
 assert.equal(E.editingState([sec],ctx({timeSnap:true})).quantize.enabled,true);
});

test('selection state is explicit about seconds, beats and mixed',()=>{
 assert.equal(E.editingState([],ctx()).state,'No selection');
 assert.equal(E.editingState([sec,beat],ctx()).state,'2 notes · mixed anchors (1 seconds, 1 beats)');
 assert.equal(E.editingState([beat],ctx()).state,'1 note · beats: follows the tempo. Stored: beat 3 + 1/2, length 1 beat');
 assert.equal(E.editingState([sec],ctx()).state,'1 note · seconds: stays put when the tempo changes. Stored: seconds');
 assert.equal(E.anchorSummary([sec,beat]),' · 1 seconds, 1 beats');assert.equal(E.anchorSummary([beat]),' · beats');assert.equal(E.anchorSummary([]),'');
});

test('R-030 stored beats read back exactly as mixed numbers',()=>{
 assert.equal(E.storedTimeText(beat),'Stored: beat 3 + 1/2, length 1 beat. Follows the tempo; the seconds above are evaluated from the tempo map.');
 assert.equal(E.storedTimeText(sec),'Stored: seconds. Stays in place when the tempo changes.');
 for(const [v,t] of [['7/2','3 + 1/2'],['-7/2','−3 − 1/2'],['1/3','1/3'],['-1/3','−1/3'],['4/1','4'],['0/1','0'],['22/7','3 + 1/7']])assert.equal(E.mixedBeat(v),t);
 const long=music.createBeatEvent({anchor:'beats',id:'l',startBeat:'0',durationBeats:'3/2',amplitude:.1,pitchCurve:[{offsetBeats:'0',pitch:6000}]});
 assert.match(E.storedTimeText(long),/length 1 \+ 1\/2 beats/);
 assert.equal(E.storedTimeText(null),'');
});

test('new-event anchor help',()=>{
 assert.match(E.newAnchorText('beats',true),/follow tempo changes/);assert.match(E.newAnchorText('seconds',true),/stay put/);
 assert.match(E.newAnchorText('beats',false),/until the project has a tempo/);
});
