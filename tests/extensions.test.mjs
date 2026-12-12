import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRunner } from '../extensions/index.mjs';
import { commitInputs } from '../investigations/controller-bridge.mjs';
test('latest request cancels and terminates its predecessor',async()=>{
 const workers=[];const runner=createRunner(()=>{const w={postMessage(){},terminate(){this.stopped=true;}};workers.push(w);return w;});
 const a=runner.run({}, {revision:1});const b=runner.run({}, {revision:2});assert.equal((await a).status,'cancelled');assert.equal(workers[0].stopped,true);
 workers[1].onmessage({data:{status:'feasible',revision:999}});assert.equal((await b).revision,2);assert.equal(workers[1].stopped,true);runner.dispose();assert.equal((await runner.run({})).status,'cancelled');
});
test('abort, timeout, factory and cloning failures settle',async()=>{
 const abort=new AbortController();abort.abort();let calls=0;const runner=createRunner(()=>{calls++;return {postMessage(){},terminate(){}};});assert.equal((await runner.run({}, {signal:abort.signal})).status,'cancelled');assert.equal(calls,0);
 assert.equal((await runner.run({}, {timeoutMs:1})).status,'unknown');
 const bad=createRunner(()=>{throw new Error('no worker');});assert.equal((await bad.run({})).status,'error');
 const clone=createRunner(()=>({postMessage(){throw new Error('clone');},terminate(){}}));assert.equal((await clone.run({})).status,'error');
});
test('commit rejects stale/unknown results and simulation needs explicit opt-in',()=>{
 let state;const controller={setInputs:value=>{state=value;}},map=()=>({x:2});
 for(const result of [{revision:1,status:'feasible'},{revision:2,status:'unknown'},{revision:2,status:'simulated'}])assert.equal(commitInputs(controller,result,{revision:2,map}),false);
 assert.throws(()=>commitInputs(controller,{status:'feasible'},{map}),/revision/);
 assert.equal(state,undefined);assert.equal(commitInputs(controller,{revision:2,status:'feasible'},{revision:2,map}),true);assert.deepEqual(state,{x:2});
 assert.throws(()=>commitInputs(controller,{revision:2,status:'feasible'},{revision:2,map:()=>({x:NaN})}),/finite/);
 assert.equal(commitInputs(controller,{revision:2,status:'simulated'},{revision:2,map,allowSimulation:true}),true);
});

test('abort during worker creation still terminates the allocated worker',async()=>{
 const abort=new AbortController();let stopped=false,posted=false;
 const runner=createRunner(()=>{abort.abort();return {terminate(){stopped=true;},postMessage(){posted=true;}};});
 assert.equal((await runner.run({}, {signal:abort.signal})).status,'cancelled');assert.equal(stopped,true);assert.equal(posted,false);
});

test('unknown protocol statuses fail closed and late worker messages cannot replace cancellation',async()=>{
 let worker;const runner=createRunner(()=>worker={postMessage(){},terminate(){}});
 const malformed=runner.run({});worker.onmessage({data:{status:'success'}});assert.equal((await malformed).status,'error');
 const pending=runner.run({}, {revision:9});runner.cancel();worker.onmessage({data:{status:'feasible'}});assert.equal((await pending).status,'cancelled');
});
