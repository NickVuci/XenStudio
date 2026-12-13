// Optional `guides` section: validation, canonical form, defaults write
// nothing, one undoable edit, and survival through musical edits.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as music from '../../../packages/xen-music/index.mjs';
import * as r from '../../../packages/xen-rhythm/index.mjs';
import {createPitchDocument,encodePitchDocument,decodePitchDocument} from '../pitch-document.mjs';
import {createPitchWorkstationSession} from '../pitch-workstation-session.mjs';
import * as G from '../guides-document.mjs';

const event=music.createSecondsEvent({id:'e',start:.5,duration:1,amplitude:.1,pitchCurve:[{offsetSeconds:0,pitch:6000}]});
const grid=r.createReferenceCollection([{id:'main',grid:r.createReferenceGrid({period:4,levels:[r.equalReferenceLevel(4,4,{id:'pulse',parentId:'cycle'})]})}]);
const doc=(guides=null)=>createPitchDocument({project:music.createPitchContourProject({tempoMap:r.createConstantTempoMap(120),events:[event]}),rhythm:grid,guides});
const ids={rhythmIds:['main'],tonalIds:['tuning']};

test('defaults write no guides key: files are byte-identical to before',()=>{
 const text=encodePitchDocument(doc());assert.equal(JSON.parse(text).guides,undefined);
 assert.equal(encodePitchDocument(doc({grid:false,rhythm:{},tonal:{main:{}}})),text,'empty styles canonicalise to the defaults');
 assert.equal(G.validateGuides({}),null);
});

test('round trip, canonical key order and strict validation',()=>{
 const g={tonal:{tuning:{line:'dotted'}},rhythm:{main:{opacity:.5,color:'#12ab34',hidden:true}},grid:true};
 const text=encodePitchDocument(doc(g)),wire=JSON.parse(text);
 assert.deepEqual(wire.guides,{grid:true,rhythm:{main:{color:'#12ab34',opacity:.5,hidden:true}},tonal:{tuning:{line:'dotted'}}});
 assert.equal(encodePitchDocument(decodePitchDocument(text)),text);
 for(const bad of [{grid:'yes'},{rhythm:{main:{color:'red'}}},{rhythm:{main:{opacity:2}}},{rhythm:{main:{opacity:0}}},{tonal:{t:{line:'wavy'}}},
  {rhythm:{main:{hidden:false}}},{rhythm:{main:{size:3}}},{extra:1},{rhythm:[]}])
  assert.throws(()=>doc(bad),undefined,JSON.stringify(bad));
 // Unknown top-level keys are still rejected by the envelope.
 assert.throws(()=>decodePitchDocument(text.replace('"guides"','"guidez"')));
});

test('withGuideChange merges, clears and prunes stale ids',()=>{
 let g=G.withGuideChange(null,{grid:true},ids);assert.deepEqual(g,{grid:true});
 g=G.withGuideChange(g,{kind:'rhythm',id:'main',style:{color:'#000000'}},ids);
 g=G.withGuideChange(g,{kind:'rhythm',id:'main',style:{opacity:.4}},ids);assert.deepEqual(g.rhythm.main,{color:'#000000',opacity:.4});
 g=G.withGuideChange(g,{kind:'rhythm',id:'main',style:{color:null}},ids);assert.deepEqual(g.rhythm.main,{opacity:.4});
 g=G.withGuideChange(g,{kind:'rhythm',id:'main',style:{hidden:true}},ids);assert.equal(g.rhythm.main.hidden,true);
 g=G.withGuideChange(g,{kind:'rhythm',id:'main',style:{hidden:false}},ids);assert.equal(g.rhythm.main.hidden,undefined);
 g=G.withGuideChange({...g,tonal:{gone:{line:'solid'}}},{grid:true},ids);assert.equal(g.tonal,undefined,'stale ids are pruned on write');
 g=G.withGuideChange(g,{kind:'rhythm',id:'main',style:null},ids);g=G.withGuideChange(g,{grid:false},ids);assert.equal(g,null);
});

test('one undoable edit; guides survive musical, rhythm and tempo edits',()=>{
 const h=createPitchWorkstationSession(doc()),music0=h.snapshot().value.project;
 assert.equal(h.editGuides(g=>G.withGuideChange(g,{grid:true},ids),'Show grid lines'),true);
 assert.equal(h.snapshot().undoLabel,'Show grid lines');assert.equal(h.snapshot().dirty,true);
 assert.equal(h.editGuides(g=>G.withGuideChange(g,{grid:true},ids),'Show grid lines'),false,'no-op makes no history');
 assert.equal(h.snapshot().value.project,music0,'music untouched');
 h.commit(h.prepare({kind:'tempo',tempoMap:r.createConstantTempoMap(90)}),'Tempo');
 h.commit(h.prepare({kind:'draw',event:music.createSecondsEvent({id:'n',start:2,duration:1,amplitude:.1,pitchCurve:[{offsetSeconds:0,pitch:6100}]})}),'Draw');
 assert.deepEqual(h.snapshot().value.guides,{grid:true});
 h.undo();h.undo();h.undo();assert.equal(h.snapshot().value.guides,null);
 h.redo();assert.deepEqual(h.snapshot().value.guides,{grid:true});
});

test('display defaults: first guide keeps the accent, later ones get distinct colours',()=>{
 assert.equal(G.effectiveStyle(null,0,'rhythm').color,null);
 assert.equal(G.effectiveStyle(null,1,'rhythm').color,G.GUIDE_PALETTE[0]);assert.notEqual(G.effectiveStyle(null,1,'tonal').color,G.GUIDE_PALETTE[0],'a second tuning and a second grid differ');
 assert.notEqual(G.effectiveStyle(null,2,'tonal').color,G.effectiveStyle(null,1,'tonal').color);
 assert.equal(G.effectiveStyle({color:'#111111'},3,'rhythm').color,'#111111');
 assert.equal(G.dashFor('solid'),'none');assert.equal(G.dashFor(undefined),null);
});
