import test from 'node:test';
import assert from 'node:assert/strict';
import {createScene} from '../extensions/ecmanim.mjs';
import {above,rightOf} from '../model/recipes.mjs';

const FRAME={x:-7.111,y:-4,width:14.222,height:8};
const near=(a,b,e=1e-6)=>assert.ok(Math.abs(a-b)<=e,`${a} != ${b}`);
const ok=rect=>({ok:true,rect});
// Pinned synthetic text measurements in ecmanim's shape: world Y-up numbers, nullable metrics, per-metric quality.
const latin=(x,y,size)=>({ // one line; baseline sits 0.25*size above the rect bottom
 id:'Text#'+size,rect:{x,y,width:3,height:size},
 text:{lines:[{baseline:y+.25*size,layout:ok({x,y,width:3,height:size}),ink:ok({x:x+.1,y:y+.2*size,width:2.7,height:.7*size})}],
  capHeight:.7*size,xHeight:.5*size,layout:ok({x,y,width:3,height:size}),ink:ok({x:x+.1,y:y+.2*size,width:2.7,height:.7*size}),
  quality:{layout:'measured',baselines:'measured',verticalMetrics:'measured',capHeight:'measured',ink:'measured'},provisional:false}});
const formula=(x,y)=>({id:'MathTex#9',rect:{x,y,width:2,height:1},
 text:{lines:[{baseline:null,layout:ok({x,y,width:2,height:1}),ink:ok({x,y,width:2,height:1})}],capHeight:null,xHeight:null,layout:ok({x,y,width:2,height:1}),ink:ok({x,y,width:2,height:1}),
  quality:{layout:'measured',baselines:'unavailable',verticalMetrics:'unavailable',capHeight:'unavailable',ink:'measured'},provisional:true}});
const code=(x,y)=>({id:'Code#4',rect:{x,y,width:4,height:1.5},
 text:{lines:[{baseline:y+1.05,layout:ok({x,y:y+.8,width:4,height:.7}),ink:ok({x,y:y+.9,width:3.5,height:.5})},{baseline:y+.3,layout:ok({x,y,width:4,height:.7}),ink:ok({x,y:y+.2,width:3,height:.5})}],
  capHeight:.4,xHeight:0,layout:ok({x,y,width:4,height:1.5}),ink:ok({x,y:y+.2,width:3.5,height:1.2}),
  quality:{layout:'measured',baselines:'measured',verticalMetrics:'measured',capHeight:'measured',ink:'measured'},provisional:false}});
const baselineOf=(rects,id,m)=>rects[id].y+(m.text.lines[0].baseline-m.rect.y);

test('first baselines of mixed fonts align and the offsets are immutable measured inputs',()=>{
 const a=latin(-5,2,1),b=latin(0,-2,2),c=formula(4,0);
 const scene=createScene({frame:FRAME,items:[a,b]});
 const refs=scene.align([[a.id,'firstBaseline'],[b.id,'firstBaseline']]);
 assert.ok(refs.ok);assert.equal(refs.axis,'y');
 const out=scene.add(refs.rules);assert.ok(out.ok,out.message);
 near(baselineOf(out.rects,a.id,a),baselineOf(out.rects,b.id,b));
 const anchor=scene.anchor(a.id,'firstBaseline');
 assert.equal(anchor.kind,'measured');assert.equal(anchor.exact,true);near(anchor.offset,.75);
 assert.ok(Object.isFrozen(scene.measured)===false);
 assert.equal(scene.anchor(c.id,'firstBaseline').reason,'unknown-target');
});

test('last baselines of multi-line text and cap and x height anchors',()=>{
 const c=code(-3,0),t=latin(1,-1,2);
 const scene=createScene({frame:FRAME,items:[c,t]});
 const last=scene.anchor(c.id,'lastBaseline');near(last.offset,1.5-.3);
 const out=scene.add(scene.align([[c.id,'lastBaseline'],[t.id,'firstBaseline']]).rules);
 assert.ok(out.ok);near(out.rects[c.id].y+.3,out.rects[t.id].y+.5);
 const fresh=createScene({frame:FRAME,items:[code(-3,0),latin(1,-1,2)]});
 const cap=fresh.align([[c.id,'capHeightTop'],[t.id,'capHeightTop']]);
 assert.ok(cap.ok);
 const sim=fresh.simulate(s=>s.add(cap.rules));assert.ok(sim.ok,sim.message);
 const rects=sim.rects;
 near(rects[c.id].y+1.05+.4,rects[t.id].y+.5+1.4);
});

test('missing metrics are distinguished from zero',()=>{
 const f=formula(0,0),c=code(-3,0);
 const scene=createScene({frame:FRAME,items:[f,c]});
 for(const name of ['firstBaseline','capHeightTop','xHeightTop']){
  const r=scene.anchor(f.id,name);
  assert.equal(r.ok,false);assert.equal(r.reason,'metric-unavailable');assert.equal(r.category,'missing');assert.equal(r.detail.id,f.id);
 }
 const zero=scene.anchor(c.id,'xHeightTop');
 assert.equal(zero.ok,true);near(zero.offset,1.5-1.05);
 const bad=scene.align([[f.id,'firstBaseline'],[c.id,'firstBaseline']]);
 assert.equal(bad.ok,false);assert.equal(bad.reason,'metric-unavailable');
 assert.equal(scene.anchor(f.id,'inkTop').ok,true,'the ink box of a formula is available');
 assert.equal(scene.anchor(f.id,'nope').reason,'unknown-anchor');
 assert.equal(scene.anchor('ghost','inkTop').reason,'unknown-target');
 assert.equal(createScene({frame:FRAME,items:[{id:'x',rect:{x:0,y:0,width:1,height:1},text:{lines:[],capHeight:'1'}}]}).anchor('x','capHeightTop').ok,false);
});

test('estimated metrics are reported as provisional, not exact',()=>{
 const t=latin(0,0,1);t.text.quality.baselines='estimated';t.text.provisional=true;
 const scene=createScene({frame:FRAME,items:[t]});
 const a=scene.anchor(t.id,'firstBaseline');
 assert.equal(a.ok,true);assert.equal(a.exact,false);assert.equal(a.provisional,true);assert.equal(a.quality,'estimated');
});

test('optical alignment uses ink edges and reports fallbacks',()=>{
 const a=latin(-5,2,1),b=latin(0,-2,2);b.id='Text#b';
 const noInk={id:'icon',rect:{x:3,y:0,width:1,height:1}};
 const scene=createScene({frame:FRAME,items:[a,b,noInk]});
 const layoutOnly=scene.simulate(s=>s.add(s.align([[a.id,'edge:left'],[b.id,'edge:left']]).rules)).rects;
 near(layoutOnly[a.id].x,layoutOnly[b.id].x);
 const optical=scene.align([[a.id,'edge:left'],[b.id,'edge:left'],['icon','edge:left']],{optical:true});
 assert.ok(optical.ok);assert.deepEqual(optical.fallback.map(f=>f.id),['icon']);
 const rects=scene.simulate(s=>s.add(optical.rules)).rects;
 near(rects[a.id].x+.1,rects[b.id].x+.1);near(rects[a.id].x+.1,rects.icon.x);
 const strict=scene.align([[a.id,'edge:left'],['icon','edge:left']],{optical:'strict'});
 assert.equal(strict.reason,'metric-unavailable');
 assert.equal(scene.align([[a.id,'edge:left']]).reason,'invalid-input');
 assert.equal(scene.align([[a.id,'edge:left'],[b.id,'edge:top']]).reason,'invalid-input');
});

test('sampled arrow and path anchors are fixed offsets; reversed paths swap start and end; releasing restores freedom',()=>{
 const arrow=(id,start,end,x)=>({id,rect:{x,y:-1,width:3,height:2},anchors:{start,end,centroid:{x:x+1.5,y:0}}});
 const fwd=arrow('arrow',{x:0,y:-1},{x:3,y:1},0),rev=arrow('rev',{x:7,y:1},{x:4,y:-1},4);
 const label={id:'label',rect:{x:-5,y:3,width:2,height:1}};
 const scene=createScene({frame:FRAME,items:[fwd,rev,label]});
 const info=scene.anchor('arrow','end');
 assert.equal(info.kind,'sampled');assert.equal(info.exact,false);assert.match(info.note,/re-measure/);
 near(info.offsetX,3);near(info.offsetY,0);
 const bind=scene.attach(['label','bottom-left'],['arrow','end']);
 assert.ok(bind.ok);assert.equal(bind.sampled,true);
 const out=scene.add(bind.rules);assert.ok(out.ok,out.message);
 near(out.rects.label.x,out.rects.arrow.x+3);near(out.rects.label.y,out.rects.arrow.y+2);
 const rebound=scene.replace(out.handle,scene.attach(['label','bottom-left'],['rev','end'],{dx:.5}).rules);
 assert.ok(rebound.ok);near(rebound.rects.label.x,rebound.rects.rev.x+.5);near(rebound.rects.label.y,rebound.rects.rev.y);
 near(scene.anchor('rev','end').offsetX,0);near(scene.anchor('rev','end').offsetY,2);
 assert.ok(scene.remove(rebound.handle).ok);
 const free=scene.edit('label',{x:-6,y:3});assert.ok(free.ok);near(free.rects.label.x,-6);
 const centroid=scene.attach(['label','center'],['arrow','centroid'],{axis:'x'});
 assert.ok(centroid.ok);assert.equal(centroid.rules.length,1);
 assert.equal(scene.attach(['label','center'],['arrow','edge:bottom']).reason,'invalid-input');
 assert.equal(scene.attach(['label','center'],['arrow','ghost']).reason,'unknown-anchor');
});

test('anchors survive a moving parent group: translating every measurement keeps relative geometry',()=>{
 const build=shift=>createScene({frame:{...FRAME,x:FRAME.x,y:FRAME.y},items:[
  {id:'bar',rect:{x:-2+shift,y:-1,width:4,height:2},anchors:{end:{x:2+shift,y:1}}},{id:'tag',rect:{x:-5+shift,y:2,width:2,height:1}}]});
 const rel=shift=>{const s=build(shift),out=s.add(s.attach(['tag','bottom-left'],['bar','end']).rules);assert.ok(out.ok);return [out.rects.tag.x-out.rects.bar.x,out.rects.tag.y-out.rects.bar.y];};
 const [a,b]=[rel(0),rel(1.5)];near(a[0],b[0]);near(a[1],b[1]);
});

test('direct recipes compose with measured anchors in one atomic group',()=>{
 const a=latin(-5,2,1),b=latin(0,-2,2);
 const scene=createScene({frame:FRAME,items:[a,b]});
 const before=scene.rects;
 const out=scene.add(above(scene.ref(a.id),scene.ref(b.id),{gap:.3}),scene.align([[a.id,'edge:left'],[b.id,'edge:left']]).rules);
 assert.ok(out.ok);
 const clash=scene.add(rightOf(scene.ref(a.id),scene.ref(b.id),{gap:.5}));
 assert.equal(clash.ok,false);
 assert.deepEqual(scene.rects,out.rects);assert.notDeepEqual(before,out.rects);
});

test('numerical counters re-measured at a new width keep their right edge; inline icons use rectangle and sampled anchors',()=>{
 const counter=(text,width)=>({id:'Counter#7',rect:{x:3-width,y:2,width,height:.6},text:{lines:[{baseline:2.15,layout:ok({x:3-width,y:2,width,height:.6}),ink:ok({x:3-width+.05,y:2.1,width:width-.1,height:.4})}],capHeight:.4,xHeight:.3,quality:{baselines:'measured',capHeight:'measured',verticalMetrics:'measured',layout:'measured',ink:'measured'}}});
 const icon={id:'Icon#8',rect:{x:-1,y:2,width:.6,height:.6},anchors:{center:{x:-.7,y:2.3}}};
 const scene=createScene({frame:FRAME,items:[counter('9',.5),icon]});
 const bind=(s)=>s.add(s.align([['Counter#7','edge:right'],['Icon#8','edge:right']]).rules,s.align([['Counter#7','firstBaseline'],['Icon#8','edge:bottom']]).rules);
 assert.ok(bind(scene).ok);
 const fresh=createScene({frame:FRAME,items:[counter('10',1.1),icon]});
 const out=bind(fresh);
 assert.ok(out.ok,out.message);
 near(out.rects['Counter#7'].x+out.rects['Counter#7'].width,out.rects['Icon#8'].x+out.rects['Icon#8'].width);
 near(out.rects['Counter#7'].width,1.1);
 assert.equal(fresh.anchor('Icon#8','firstBaseline').reason,'metric-unavailable','an icon has no baseline');
 assert.equal(fresh.anchor('Icon#8','center').kind,'rect','a sampled duplicate of a rectangle point is ignored');
});
