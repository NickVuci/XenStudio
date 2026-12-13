import test from 'node:test';
import assert from 'node:assert/strict';
import {stereoWav} from '../audio-export.mjs';

test('WAV starts after compensated latency and interleaves stereo PCM',()=>{
 const samples=[[0,1,.25,0],[0,-1,-.25,0]];
 const bytes=stereoWav({sampleRate:48000,getChannelData:i=>samples[i]},1,3);
 const header=new DataView(bytes.buffer);
 assert.equal(bytes.length,52);
 assert.equal(new TextDecoder().decode(bytes.slice(0,4)),'RIFF');
 assert.equal(header.getUint32(4,true),44);
 assert.equal(header.getUint16(22,true),2);
 assert.equal(header.getUint32(24,true),48000);
 assert.equal(header.getUint16(34,true),16);
 assert.equal(header.getUint32(40,true),8);
 assert.deepEqual([44,46,48,50].map(i=>header.getInt16(i,true)),[32767,-32767,8192,-8192]);
});
test('nonfinite render samples cannot silently become silence',()=>{
 assert.throws(()=>stereoWav({sampleRate:48000,getChannelData:()=>[NaN]},0,1),/Non-finite/);
});
