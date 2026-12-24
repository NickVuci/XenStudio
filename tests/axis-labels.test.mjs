import {test} from 'node:test';
import assert from 'node:assert/strict';
import {shorter} from '../src/axis-labels.mjs';

test('shorter names for lines that tunings share keep the first step whole', () => {
  assert.deepEqual(shorter('0\\31 · 0\\12'), ['0\\31+1', '0\\31']);
  assert.deepEqual(shorter('0\\31 · +2'), ['0\\31+2', '0\\31'], 'the roll has counted already');
  assert.deepEqual(shorter('1/1 · 0\\31 · 0\\12'), ['1/1+2', '1/1']);
  assert.deepEqual(shorter('3/2'), []);
});
