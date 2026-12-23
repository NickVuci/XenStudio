import test from 'node:test';
import assert from 'node:assert/strict';
import { recordingStart } from '../src/microphone.mjs';

test('original and tuned recordings retain their start across the XenStudio rename', () => {
  for (const brand of ['XenRoll', 'XenStudio']) {
    assert.equal(recordingStart(brand + '-1-original-0.000s.wav'), 0);
    assert.equal(recordingStart(brand + '-21-tuned-32.125s.wav'), 32.125);
    assert.equal(recordingStart(brand + '-3-original-86400.001s.wav'), null);
  }
  assert.equal(recordingStart('other-3-original-2.500s.wav'), null);
});
