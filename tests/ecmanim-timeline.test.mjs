import test from 'node:test';
import assert from 'node:assert/strict';
import {createTrack,createTimeline,easings} from '../extensions/ecmanim.mjs';
import {equal,atMost} from '../model/index.mjs';

const near=(a,b,e=1e-9)=>{if(typeof e==='string')e=1e-9;assert.ok(Math.abs(a-b)<=e,`${a} != ${b}`);};
const R=(x,y,width,height)=>({x,y,width,height});
const FRAME=R(-7,-4,14,8);

test('tracks: easing, endpoints, hold, step, and explicit timestamps in any order',()=>{
 const t=createTrack([{t:0,value:0,easing:'easeIn'},{t:2,value:4,easing:'hold'},{t:4,value:10,easing:'step'},{t:6,value:20}]);
 near(t.value(0),0);near(t.value(1),1);near(t.value(2),4);
 near(t.value(3),4,'hold keeps its own value until the next keyframe');
 near(t.value(4),10);near(t.value(5),20,'step takes the next value as soon as it starts');near(t.value(6),20);
 near(t.value(-5),0);near(t.value(99),20);
 assert.equal(t.sample(99).clamped,true);
 const times=[3,0,5.5,1,3,6,2];
 assert.deepEqual(t.values(times),times.map(x=>t.value(x)),'pure: any order, repeated times');
 assert.deepEqual(t.values([...times].reverse()),t.values(times).reverse());
 const strict=createTrack([{t:0,value:0},{t:1,value:1}],{extrapolate:'reject'});
 assert.throws(()=>strict.value(2),e=>e.reason==='domain'&&e instanceof RangeError);
 assert.equal(strict.sample(2).ok,false);
 assert.throws(()=>createTrack([{t:1,value:0},{t:0,value:1}]),e=>e.reason==='invalid-input');
 assert.throws(()=>createTrack([]),e=>e.category==='invalid');
 assert.throws(()=>createTrack([{t:0,value:0,easing:'wobble'}]),e=>e.reason==='invalid-input');
});

test('repeated times are jumps with a left and right limit; a single keyframe and zero duration are constants',()=>{
 const t=createTrack([{t:0,value:0},{t:1,value:1},{t:1,value:5},{t:2,value:6}]);
 near(t.value(1),5);near(t.value(1,{side:'right'}),5);near(t.value(1,{side:'left'}),1);
 near(t.value(.999999),.999999,1e-6);near(t.value(1.000001),5,1e-5);
 assert.equal(t.sample(1).jump,true);
 const held=createTrack([{t:0,value:0,easing:'hold'},{t:1,value:3},{t:1,value:7}]);
 near(held.value(1,{side:'left'}),0,'the left limit of a held segment is the held value');
 const one=createTrack([{t:3,value:9}]);near(one.value(0),9);near(one.value(3),9);near(one.value(10),9);assert.equal(one.duration,0);
 const zero=createTrack([{t:2,value:1},{t:2,value:4}]);near(zero.value(2),4);near(zero.value(2,{side:'left'}),1);near(zero.value(1),1);near(zero.value(3),4);
 assert.throws(()=>createTrack([{t:0,value:0},{t:0,value:1},{t:0,value:2}]),e=>/at most two/i.test(e.message));
});

test('inverse interpolation: unique for monotone easings, every solution for non-monotone ones, intervals for holds',()=>{
 const lin=createTrack([{t:0,value:0},{t:4,value:8}]);
 const a=lin.inverse(2);near(a.times[0],1,1e-9);assert.equal(a.ambiguous,false);
 const back=createTrack([{t:0,value:0,easing:'backOut'},{t:1,value:1}]);
 const b=back.inverse(1.05);
 assert.ok(b.times.length>=1);assert.equal(b.ambiguous,true,'backOut overshoots so the value can be reached on the way up and the way down');
 assert.ok(b.times.length===2);for(const x of b.times)near(back.value(x),1.05,1e-9);
 assert.match(b.note,/non-monotone/);
 const flat=createTrack([{t:0,value:3,easing:'hold'},{t:2,value:3},{t:2,value:5},{t:4,value:5}]);
 const f=flat.inverse(3);assert.deepEqual(f.intervals[0],[0,2]);
 assert.equal(flat.inverse(3.5).times.length,0,'a jump skips the value');
 assert.equal(lin.inverse(Infinity).reason,'invalid-input');
});

test('reversing a track is exactly the track read backward',()=>{
 const t=createTrack([{t:1,value:0,easing:'easeIn'},{t:3,value:4,easing:'hold'},{t:5,value:9,easing:'step'},{t:6,value:2}]);
 const r=t.reverse();
 assert.equal(r.start,t.start);assert.equal(r.end,t.end);
 for(const x of [1,1.5,2,2.9,3,4,4.5,5,5.5,6]){
  const fwd=t.value(x),back=r.value(t.start+t.end-x);
  if([3,5].includes(x))continue; // hold/step switch exactly at their keyframes; the open side differs by definition
  near(back,fwd,1e-9);
 }
 const smooth=createTrack([{t:0,value:0,easing:'easeInOut'},{t:2,value:3,easing:'easeOut'},{t:5,value:-1}]);
 for(let i=0;i<=20;i++){const x=i/4;near(smooth.reverse().value(5-x),smooth.value(x),1e-9);}
 assert.equal(t.toJSON().version,1);assert.equal(createTrack([{t:0,value:0,easing:p=>p},{t:1,value:1}]).toJSON().portable,false);
 assert.ok(Object.keys(easings).includes('backOut'));
});

const items=[{id:'A',rect:R(-5,-1,2,1)},{id:'B',rect:R(2,-1,2,1)}];
const beside=(s,{params})=>equal(s.ref('B').left,s.ref('A').right.plus(params.gap),{name:'beside'});
const below=(s,{params})=>equal(s.ref('B').top,s.ref('A').bottom.plus(params.gap),{name:'below'});

test('animating a gap: interpolated positions equal a solve at every sample (affine)',()=>{
 const tl=createTimeline({frame:FRAME,items,parameters:{gap:createTrack([{t:0,value:.2},{t:2,value:1.6}])},arrangements:{beside},schedule:[{at:0,arrangement:'beside'}]});
 const c=tl.compare(0,2,{samples:10});
 assert.equal(c.ok,true);assert.equal(c.exact,true);near(c.max,0,1e-6);
 const mid=tl.evaluate(1);near(mid.rects.B.x-(mid.rects.A.x+2),.9,1e-6);
 // with an eased gap, time-fraction interpolation is only approximate, but interpolating by the parameter's own progress is exact
 const eased=createTimeline({frame:FRAME,items,parameters:{gap:createTrack([{t:0,value:.2,easing:'easeInOut'},{t:2,value:1.6}])},arrangements:{beside},schedule:[{at:0,arrangement:'beside'}]});
 assert.equal(eased.compare(0,2,{samples:10}).exact,false);
 assert.equal(eased.compare(0,2,{samples:10,by:'gap'}).exact,true);
 assert.equal(eased.interpolate(0,2,1,{by:'nope'}).reason,'unknown-target');
});

test('switching arrangements: a jump without a transition, no jump with one, and the original is never mutated',()=>{
 const frozen=Object.freeze(items.map(i=>Object.freeze({...i,rect:Object.freeze({...i.rect})})));
 const make=transition=>createTimeline({frame:FRAME,items:frozen,parameters:{gap:.5},arrangements:{beside,below},schedule:[{at:0,arrangement:'beside'},{at:2,arrangement:'below',...(transition?{transition}:{})}]});
 const hard=make(),soft=make({duration:1,easing:'easeInOut'});
 assert.equal(hard.jumpAt(2).continuous,false);assert.ok(hard.jumpAt(2).jump>1);
 for(const t of [1,2,2.5,3])assert.equal(soft.jumpAt(t).continuous,true,`no jump at ${t}`);
 assert.equal(soft.evaluate(1.99).arrangement,'beside');assert.equal(soft.evaluate(1.99).blend,null);
 const half=soft.evaluate(2.5);assert.equal(half.from,'beside');assert.equal(half.arrangement,'below');near(half.blend,.5);
 const a=soft.evaluate(2),b=soft.evaluate(3.5),endState=make().evaluate(3.5);
 for(const id of ['A','B'])for(const k of ['x','y'])near(a.rects[id][k],soft.evaluate(1.9999999).rects[id][k],1e-4);
 assert.deepEqual(b.rects,endState.rects,'after the transition the blend equals the target arrangement');
 assert.deepEqual(frozen[0].rect,R(-5,-1,2,1));
 assert.equal(soft.evaluate(-1).arrangement,null,'before the first entry the original layout is used');
 assert.throws(()=>createTimeline({frame:FRAME,items,schedule:[{at:0,arrangement:'nope'}]}),e=>e.reason==='unknown-target');
 assert.throws(()=>createTimeline({frame:FRAME,items,arrangements:{beside},schedule:[{at:0,arrangement:'beside',transition:{duration:1,easing:'hold'}}]}),e=>e.reason==='invalid-input');
});

test('repeated arbitrary seeks, forward against reverse, freeze and cancellation',async()=>{
 const tl=createTimeline({frame:FRAME,items,parameters:{gap:createTrack([{t:0,value:.2},{t:4,value:2}])},arrangements:{beside,below},schedule:[{at:0,arrangement:'beside'},{at:2,arrangement:'below',transition:{duration:1}}]});
 const times=[0,.5,1,1.5,2,2.25,2.5,2.75,3,3.5,4];
 const fwd=tl.sample(times).samples,back=tl.sample([...times].reverse()).samples.reverse();
 assert.deepEqual(fwd,back,'forward and reverse evaluation agree');
 const shuffled=[3.5,0,2.5,4,1,2.25,0,3,2,3.5];
 const first=tl.sample(shuffled).samples;
 for(let round=0;round<3;round++)assert.deepEqual(tl.sample(shuffled).samples,first,'repeated arbitrary seeks are identical');
 const frozen=tl.evaluate(3.5,{freezeParameters:1});
 near(frozen.parameters.gap,.2+1*(1.8/4),1e-9);
 assert.notDeepEqual(frozen.rects,tl.evaluate(3.5).rects);
 assert.deepEqual(tl.evaluate(3.5).rects,tl.evaluate(3.5,{freezeParameters:undefined}).rects,'thaw: omit the freeze');
 const ctl=new AbortController();ctl.abort();
 const cancelled=tl.sample(times,{signal:ctl.signal});
 assert.equal(cancelled.ok,false);assert.equal(cancelled.reason,'cancelled');assert.equal(cancelled.samples.length,0);
 assert.equal(tl.sample([0,NaN]).reason,'invalid-input');
});

test('non-affine parameters: a limit or a switch makes interpolation an approximation, and says so',()=>{
 // B wants to sit at x = param, but the safe frame stops it at the right edge: the solution saturates
 const soft=(s,{params})=>[equal(s.ref('B').left,params.x,{strength:'medium',name:'wants'}),atMost(s.ref('B').right,14,{name:'edge'})];
 const tl=createTimeline({frame:FRAME,items,parameters:{x:createTrack([{t:0,value:2},{t:2,value:30}])},arrangements:{soft},schedule:[{at:0,arrangement:'soft'}]});
 const c=tl.compare(0,2,{samples:8});
 assert.equal(c.ok,true);assert.equal(c.exact,false);assert.ok(c.max>1);assert.match(c.note,/not affine/);
 const early=tl.compare(0,.4,{samples:4});assert.equal(early.exact,true,'before the limit bites the span is still affine');
 const sw=createTimeline({frame:FRAME,items,parameters:{gap:.5},arrangements:{beside,below},schedule:[{at:0,arrangement:'beside'},{at:1,arrangement:'below'}]});
 assert.equal(sw.compare(0,2,{samples:4}).exact,false,'an arrangement change inside the span is not interpolable');
 const infeasible=createTimeline({frame:FRAME,items,parameters:{gap:100},arrangements:{beside},schedule:[{at:0,arrangement:'beside'}]}).evaluate(0);
 assert.equal(infeasible.ok,false);assert.equal(infeasible.reason,'infeasible');assert.equal(infeasible.detail.arrangement,'beside');
});
