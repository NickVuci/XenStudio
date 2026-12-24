// What Inspect tuning says about a scale, and the files it offers. The files themselves are tested in XenCore.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {proposeTonalContext} from 'xencore/project';
import {inspectReference,tuningFile} from '../src/tuning-tools.mjs';

test('a scale from ratios mapped to meantone names its MOS and comma, and exports in four formats',()=>{
 for(const generator of ['5^(1/4)','7\\12','18\\31']){
  const spec={kind:'mapped',mappingKey:'meantone',generator,rootHz:220,newRoot:true,rootId:'R',referenceId:'result',members:'1/1 9/8 5/4 81/64 4/3 3/2 5/3 15/8'};
  const ref=proposeTonalContext(null,{kind:'create',spec}).context.collection.references[0];
  assert.match(inspectReference(ref),/MOS 5L 2s/);assert.match(inspectReference(ref),/Kernel 81\/80/);
  assert.equal(tuningFile(ref,60,'scl').data.split('\n')[2],'7');assert.equal(tuningFile(ref,60,'kbm').data.split('\n')[1],'7');
  assert.equal(tuningFile(ref,60,'syx').data.length,408);assert.match(tuningFile(ref,60,'tun').data,/Exact Tuning/);
 }
});
