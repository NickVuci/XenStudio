import {test} from 'node:test';
import assert from 'node:assert/strict';
import {hasSoundRules} from 'xencore/project';
import '@nickvuci/xensound/project';
import {newestTag} from '../../../scripts/libraries.mjs';

test('the Studio and XenSound share one XenCore',()=>{
 // XenSound registers its rules for instruments in the XenCore it finds. A second copy would keep them to
 // itself, and would not recognise the Studio's documents either.
 assert.equal(hasSoundRules(),true);
});

test('the libraries command picks the newest release by number',()=>{
 const refs=['v0.9.0','v0.10.0','v0.10.2','v0.10.10','v1.0.0-beta','nightly'].map(tag=>'0'.repeat(40)+'\trefs/tags/'+tag).join('\n');
 assert.equal(newestTag(refs),'v0.10.10');assert.equal(newestTag(''),undefined);
});
