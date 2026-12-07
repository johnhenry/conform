import test from 'node:test';
import assert from 'node:assert/strict';
import { planShelves, separationRules } from '../planners/shelf.mjs';

test('shelf candidates preserve dimensions, bounds, gap, identifiers, and revision',()=>{
  for(const width of [240,480,900]) for(const count of [0,1,4,12]) {
    const items=Array.from({length:count},(_,i)=>({id:`n${i}`,width:40+i%3*20,height:30+i%4*10}));
    const result=planShelves({width,height:900,items,revision:42});
    assert.equal(result.status,'feasible');assert.equal(result.revision,42);assert.equal(result.placements.length,count);
    for(const p of result.placements){const item=items.find(i=>i.id===p.id);assert.equal(p.width,item.width);assert.equal(p.height,item.height);assert.ok(p.x>=16&&p.y>=16&&p.x+p.width<=width-16&&p.y+p.height<=884);}
    assert.equal(separationRules(result.placements).length,Math.max(0,count*(count-1)/2));
  }
});
test('no heuristic fit is unknown, not infeasible; invalid inputs are separate',()=>{
  assert.equal(planShelves({width:100,height:100,items:[{id:'a',width:200,height:40}]}).status,'unknown');
  assert.equal(planShelves({width:NaN,height:100,items:[]}).status,'invalid-model');
  assert.equal(planShelves({width:100,height:100,items:[{id:'a',width:1,height:1},{id:'a',width:1,height:1}]}).status,'invalid-model');
  assert.throws(()=>separationRules([{id:'a',x:0,y:0,width:100,height:100},{id:'b',x:50,y:50,width:100,height:100}]));
});
