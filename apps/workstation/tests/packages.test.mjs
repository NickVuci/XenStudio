import {test} from 'node:test';
import assert from 'node:assert/strict';
import {access,readdir,readFile} from 'node:fs/promises';
import {hasSoundRules} from 'xencore/project';
import '@nickvuci/xensound/project';
import {newestRelease} from '../../../scripts/libraries.mjs';

test('the Studio, XenSound and XenRoll share one XenCore',async()=>{
 // XenSound registers its rules for instruments in the XenCore it finds. A second copy would keep them to
 // itself, and would not recognise the Studio's documents either.
 assert.equal(hasSoundRules(),true);
 for(const library of ['xenroll','@nickvuci/xensound'])await assert.rejects(access(new URL('../../../node_modules/'+library+'/node_modules',import.meta.url)),library+' has a copy of its own');
});

test('the libraries command picks the newest release by number',()=>{
 const refs=['v0.9.0','v0.10.0','v0.10.10','v0.10.2','v1.0.0-beta','nightly'].map((tag,i)=>String(i).repeat(40)+'\trefs/tags/'+tag).join('\n');
 assert.deepEqual(newestRelease(refs),{tag:'v0.10.10',commit:'2'.repeat(40)});assert.equal(newestRelease(''),undefined);
});

test('the app uses the piano roll as any page would',async()=>{
 const app=new URL('../',import.meta.url);let uses=0;
 for(const file of await readdir(app,{recursive:true})){
  if(!file.endsWith('.mjs')||file.startsWith('tests'))continue;
  for(const [,from] of (await readFile(new URL(file,app),'utf8')).matchAll(/from\s*'([^']*xenroll[^']*)'/g)){uses++;assert.equal(from,'xenroll',file+' reaches inside the roll');}
 }
 assert.ok(uses>=2,'the check found the app');
});
