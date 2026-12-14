import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import * as constrain from '../tooling/history-fixtures/constrain-adapter.mjs';
import {runFixtures,assertFixtures} from '../tooling/history-fixtures/runner.mjs';

const fixtures=JSON.parse(await readFile(new URL('../tooling/history-fixtures/fixtures.json',import.meta.url),'utf8'));

test('constrain passes the shared history fixtures; the ones it has no analogue for are declared, not skipped silently',async()=>{
 const results=await runFixtures(fixtures,constrain);
 assertFixtures(results,{allowedNa:['disposed-manager-only-reads']});
 assert.equal(results.filter(r=>r.status==='pass').length,fixtures.fixtures.length-1);
 // Every deliberate difference is explained in the fixture itself.
 for(const result of results.filter(r=>r.differs))assert.ok(fixtures.fixtures.find(f=>f.id===result.id).why,result.id);
 for(const fixture of fixtures.fixtures)if(fixture.needs?.some(cap=>!constrain.caps.includes(cap)))assert.ok(fixture.why,fixture.id+' needs a why for the capability constrain lacks');
});

test('the runner fails on a wrong expectation and reports a missing capability as not applicable',async()=>{
 const wrong={fixtures:[{id:'x',setup:{},steps:[{op:'set',cell:'a',value:5,expect:{values:{a:6}}}]},{id:'y',needs:['nope'],steps:[]}]};
 const [failed,na]=await runFixtures(wrong,constrain);
 assert.equal(failed.status,'fail');
 assert.deepEqual(failed.failures[0],{step:0,op:'set',key:'values',expected:{a:6},actual:{a:5,b:0}});
 assert.deepEqual([na.status,na.missing],['na',['nope']]);
 assert.throws(()=>assertFixtures([failed]),/fixtures failed/);
 assert.throws(()=>assertFixtures([na]),/not-applicable/);
});
