// constrain#16: `unsupported` in the compatibility matrix is decided by comparing versions, never by an error message or feature detection.
import test from 'node:test';
import assert from 'node:assert/strict';
import {FEATURES,lacking} from '../tooling/compat/classify.mjs';
const semver={gte:(a,b)=>{const [x,y]=[a,b].map(v=>v.split('.').map(Number));for(let i=0;i<3;i+=1){if(x[i]!==y[i])return x[i]>y[i];}return true;}};
test('a published release older than a capability is unsupported for it, with the versions in the reason',()=>{
 const why=lacking('the extension-data slot',{build:'published',version:'0.2.0',semver});
 assert.match(why,/0\.2\.0/);assert.match(why,/0\.3\.0/);
 assert.equal(lacking('the extension-data slot',{build:'published',version:'0.3.0',semver}),null);
 assert.equal(lacking('the extension-data slot',{build:'published',version:'0.4.1',semver}),null);
});
test('a development build is expected to have every capability, whatever its version says',()=>{
 for(const feature of Object.keys(FEATURES))assert.equal(lacking(feature,{build:'development',version:'0.0.1',semver}),null,feature);
});
test('a capability in no published release yet is unsupported for every published release',()=>{
 assert.match(lacking('the window-algebra entry',{build:'published',version:'0.1.0',semver}),/no published release has it yet/);
 assert.match(lacking('the window-algebra entry',{build:'published',version:'9.9.9',semver}),/no published release/);
});
test('an unknown capability is a programming error, not an excuse',()=>{
 assert.throws(()=>lacking('something made up',{build:'published',version:'1.0.0',semver}),RangeError);
});
