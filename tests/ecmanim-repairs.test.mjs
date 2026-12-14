import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createComposition} from '../extensions/ecmanim.mjs';

const FRAME={x:-7,y:-4,width:14,height:8};
const R=(x,y,width,height)=>({x,y,width,height});
const fixture=()=>JSON.parse(readFileSync(new URL('./fixtures/ecmanim-repairs.json',import.meta.url),'utf8'));

test('an impossible title width is explained with requested and available sizes, and no repair is invented',()=>{
 const comp=createComposition({frame:FRAME,items:[{id:'Title',rect:R(-9,2,18,1)},{id:'Sub',rect:R(-1,0,2,1)}]});
 const r=comp.explain();
 assert.equal(r.ok,false);assert.equal(r.reason,'infeasible');assert.equal(r.category,'conflict');
 assert.deepEqual(r.dimensions.Title,{requested:{width:18,height:1},available:{width:14,height:8}});
 assert.deepEqual(r.violations[0],{kind:'size-exceeds-safe',ids:['Title'],axis:'width',requested:18,available:14});
 assert.match(r.lines[0],/18/);assert.deepEqual(r.unsupported,['contrast','hidden-ink','arbitrary-occlusion']);
 const s=comp.suggest();
 assert.equal(s.candidates.length,0);assert.match(s.note,/No repair/);
});

test('height overflow after wrapping: the wrapped form is an approved-reflow repair, blocked until approved',()=>{
 const items=[{id:'Title',rect:R(-3,-3,6,1)},{id:'Body',rect:R(-3,-1,6,9)}];
 const wrap=[{id:'Body',name:'wrapped',rect:R(-3,-1,6,5),policy:'reflow'}];
 const comp=createComposition({frame:FRAME,items,repairs:{wrap}});
 assert.equal(comp.inspect().violations[0].axis,'height');
 let s=comp.suggest();
 assert.equal(s.candidates[0].blocked,'not-approved');assert.equal(s.candidates[0].available,false);assert.equal(s.candidates[0].preview,undefined);
 assert.equal(comp.accept(s.candidates[0]).reason,'not-approved');
 const approved=createComposition({frame:FRAME,items,repairs:{wrap,approve:['reflow']}});
 s=approved.suggest();
 assert.equal(s.candidates[0].kind,'wrap');assert.equal(s.candidates[0].resolves,true);assert.equal(s.candidates[0].reversible,true);
 assert.equal(approved.inspect().ok,false,'suggest never applies');
 const done=approved.accept(s.candidates[0]);
 assert.equal(done.ok,true);assert.equal(done.inspection.ok,true);
 assert.equal(approved.restore().ok,true);assert.equal(approved.inspect().ok,false,'restore returns the original');
});

test('an unlocked alternative is ranked before dropping, and the authored fixture round-trips',()=>{
 const data=fixture(),comp=createComposition(data);
 const now=comp.explain();
 assert.equal(now.ok,false);assert.deepEqual([...now.limiting].sort(),['chart-below-title','title-pin']);
 assert.deepEqual(comp.rulesFor('Title').rules.map(r=>r.name),['title-pin','chart-below-title']);
 assert.equal(comp.rulesFor({id:'Title'}).ok,true);
 const s=comp.suggest();
 assert.equal(s.candidates[0].kind,'shrink-gap','the cheapest resolving repair is first');
 for(const c of s.candidates){if(c.available)assert.equal(c.preview.ok,true);assert.equal(c.reversible,true);}
 assert.ok(s.candidates.some(c=>c.id==='relax:title-pin/unlock-y'),'the authored unlock is offered');
 assert.deepEqual(createComposition(comp.toJSON()).toJSON(),comp.toJSON(),'authored data round-trips');
 const json=comp.toJSON();assert.ok(json.entries.every(e=>e.spec),'every entry in the fixture is portable');
});

test('locked pins are never relaxed; widening and wrapping respect policy',()=>{
 const data=fixture();data.entries[0].locked=true;data.entries[0].relax=[];
 const comp=createComposition(data),s=comp.suggest();
 assert.ok(!s.candidates.some(c=>c.id.includes('title-pin')),'a locked pin is not offered for relaxation');
 assert.ok(s.candidates.some(c=>c.kind==='shrink-gap'));
});

test('accepting is atomic: a stale candidate is refused, remeasure invalidates suggestions, repeats are detected, restore is exact',()=>{
 const comp=createComposition(fixture()),s=comp.suggest(),first=s.candidates[0];
 const before=comp.toJSON();
 comp.remeasure([{id:'Note',rect:R(4,-3.4,2,0.6)}]);
 const stale=comp.accept(first);
 assert.equal(stale.ok,false);assert.equal(stale.reason,'stale-candidate');assert.equal(stale.category,'missing');
 assert.notDeepEqual(comp.toJSON(),before);
 assert.equal(comp.accept({id:'nope',base:comp.revision}).reason,'unknown-candidate');
 const again=comp.suggest(),ok=comp.accept(again.candidates[0]);
 assert.equal(ok.ok,true);assert.equal(ok.inspection.ok,true);
 assert.ok(comp.accepted.rects.Title);
 assert.equal(comp.restore().ok,true);assert.equal(comp.inspect().ok,false);
 // after restoring, the same repair may be taken again; going back to a state this chain already visited is a repeat
 const re=comp.suggest();assert.equal(comp.accept(re.candidates[0]).ok,true);
 const spec=fixture().entries[1];
 comp.define(spec.name,spec.spec,{role:spec.role,minGap:spec.minGap});
 const loop=comp.suggest(),shrink=loop.candidates.find(c=>c.kind==='shrink-gap'),again2=comp.accept(shrink);
 assert.equal(again2.ok,false);assert.equal(again2.reason,'repeated-state');assert.equal(again2.category,'conflict');
});

test('reject hides a candidate; deliberate overlap and scoped ignore are authored exceptions independent of solving',()=>{
 const items=[{id:'A',rect:R(-1,-1,3,2)},{id:'B',rect:R(0,-1,3,2)}];
 const comp=createComposition({frame:FRAME,items});
 const r=comp.inspect();
 assert.equal(r.ok,true);assert.deepEqual(r.violations,[{kind:'overlap',ids:['A','B']}]);
 comp.allowOverlap('A','B');
 const allowed=comp.inspect();
 assert.deepEqual(allowed.violations,[]);assert.deepEqual(allowed.allowedOverlaps,[{kind:'overlap',ids:['A','B']}]);
 const other=createComposition({frame:FRAME,items});
 other.ignore({kind:'overlap',ids:['A','B']});
 const i=other.inspect();assert.deepEqual(i.violations,[]);assert.deepEqual(i.ignored,[{kind:'overlap',ids:['A','B']}]);
 assert.equal(other.unignore({kind:'overlap',ids:['A','B']}).ok,true);assert.equal(other.inspect().violations.length,1);
 // translation separates them and keeps the rules
 const t=other.suggest();
 assert.equal(t.candidates[0].kind,'translate');assert.equal(t.candidates[0].preview.violations.length,0);
 assert.equal(other.reject(t.candidates[0]).ok,true);
 assert.ok(!other.suggest().candidates.some(c=>c.id===t.candidates[0].id));
});

test('drop a label is the last resort, and the budget is bounded',()=>{
 const items=[{id:'T',rect:R(-3,2,6,1)},{id:'L',rect:R(-3,2,6,1)}];
 const comp=createComposition({frame:R(0,0,6,3.5),items:[{id:'A',rect:R(0,0,6,2)},{id:'L',rect:R(0,0,6,2)}],entries:[{name:'a-pin',spec:{kind:'pin',id:'A',at:{x:0,y:0}},locked:true},{name:'l-pin',spec:{kind:'pin',id:'L',at:{x:0,y:0}},locked:true}],repairs:{drop:['L']}});
 void items;
 const s=comp.suggest();
 assert.equal(s.candidates.at(-1).kind,'drop');assert.equal(s.candidates.at(-1).resolves,true);
 assert.equal(comp.suggest({maxSolves:0}).budget.stopped,true);
});
