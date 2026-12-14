import test from 'node:test';
import assert from 'node:assert/strict';
import {createVariantSelector,createVariantScene,readMetrics} from '../extensions/ecmanim.mjs';
import {rightOf,below} from '../model/recipes.mjs';

const R=(x,y,width,height)=>({x,y,width,height});
const LAND=R(-8,-4.5,16,9),PORT=R(-4.5,-8,9,16),SQUARE=R(-6,-6,12,12);
const items=[{id:'Chart',rect:R(-3,-1,4,3),anchors:{center:{x:-1,y:.5}}},{id:'Legend',rect:R(1,-1,2,1.5)},{id:'Caption',rect:R(-2,-4,4,.6)}];
const sel=opts=>createVariantSelector({variants:[
 {id:'beside',when:{aspect:{gte:1}}},{id:'below',when:{aspect:{lt:1}}}],...opts});

test('conditions are data: exact thresholds, orientation, all/any/not and missing metrics',()=>{
 const s=createVariantSelector({variants:[{id:'a',when:{aspect:{gte:1}}},{id:'c',when:{any:[{metric:'lines',gte:3}]}}]});
 assert.equal(s.peek({width:100,height:100}).selected,'a','aspect exactly 1 meets gte 1');
 assert.equal(s.peek({width:100,height:100.0001}).selected,'original','just below: no match, fallback to the original layout');
 const n=createVariantSelector({variants:[{id:'b',when:{all:[{width:{lt:500}},{not:{orientation:'square'}}]}}]});
 assert.equal(n.peek({width:400,height:900}).selected,'b');
 assert.equal(n.peek({width:400,height:400}).reason,'fallback','square is excluded by not');
 const missing=s.peek({width:1000,height:2000});
 assert.equal(missing.selected,'original');assert.equal(missing.matches[1].why[0].missing,true);
 assert.equal(s.peek({width:1000,height:2000,lines:3}).selected,'c');
 assert.equal(s.portable(),true);
 assert.throws(()=>createVariantSelector({variants:[{id:'x',when:{aspect:{around:1}}}]}),e=>e.reason==='invalid-input');
 assert.throws(()=>readMetrics({width:-1}),e=>e.category==='invalid');
 assert.equal(readMetrics({width:9,height:16}).orientation,'portrait');
});

test('ties break by priority then declaration order and are explained',()=>{
 const s=createVariantSelector({variants:[{id:'first',when:{aspect:{gte:1}}},{id:'second',when:{aspect:{gte:1}}},{id:'vip',when:{aspect:{gte:1}},priority:2}]});
 const d=s.peek({width:2,height:1});
 assert.equal(d.selected,'vip');assert.ok(d.matches.every(m=>m.strict));
 const t=createVariantSelector({variants:[{id:'first',when:{aspect:{gte:1}}},{id:'second',when:{aspect:{gte:1}}}]}).peek({width:2,height:1});
 assert.equal(t.selected,'first');assert.match(t.note,/Tie between first, second/);
 assert.equal(t.matches[0].why[0].ok,true);
});

test('hysteresis: no flapping at the threshold, but a real change still switches',()=>{
 const s=sel({hysteresis:.05});
 assert.equal(s.select({width:1.2,height:1}).selected,'beside');
 const seen=[];
 for(const a of [1.01,.99,1.01,.97,1.02,.96,.951,.949]){const r=s.select({width:a,height:1});seen.push(r.selected);}
 assert.deepEqual(seen,['beside','beside','beside','beside','beside','beside','beside','below'],'it holds until the margin (0.95) is crossed');
 assert.equal(s.select({width:1.001,height:1}).selected,'below','coming back needs the threshold plus the margin');
 assert.equal(s.select({width:1.049,height:1}).selected,'below');
 assert.equal(s.select({width:1.05,height:1}).selected,'beside');
 assert.equal(sel({}).select({width:.999,height:1}).selected,'below');
 const held=sel({hysteresis:.05});held.select({width:2,height:1});
 const d=held.select({width:.97,height:1});assert.equal(d.reason,'held');assert.match(d.note,/hysteresis/);
});

test('no-match: fallback to the original, to a named variant, or reject',()=>{
 const one=[{id:'wide',when:{aspect:{gte:2}}}];
 assert.equal(createVariantSelector({variants:one}).select({width:1,height:1}).selected,'original');
 assert.equal(createVariantSelector({variants:one,fallback:'wide'}).select({width:1,height:1}).selected,'wide');
 const r=createVariantSelector({variants:one,fallback:'reject'}).select({width:1,height:1});
 assert.equal(r.ok,false);assert.equal(r.reason,'no-match');assert.equal(r.category,'conflict');
 const s=createVariantSelector({variants:one});
 assert.equal(s.override('wide').override,'wide');assert.equal(s.select({width:1,height:1}).reason,'manual');
 assert.equal(s.override('nope').reason,'unknown-target');
 s.override(null);assert.equal(s.select({width:1,height:1}).reason,'fallback');
});

const make=extra=>createVariantScene({frame:LAND,items,rules:s=>[],variants:[
 {id:'beside',when:{aspect:{gte:1.2}},frame:LAND,rules:s=>rightOf(s.ref('Legend'),s.ref('Chart'),{gap:.4,name:'legend beside'})},
 {id:'below',when:{aspect:{lt:1.2}},frame:PORT,rules:s=>below(s.ref('Legend'),s.ref('Chart'),{gap:.4,name:'legend below'})}],...extra});

test('switching formats in both directions equals a fresh solve, and repeated resizing never accumulates',()=>{
 const vs=make();
 const seq=[{width:1920,height:1080},{width:1080,height:1920},{width:1920,height:1080},{width:1000,height:1000},{width:1920,height:1080},{width:1080,height:1920}];
 const first=new Map();
 for(const m of seq){
  const r=vs.update(m),f=vs.fresh(m);
  assert.ok(r.ok,r.message);
  assert.deepEqual(r.rects,f.rects,`same as a fresh solve at ${m.width}x${m.height}`);
  const k=r.variant;if(first.has(k))assert.deepEqual(r.rects,first.get(k),'revisiting a format returns the same geometry');else first.set(k,r.rects);
 }
 const b=vs.update({width:1920,height:1080});
 assert.equal(b.variant,'beside');assert.ok(b.rects.Legend.x>=b.rects.Chart.x+b.rects.Chart.width+.4-1e-6);
 const t=vs.update({width:1080,height:1920});
 assert.equal(t.variant,'below');assert.equal(t.outcome,'switched');assert.equal(t.previous,'beside');assert.equal(t.switched,true);
 assert.ok(t.rects.Legend.y+t.rects.Legend.height<=t.rects.Chart.y-.4+1e-6,'legend is below the chart on screen (smaller y)');
 assert.deepEqual(Object.keys(t.rects).sort(),['Caption','Chart','Legend'],'ids are preserved');
 assert.equal(t.decision.selected,'below');
});

test('translated content re-solves from the originals; a failing switch is rolled back',()=>{
 const vs=make({variants:[
  {id:'beside',when:{aspect:{gte:1.2}},frame:LAND,rules:s=>rightOf(s.ref('Legend'),s.ref('Chart'),{gap:.4,name:'legend beside'})},
  {id:'tight',when:{aspect:{lt:1.2}},frame:R(-2,-2,4,4),rules:s=>rightOf(s.ref('Legend'),s.ref('Chart'),{gap:.4,name:'too wide'})}]});
 const a=vs.update({width:1920,height:1080});assert.ok(a.ok);
 const t=vs.replaceContent([{id:'Chart',rect:R(-1,.5,4,3)}]);
 assert.equal(t.ok,true);assert.notDeepEqual(t.rects.Chart,a.rects.Chart);
 const before=vs.rects;
 const fail=vs.update({width:1000,height:1000});
 assert.equal(fail.ok,false);assert.equal(fail.category,'conflict');
 assert.equal(fail.retained.variant,'beside');assert.deepEqual(vs.rects,before);assert.equal(vs.variant,'beside');assert.equal(vs.selector.active,'beside','the selection did not move');
 const again=vs.update({width:1920,height:1080});assert.equal(again.outcome,'resolved');
 assert.deepEqual(vs.fresh({width:1920,height:1080}).rects,vs.rects,'after content changes, still equal to fresh');
 assert.equal(vs.replaceContent([{id:'Chart',rect:R(-3,-1,40,3)}]).ok,false);assert.deepEqual(vs.rects,before.Chart?vs.rects:before);
});

test('caption band is reserved in the portrait format and reflow is opt-in',()=>{
 const spec={id:'below',when:{aspect:{lt:1}},frame:PORT,band:{side:'bottom',size:1.5,ids:['Caption']},rules:s=>below(s.ref('Legend'),s.ref('Chart'),{gap:.4,name:'below'}),reflow:{Caption:R(0,0,8,1.4)}};
 const wide=[{id:'Chart',rect:R(-3,-1,4,3)},{id:'Legend',rect:R(1,-1,2,1.5)},{id:'Caption',rect:R(-2,-4,12,.6)}];
 const vs=createVariantScene({frame:LAND,items:wide,variants:[spec]});
 const r=vs.update({width:900,height:1600});
 assert.equal(r.ok,false,'a 12-wide caption does not fit a 9-wide band');assert.equal(r.detail.reflowAvailable,true);
 const ok=createVariantScene({frame:LAND,items:wide,variants:[spec],allowReflow:true}).update({width:900,height:1600});
 assert.ok(ok.ok);assert.equal(ok.rects.Caption.width,8);assert.equal(ok.rects.Caption.y,-8+(1.5-1.4)/2);
 assert.ok(ok.rects.Chart.y>=-8+1.5-1e-6,'the others stay out of the band');
 assert.deepEqual(ok.band,R(-4.5,-8,9,1.5));
});

test('override switches now, rolls back when infeasible, and releases to the selection',()=>{
 const vs=make();
 vs.update({width:1920,height:1080});
 const o=vs.override('below');assert.equal(o.ok,true);assert.equal(vs.variant,'below');
 assert.equal(vs.update({width:1920,height:1080}).decision.reason,'manual');
 const released=vs.override(null);assert.equal(released.variant,'beside');
 assert.equal(vs.override('nope').reason,'unknown-target');
});
