// constrain's planned label motion judged by ecmanim's own motion checks (inspectMotion, ecmanim#206), captured by tooling/ecmanim-capture.mjs motion.
// A wall blocks the right side on even frames and the left side on odd ones: every still is valid. ecmanim is never imported here.
// With ECMANIM_CHECKOUT the same assertions run on a fresh capture; without it that test skips with a reason.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';

const read=()=>JSON.parse(readFileSync(new URL('./fixtures/ecmanim-motion.json',import.meta.url),'utf8'));
const check=data=>{
 const {naive,planned}=data.strategies,flickers=['side-flip','jitter','abrupt-move'];
 assert.ok(naive.sideSwitches>=data.frames-3,'a frame-by-frame choice flips nearly every frame');
 const found=naive.problems.map(p=>p.check);
 assert.ok(found.includes('side-flip')&&found.includes('jitter'),`ecmanim flags the naive sequence: ${found}`);
 assert.equal(planned.sideSwitches,0);
 assert.deepEqual(planned.problems.filter(p=>flickers.includes(p.check)),[],'ecmanim finds nothing temporal in the planned sequence');
 assert.ok(planned.objective<naive.objective||planned.displacement<=naive.displacement+1e-9);
 // ecmanim and constrain make the same distinction: every frame was checked, clearance between frames is not proven
 assert.equal(planned.proof.everyFrame,true);assert.match(planned.proof.note,/not proven/);
};
test('ecmanim\'s inspectMotion flags a flickering label sequence and passes the planned one (captured run)',()=>check(read()));
const live=process.env.ECMANIM_CHECKOUT?{}:{skip:'set ECMANIM_CHECKOUT to an ecmanim checkout to also capture the motion run live'};
test('live: the same checks against a fresh capture of the motion run',live,()=>{
 const dir=mkdtempSync(join(tmpdir(),'ecmanim-capture-'));
 try{
  const run=spawnSync(process.execPath,[new URL('../tooling/ecmanim-capture.mjs',import.meta.url).pathname,process.env.ECMANIM_CHECKOUT,'motion',dir],{encoding:'utf8'});
  assert.equal(run.status,0,run.stderr);
  check(JSON.parse(readFileSync(join(dir,'ecmanim-motion.json'),'utf8')));
 }finally{rmSync(dir,{recursive:true,force:true});}
});
