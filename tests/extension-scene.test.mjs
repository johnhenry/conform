import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toScene } from '../site/scene-model.mjs';
test('packing validates external candidate identity, dimensions, containment and gaps',()=>{
 const model={width:100,height:100,gap:5,items:[{id:'a',width:20,height:20},{id:'b',width:20,height:20}]};
 const result={status:'feasible',placements:[{id:'a',x:0,y:0,width:20,height:20},{id:'b',x:25,y:0,width:20,height:20}]};
 assert.equal(toScene('packing',model,result).nodes.length,2);
 for(const [key,value]of [['id','a'],['x',24],['x',90],['width',19],['y',NaN]]){const bad=structuredClone(result);bad.placements[1][key]=value;assert.throws(()=>toScene('packing',model,bad));}
});
test('quadratic results support signed values and arbitrary membership, but reject constraint violations',()=>{
 const model={variables:1,constraints:[{coefficients:[1],bound:-3,equality:true}]};
 const result={status:'optimal',values:[-3]};assert.equal(toScene('quadratic',model,result).nodes[0].width,3);
 assert.throws(()=>toScene('quadratic',model,{...result,values:[-2]}),/constraint/);
 assert.throws(()=>toScene('quadratic',model,{...result,values:[NaN]}),/finite/);
});
test('nonlinear validation recomputes residuals rather than trusting a reported zero',()=>{
 const model={points:[{x:0,y:0,fixed:true,min:[0,0],max:[0,0]},{x:3,y:4,fixed:false,min:[0,0],max:[10,10]}],distances:[{a:0,b:1,length:5}],angles:[],tolerance:0.001};
 const result={status:'feasible',maxResidual:0,points:[{x:0,y:0},{x:3,y:4}]};assert.equal(toScene('nonlinear',model,result).nodes.length,2);
 assert.throws(()=>toScene('nonlinear',model,{...result,points:[{x:0,y:0},{x:1,y:1}]}),/Distance/);
 assert.throws(()=>toScene('nonlinear',model,{...result,points:[{x:1,y:0},{x:3,y:4}]}),/fixed/);
});
test('physics integration requires a matching snapshot and explicit simulation status',()=>{
 const model={steps:60,dt:1/60,bodies:[{id:'a',x:0,y:0,width:1,height:1,fixed:true}]};
 const result={status:'simulated',seconds:1,bodies:[{...model.bodies[0],angle:0,velocity:{x:0,y:0}}]};assert.equal(toScene('physics',model,result).nodes.length,1);
 assert.throws(()=>toScene('physics',model,{...result,seconds:2}),/duration/);
 assert.throws(()=>toScene('physics',model,{...result,bodies:[{...result.bodies[0],x:1}]}),/Fixed/);
 assert.throws(()=>toScene('physics',model,{...result,status:'unknown'}),/status/);
});
test('diagram rejects missing and nonorthogonal routes and altered endpoints',()=>{
 const model={nodes:[{id:'a',width:10,height:10},{id:'b',width:10,height:10}],edges:[{id:'ab',source:'a',target:'b'}]};
 const result={status:'feasible',graph:{width:30,height:10,children:[{...model.nodes[0],x:0,y:0},{...model.nodes[1],x:20,y:0}],edges:[{id:'ab',sources:['a'],targets:['b'],sections:[{startPoint:{x:10,y:5},endPoint:{x:20,y:5}}]}]}};
 assert.equal(toScene('diagram',model,result).lines.length,1);
 const missing=structuredClone(result);missing.graph.edges[0].sections=[];assert.throws(()=>toScene('diagram',model,missing),/route/);
 const diagonal=structuredClone(result);diagonal.graph.edges[0].sections[0].endPoint.y=6;assert.throws(()=>toScene('diagram',model,diagonal),/Nonorthogonal/);
});
