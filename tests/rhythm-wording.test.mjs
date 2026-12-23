// The sentences of the Rhythm bar and the inspector's timing line. What they describe is tested in XenCore.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as music from 'xencore/music';
import * as r from 'xencore/rhythm';
import {createPitchDocument,parseTempoEditor,presetGrid} from 'xencore/project';
import {DEFAULT_VIEW} from '../src/rhythm-view.mjs';
import {affectedText,alignmentText,anchorSummary,editingState,gridSummary,hiddenText,levelChain,modeText,newAnchorText,playheadTempo,snapState,
 stateText,storedTimeText,summaryText} from '../src/rhythm-wording.mjs';

const sec=music.createSecondsEvent({id:'s',start:.5,duration:1,amplitude:.1,pitchCurve:[{offsetSeconds:0,pitch:6000}]});
const beat=music.createBeatEvent({anchor:'beats',id:'b',startBeat:'7/2',durationBeats:'1',amplitude:.1,pitchCurve:[{offsetBeats:'0',pitch:6000}]});
const project=(tempoMap,...grids)=>createPitchDocument({project:music.createPitchContourProject({tempoMap}),rhythm:grids.length?r.createReferenceCollection(grids):null});
const equal=(period,origin=0)=>r.createReferenceGrid({period,origin,levels:[r.equalReferenceLevel(period,1)]});

test('summary and state line of the bar',()=>{
 const on={...DEFAULT_VIEW,guides:true},empty=project(null);
 assert.equal(summaryText(empty,DEFAULT_VIEW),'Free time');assert.equal(stateText(empty),'Free time · no tempo map');
 const main=project(r.createConstantTempoMap('241/2'),{id:'main',grid:presetGrid('6/8','3')},{id:'x',grid:presetGrid('3/4')});
 assert.equal(summaryText(main,on),'6/8 ÷3 + 1 grid · ♩ = 120.5');assert.equal(summaryText(main,DEFAULT_VIEW),'6/8 ÷3 + 1 grid (off) · ♩ = 120.5');
 assert.equal(stateText(main),'Tempo: 120.5 BPM · 2 independent grids');
 const variable=project(r.createTempoMap({points:[{beat:0,bpm:60,interpolation:'linear-bpm'},{beat:4,bpm:120,interpolation:'step'}]}));
 assert.equal(summaryText(variable,on),'Free time · Variable tempo');assert.equal(stateText(variable),'Variable tempo map · 2 points · no guide grid');
});

test('grids and how they line up',()=>{
 const g=presetGrid('7/8','3'),align=(...grids)=>alignmentText(r.createReferenceCollection(grids));
 assert.equal(levelChain(g),'group 3 › pulse 7 › subdivision 21');assert.equal(gridSummary({id:'main',grid:g}),'main · 3.5 beats · origin 0');
 assert.equal(alignmentText(null),'');assert.equal(align({id:'main',grid:presetGrid('4/4','2')}),'Alignment: main repeats every 4 beats.');
 assert.equal(align({id:'a',grid:equal(2)},{id:'b',grid:equal(3)}),'Alignment: all 2 grids repeat together every 6 beats; their cycle starts coincide every 6 beats, first at beat 0.');
 assert.match(align({id:'a',grid:equal(2)},{id:'b',grid:equal(2,1)}),/never coincide/);
});

test('mode text distinguishes constant, variable and free',()=>{
 assert.match(modeText(null),/free time/);
 assert.equal(modeText(r.createConstantTempoMap('241/2')),'Constant tempo · ♩ = 120.5 from beat 0 at 0 s.');
 assert.equal(modeText(parseTempoEditor('0','0 60 linear-period\n4 120 linear-bpm\n8 60 step')),'Variable tempo · 3 points (linear period, linear bpm) · ♩ 60 → 60.');
});

test('R-026 playhead tempo read-out',()=>{
 assert.equal(playheadTempo(r.createConstantTempoMap(120),3).text,'♩ = 120');
 assert.equal(playheadTempo(r.createConstantTempoMap('241/2'),3).text,'♩ = 120.5');
 const ramp=parseTempoEditor('0','0 60 linear-bpm\n4 120 step');
 // Oracle: linear BPM 60→120 over 4 beats; t = 2 ln 2 s is where BPM = 60·√2.
 assert.equal(playheadTempo(ramp,2*Math.log(2)).text,'♩ ≈ 84.85');assert.equal(playheadTempo(ramp,2*Math.log(2)).exact,false);
 assert.equal(playheadTempo(ramp,100).text,'♩ = 120','after the last point the tempo is held');
 assert.equal(playheadTempo(parseTempoEditor('0','0 60 step\n1 90 step'),1).text,'♩ = 90','right-continuous at a step boundary');
 assert.equal(playheadTempo(parseTempoEditor('1','0 60 step'),0).text,'♩ = 60','before the anchor the first tempo extends back');
 assert.equal(playheadTempo(null,1),null);
});

test('what a tempo change moves, in words',()=>{
 assert.equal(affectedText({beats:1,moved:1,seconds:1,unknown:0}),'1 beat-anchored note will move; 1 seconds note stays in place.');
 assert.equal(affectedText({beats:2,moved:0,seconds:5,unknown:0}),'Beat-anchored notes keep their timing; 5 seconds notes stay in place.');
 assert.equal(affectedText({beats:0,moved:0,seconds:0,unknown:0}),'No notes yet; nothing moves.');
});

const bound=new Set();
const ctx=(o={})=>({mapped:true,grids:1,snapLevels:2,isBound:e=>bound.has(e),...o});
test('every timing button says what it does or why it cannot',()=>{
 for(const chosen of [[],[sec],[beat],[sec,beat]])for(const mapped of [true,false])for(const grids of [0,1])for(const snapLevels of [0,2])for(const timeSnap of [true,false])for(const b of [[],[sec],[beat],[sec,beat]]){
  bound.clear();for(const e of b)bound.add(e);
  const state=editingState(chosen,ctx({mapped,grids,snapLevels,timeSnap}));
  for(const name of ['toBeats','toSeconds','quantize'])assert.ok(state[name].text?.length>10,name+' explains itself');
 }
 bound.clear();
 assert.equal(editingState([sec,beat],ctx()).quantize.text,'Mixed anchors: anchor the selection to one type before quantizing.');
 assert.equal(editingState([sec],ctx({mapped:false})).toBeats.text,'Set a tempo first: beat positions need a tempo map.');
 assert.equal(editingState([beat],ctx()).toBeats.text,'Already anchored to beats.');
 assert.equal(editingState([sec],ctx({snapLevels:0})).quantize.text,'Quantize needs a Snap level: turn on Snap for a lane under Lanes.');
 assert.equal(editingState([sec],ctx({grids:0,snapLevels:0})).quantize.text,'Quantize needs a grid: choose a metre or add a lane under Lanes.');
 assert.equal(editingState([sec],ctx({timeSnap:false})).quantize.text,'Quantize follows Snap time: turn on Snap time in the Rhythm bar.');
 bound.add(sec);
 assert.match(editingState([sec,beat],ctx()).toBeats.text,/^1 note is bound to a pitch identity and keeps its time anchor/);
 bound.clear();
 assert.equal(editingState([sec,beat],ctx()).toBeats.text,'1 note will follow tempo changes. Their current timing is kept (numerical conversion).');
 assert.equal(editingState([sec,beat],ctx()).toSeconds.text,'1 note will stay put when the tempo changes. Their current timing is kept.');
});

test('selection state is explicit about seconds, beats and mixed',()=>{
 assert.equal(editingState([],ctx()).state,'No selection');
 assert.equal(editingState([sec,beat],ctx()).state,'2 notes · mixed anchors (1 seconds, 1 beats)');
 assert.equal(editingState([beat],ctx()).state,'1 note · beats: follows the tempo. Stored: beat 3 + 1/2, length 1 beat');
 assert.equal(editingState([sec],ctx()).state,'1 note · seconds: stays put when the tempo changes. Stored: seconds');
 assert.equal(anchorSummary([sec,beat]),' · 1 seconds, 1 beats');assert.equal(anchorSummary([beat]),' · beats');assert.equal(anchorSummary([]),'');
});

test('stored timing of one note, and the New events choice',()=>{
 assert.equal(storedTimeText(beat),'Stored: beat 3 + 1/2, length 1 beat. Follows the tempo; the seconds above are evaluated from the tempo map.');
 assert.equal(storedTimeText(sec),'Stored: seconds. Stays in place when the tempo changes.');assert.equal(storedTimeText(null),'');
 const long=music.createBeatEvent({anchor:'beats',id:'l',startBeat:'0',durationBeats:'3/2',amplitude:.1,pitchCurve:[{offsetBeats:'0',pitch:6000}]});
 assert.match(storedTimeText(long),/length 1 \+ 1\/2 beats/);
 assert.match(newAnchorText('beats',true),/follow tempo changes/);assert.match(newAnchorText('seconds',true),/stay put/);
 assert.match(newAnchorText('beats',false),/until the project has a tempo/);
});

test('snap state line names both independent snaps',()=>{
 assert.equal(snapState({time:false,levels:[],pitch:'off',pitchTargets:0}),'Time snap off · pitch snap off.');
 assert.equal(snapState({time:true,levels:[{gridId:'main',levelId:'pulse'},{gridId:'main',levelId:'cycle'}],pitch:'off',pitchTargets:0}),'Time snaps to main pulse and main cycle · pitch snap off.');
 assert.equal(snapState({time:true,levels:[],pitch:'tonal',pitchTargets:12}),'Time snap on, but no level is ticked for Snap · pitch snaps to 12 tonal targets.');
 assert.equal(snapState({time:false,levels:[{gridId:'main',levelId:'pulse'}],pitch:'tonal',pitchTargets:0}),'Time snap off · pitch snap on, but no tonal target is selected.');
});

test('snap levels, not the View choice, decide what can be quantized',()=>{
 assert.equal(editingState([sec],{mapped:true,grids:1,snapLevels:0,isBound:()=>false}).quantize.enabled,false);
});

test('the roll says which guide levels it leaves out',()=>{
 assert.equal(hiddenText([]),'');
 assert.equal(hiddenText([{gridId:'main',levelId:'subdivision'}]),'Finest guides hidden at this zoom (main subdivision). Snap and click targets are unchanged; zoom in to see them.');
});
