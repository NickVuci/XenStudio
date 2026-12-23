import {test} from 'node:test';
import assert from 'node:assert/strict';
import {hasSoundRules} from 'xencore/project';
import '@nickvuci/xensound/project';
import {newestRelease} from '../../../scripts/libraries.mjs';

test('the Studio and XenSound share one XenCore',()=>{
 // XenSound registers its rules for instruments in the XenCore it finds. A second copy would keep them to
 // itself, and would not recognise the Studio's documents either.
 assert.equal(hasSoundRules(),true);
});

test('the libraries command picks the newest release by number',()=>{
 const refs=['v0.9.0','v0.10.0','v0.10.10','v0.10.2','v1.0.0-beta','nightly'].map((tag,i)=>String(i).repeat(40)+'\trefs/tags/'+tag).join('\n');
 assert.deepEqual(newestRelease(refs),{tag:'v0.10.10',commit:'2'.repeat(40)});assert.equal(newestRelease(''),undefined);
});
