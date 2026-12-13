import test from 'node:test';
import assert from 'node:assert/strict';
import * as math from '../../../packages/xen-math/index.mjs';
import * as core from '../../../public/xen-tune-core.browser.js';
import * as music from '../../../packages/xen-music/index.mjs';
import * as audio from '../../../packages/xen-audio/index.mjs';
import * as transport from '../../../packages/xen-transport/index.mjs';
import {MIN_PITCH,MAX_PITCH} from '../pitch-range.mjs';
test('shared ESM entry points and single math implementation',()=>{
  assert.deepEqual(Object.keys(math).sort(),Object.keys(core).sort());
  assert.equal(math.hzToPitch,core.hzToPitch);
  assert.equal(typeof music.createProject,'function');
  assert.equal(typeof music.createEditHistory,'function');
  assert.equal(typeof audio.createXenAudioEngine,'function');
  assert.equal(typeof transport.createXenTransport,'function');
  for(const [p,hz] of [[MIN_PITCH,audio.MIN_FREQUENCY],[MAX_PITCH,audio.MAX_FREQUENCY]]){
    const project=music.createProject([music.createNote({id:'a',start:0,duration:1,pitch:p})]);
    assert.equal(music.toAudioEvents(project)[0].frequencyHz,hz);
  }
});
