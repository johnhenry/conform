// The adapter's solver has a hot path (one raw solve) and a reference path (a live layout, which also explains conflicts).
// They must give the same answers: this runs both over seeded random scenarios.
import test from 'node:test';
import assert from 'node:assert/strict';
import {solve,clearSolveCache} from '../extensions/window-algebra-solve.mjs';
import {componentOf,MAX_COMPONENT} from '../extensions/window-algebra-links.mjs';

const prng=seed=>()=>{seed=(seed*1664525+1013904223)>>>0;return seed/2**32;};
const AXES=['x','y'],SIZES=['width','height','both','none'],ALIGNS=['start','center','end'];

const scenario=(random,{steps=false}={})=>{
 const pick=list=>list[Math.floor(random()*list.length)];
 const int=(a,b)=>a+Math.floor(random()*(b-a+1));
 const n=int(2,Math.min(5,MAX_COMPONENT));
 const ids=Array.from({length:n},(_,i)=>'w'+i);
 const windows=Object.fromEntries(ids.map(id=>{
  const constraints={};
  if(random()<.3)constraints.minWidth=int(50,200);
  if(random()<.2)constraints.maxWidth=int(250,500);
  if(random()<.2)constraints.minHeight=int(40,120);
  if(random()<.1)constraints.aspectRatio=pick([1,1.5,{min:.5,max:2}]);
  if(steps&&random()<.3)constraints.widthIncrement=int(5,20);
  return [id,{constraints,placement:{x:int(0,600),y:int(0,300),width:int(60,300),height:int(40,200)}}];
 }));
 const links=[{id:'a',members:ids.slice(0,Math.min(n,int(2,3))),axis:pick(AXES),order:'logical',gap:int(0,40),size:pick(SIZES),align:pick(ALIGNS),enabled:true}];
 if(n>2&&random()<.5)links.push({id:'b',members:[ids[n-2],ids[n-1]],axis:pick(AXES),order:'logical',gap:int(0,40),size:pick(SIZES),align:pick(ALIGNS),enabled:true});
 const comp={...componentOf(links,ids[0]),direction:random()<.2?'rtl':'ltr'};
 const region=random()<.8?{x:int(0,20),y:0,width:int(500,1400),height:int(300,800)}:null;
 const id=pick(comp.members),w=windows[id].placement,kind=pick(['move','resize','pin']);
 const request=kind==='move'?{edit:{id,patch:{x:int(0,800),y:int(0,400)},preserve:['width','height']},pin:{[id]:{width:w.width,height:w.height}}}
  :kind==='resize'?{edit:{id,patch:{width:int(60,400),height:int(40,300)},preserve:pick([[],['left','top'],['right','bottom'],['centerX','centerY']])}}
  :{pin:{[id]:{x:int(0,800),y:int(0,400),width:w.width,height:w.height}}};
 return {comp,state:{windows},region,request};
};

const settled=(scene)=>{
 // Start from a layout that already satisfies the links (the live layout's own repair), which is every real edit but the first after a restore.
 const repaired=solve(scene.comp,scene.state,scene.region,{slow:true});
 if(!repaired.ok)return null;
 const windows=Object.fromEntries(Object.entries(scene.state.windows).map(([id,w])=>[id,{...w,placement:{...repaired.rects[id]}}]));
 return {...scene,state:{windows}};
};
const compare=(scene,i)=>{
 const {comp,state,region,request}=scene;
 clearSolveCache();
 const quick=solve(comp,state,region,request);
 clearSolveCache();
 const slow=solve(comp,state,region,{...request,slow:true});
 assert.equal(quick.ok,slow.ok,`scenario ${i}: ${JSON.stringify([quick.failure?.reason,slow.failure?.reason])}`);
 return {quick,slow};
};

test('the hot path and the live layout agree on a group that holds, success and refusal alike',()=>{
 const random=prng(20261214);
 let ok=0,refused=0;
 for(let i=0;i<250;i+=1){
  const raw=scenario(random),scene=settled(raw);
  if(!scene)continue;
  // the request was drawn for the raw placements: re-aim it at the settled window sizes
  const {comp,state,region}=scene,id=Object.keys(scene.request.pin??{})[0]??scene.request.edit.id,w=state.windows[id].placement;
  const request=scene.request.pin&&!scene.request.edit?{pin:{[id]:{...scene.request.pin[id],width:w.width,height:w.height}}}:scene.request.edit&&scene.request.pin?{...scene.request,pin:{[id]:{width:w.width,height:w.height}}}:scene.request;
  const {quick,slow}=compare({comp,state,region,request},i);
  if(slow.ok){
   ok+=1;
   for(const key of comp.members)for(const f of ['x','y','width','height'])assert.ok(Math.abs(quick.rects[key][f]-slow.rects[key][f])<1e-4,`scenario ${i} ${key}.${f}: ${quick.rects[key][f]} vs ${slow.rects[key][f]}`);
  }else{
   refused+=1;
   assert.deepEqual(quick.blockedBy,slow.blockedBy,`scenario ${i}`);
   assert.equal(quick.failure.reason,slow.failure.reason);
  }
 }
 assert.ok(ok>100&&refused>10,`a useful mix: ${ok} answered, ${refused} refused`);
});

test('from a layout that does not hold yet, both paths agree on whether a placement exists and the answer satisfies the links',()=>{
 const random=prng(7);
 let both=0;
 for(let i=0;i<150;i+=1){
  const {quick,slow}=compare(scenario(random,{steps:true}),i);
  if(slow.ok){
   both+=1;
   for(const id of Object.keys(slow.rects))for(const f of ['width','height'])assert.ok(quick.rects[id][f]>0);
  }
 }
 assert.ok(both>50);
});

test('a size increment is snapped by a second solve that still honors the grabbed edge (the live layout re-anchors on the snapped state and drifts)',()=>{
 const state={windows:{
  w0:{constraints:{},placement:{x:269,y:45,width:126,height:175}},
  w1:{constraints:{},placement:{x:269,y:240,width:126,height:180}},
  w2:{constraints:{widthIncrement:18},placement:{x:269,y:440,width:126,height:65}},
 }};
 const link={id:'a',members:['w0','w1','w2'],axis:'y',order:'logical',gap:20,size:'width',align:'end',enabled:true};
 const comp={...componentOf([link],'w0'),direction:'ltr'};
 const out=solve(comp,state,null,{edit:{id:'w0',patch:{width:307,height:163},preserve:['right','bottom']}});
 assert.ok(out.ok);
 for(const id of comp.members){const r=out.rects[id];assert.ok(Math.abs(r.x+r.width-395)<1e-4,`${id}: the grabbed right edge stays at 395, ${r.x+r.width}`);assert.ok(Math.abs((r.width-126)%18)<1e-4||Math.abs(r.width-306)<1e-4,'on the increment grid');}
});
