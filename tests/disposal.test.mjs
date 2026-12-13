import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createRunner} from '../extensions/index.mjs';
const directory=await mkdtemp(join(tmpdir(),'constrain-using-'));
after(()=>rm(directory,{recursive:true,force:true}));
await promisify(execFile)(process.execPath,[fileURLToPath(new URL('../node_modules/typescript/bin/tsc',import.meta.url)),'--module','NodeNext','--moduleResolution','NodeNext','--target','ES2022','--strict','--rootDir','tests','--outDir',directory,'tests/disposal.fixture.mts'],{cwd:fileURLToPath(new URL('../',import.meta.url))});
const scoped=await import(pathToFileURL(join(directory,'disposal.fixture.mjs')));
const setup=()=>{const workers=[];const runner=createRunner(()=>{const worker={postMessage(){},terminate(){this.terminations++;},terminations:0};workers.push(worker);return worker;});return {runner,workers};};
test('protocol disposal is idempotent and cleans pending work and abort listeners',async()=>{
 const {runner,workers}=setup(),abort=new AbortController();let removed=0;const remove=abort.signal.removeEventListener.bind(abort.signal);abort.signal.removeEventListener=(...args)=>{removed++;remove(...args);};
 const pending=runner.run({}, {signal:abort.signal});assert.equal(runner[Symbol.dispose],runner.dispose);runner[Symbol.dispose]();runner.dispose();runner[Symbol.dispose]();
 assert.equal((await pending).status,'cancelled');assert.equal(workers[0].terminations,1);assert.equal(removed,1);assert.equal((await runner.run({})).status,'cancelled');assert.equal(workers.length,1);
});
test('using awaits completion then closes the runner without terminating twice',async()=>{
 const {runner,workers}=setup();let retained;const promise=scoped.awaited(()=>runner,value=>{retained=value;});assert.equal(workers[0].terminations,0);workers[0].onmessage({data:{status:'feasible'}});assert.equal((await promise).status,'feasible');assert.equal(workers[0].terminations,1);assert.equal((await retained.run({})).status,'cancelled');
});
test('using disposes on exceptions and early return; unawaited runs cancel on scope exit',async()=>{
 const first=setup();let pending;assert.throws(()=>scoped.thrown(()=>first.runner,value=>{pending=value;}),/body failed/);assert.equal((await pending).status,'cancelled');assert.equal(first.workers[0].terminations,1);
 const second=setup();assert.equal((await scoped.returned(()=>second.runner).run({})).status,'cancelled');assert.equal(second.workers.length,0);
 const third=setup();assert.equal((await scoped.unawaited(()=>third.runner)).status,'cancelled');assert.equal(third.workers[0].terminations,1);
});
