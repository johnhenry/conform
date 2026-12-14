// constrain's planned label motion judged by ecmanim's own motion checks (inspectMotion, ecmanim#206), captured by tooling/ecmanim-capture.mjs motion.
// The scene has a real wall (a filled ecmanim shape that follows each frame's obstacle) and a real anchor, and nothing that concerns clearance is exempted:
// text-overlap, crossing and covered are judged by ecmanim. Only the wall's own motion (its side flips and jitter against the label, which move by design) is exempt.
// ecmanim is never imported here. With ECMANIM_CHECKOUT the same assertions run on a fresh capture; without it that test skips with a reason.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';

const read=()=>JSON.parse(readFileSync(new URL('./fixtures/ecmanim-motion.json',import.meta.url),'utf8'));
const checks=r=>r.problems.map(p=>p.check);
const clearance=['text-overlap','crossing','covered'];
const check=data=>{
 const {alternating:a,forced:f}=data.scenes;
 // clearance is judged by ecmanim for every plan: no strategy puts the label on the wall
 for(const scene of Object.values(data.scenes))for(const r of Object.values(scene))assert.deepEqual(checks(r).filter(c=>clearance.includes(c)),[],'ecmanim finds no overlap, crossing or covering');
 // a frame-by-frame choice with no switch penalty flips sides on nearly every frame and ecmanim flags it
 assert.ok(a.naive.sideSwitches>=data.frames-3);
 assert.ok(checks(a.naive).includes('side-flip')&&checks(a.naive).includes('jitter'),`naive: ${checks(a.naive)}`);
 // frame-local with the DEFAULT weights does not switch sides here (the switch penalty holds it) but it jitters: the label is pushed up and down by the wall, and ecmanim says so
 assert.equal(a.frameLocal.sideSwitches,0);
 assert.ok(checks(a.frameLocal).includes('jitter'),`frame-local with default weights: ${checks(a.frameLocal)}`);
 // lookahead and the whole sequence find the steady placement: no temporal finding at all, and a much lower objective. Its advantage over default frame-local is that cost and the jitter, not side switches
 for(const r of [a.lookahead,a.sequence]){assert.equal(r.sideSwitches,0);assert.deepEqual(r.problems,[]);assert.ok(r.objective<a.frameLocal.objective);}
 // ecmanim and constrain make the same distinction: every frame was checked, clearance between frames is not proven
 assert.equal(a.lookahead.proof.everyFrame,true);assert.match(a.lookahead.proof.note,/not proven/);
 // when the scene leaves no steady placement (walls fill the height and only left and right are allowed) no strategy can avoid the motion, and the plans agree
 assert.equal(f.lookahead.objective,f.frameLocal.objective);assert.ok(checks(f.lookahead).includes('jitter'));
};
test('ecmanim\'s inspectMotion judges clearance and flags flicker and jitter in planned label motion (captured run)',()=>check(read()));
const live=process.env.ECMANIM_CHECKOUT?{}:{skip:'set ECMANIM_CHECKOUT to an ecmanim checkout to also capture the motion run live'};
test('live: the same checks against a fresh capture of the motion run',live,()=>{
 const dir=mkdtempSync(join(tmpdir(),'ecmanim-capture-'));
 try{
  const run=spawnSync(process.execPath,[new URL('../tooling/ecmanim-capture.mjs',import.meta.url).pathname,process.env.ECMANIM_CHECKOUT,'motion',dir],{encoding:'utf8'});
  assert.equal(run.status,0,run.stderr);
  check(JSON.parse(readFileSync(join(dir,'ecmanim-motion.json'),'utf8')));
 }finally{rmSync(dir,{recursive:true,force:true});}
});
