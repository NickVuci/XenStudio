// What the Rhythm bar remembers for the session, and how tall it may be. None of it is saved in a project.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createPitchContourProject} from 'xencore/music';
import {createConstantTempoMap,createReferenceCollection} from 'xencore/rhythm';
import {createPitchDocument,encodePitchDocument,presetGrid} from 'xencore/project';
import {DEFAULT_VIEW,clampRailHeight,reconcileView} from '../src/rhythm-view.mjs';

test('session view state is reconciled, never persisted, and the rail height is bounded',()=>{
 const view={...DEFAULT_VIEW,guides:true,snap:true,click:true,clickOnly:true,newAnchor:'beats'};
 assert.deepEqual(reconcileView(view,createPitchDocument({project:createPitchContourProject({})})),{...view,guides:false,snap:false,click:false,clickOnly:false,newAnchor:'seconds'});
 const withGrid=createPitchDocument({project:createPitchContourProject({tempoMap:createConstantTempoMap(120)}),rhythm:createReferenceCollection([{id:'main',grid:presetGrid('4/4')}])});
 assert.deepEqual(reconcileView(view,withGrid),view);
 // The file depends only on the document: no rail or view keys can appear.
 const text=encodePitchDocument(withGrid);
 for(const key of ['guides','snap','clickOnly','newAnchor','railHeight'])assert.equal(text.includes('"'+key+'"'),false);
 for(const [height,window,want] of [[10,900,140],[10000,900,420],[10000,500,250],[250,900,250]])assert.equal(clampRailHeight(height,window),want);
});

test('PR #23 review: End (Infinity) resizes to the maximum; NaN falls back to the default',()=>{
 assert.equal(clampRailHeight(Infinity,900),420);assert.equal(clampRailHeight(Infinity,600),300);
 assert.equal(clampRailHeight(NaN,900),220);
});
