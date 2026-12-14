import test from 'node:test';
import assert from 'node:assert/strict';
import {createLayout,equal} from '../model/index.mjs';
import {createState,reduce,portableRules,readValues} from '../model/core.mjs';
import {inside,span} from '../model/recipes.mjs';

const options={bounds:{width:400,height:300},objects:{a:{x:20,y:20,width:100,height:80},b:{x:200,y:20,width:60,height:60},c:{x:300,y:100,width:40,height:40}}};
const fresh=()=>({live:createLayout({...options,history:false}),state:createState({kind:'layout',...options}).state});

test('the core refuses an inside rule that would shrink the item, as the instance does',()=>{
 const {live,state}=fresh();
 const tight=m=>inside(m.object('a'),m.container,{inset:{top:0,left:0,bottom:0,right:310}});
 const instance=live.add(...[tight(live)].flat());
 const {rules}=portableRules(state,tight);
 assert.ok(rules.every(rule=>rule.checks===undefined||rule.checks.length),'checks are data on the rule');
 assert.ok(rules.some(rule=>rule.checks),'the recipe carries its check');
 const core=reduce(state,{type:'add',rules});
 assert.equal(instance.ok,false);
 assert.equal(core.ok,false);
 for(const key of ['outcome','reason','category','message'])assert.equal(core[key],instance[key],key);
 assert.equal(core.state,state);
 assert.deepEqual(core.values,instance.values);
});

test('the core refuses span members listed out of order, as the instance does',()=>{
 const {live,state}=fresh();
 const wrong=m=>span(m.object('c'),[m.object('b'),m.object('a')],{order:'fixed',axis:'x'});
 const instance=live.add(...[wrong(live)].flat());
 const {rules}=portableRules(state,wrong);
 const core=reduce(state,{type:'add',rules});
 assert.equal(instance.ok,false);
 assert.equal(core.ok,false);
 assert.equal(core.message,instance.message);
 assert.equal(core.reason,'infeasible');
});

test('a check that passes is accepted and never stored in the rule',()=>{
 const {live,state}=fresh();
 const fine=m=>inside(m.object('a'),m.container,{inset:8});
 assert.ok(live.add(...fine(live)).ok);
 const {rules}=portableRules(state,fine);
 const core=reduce(state,{type:'add',rules});
 assert.ok(core.ok);
 assert.ok(core.state.snapshot.rules.every(rule=>!('checks' in rule)));
 assert.deepEqual(readValues(core.state).a.width,live.values.a.width);
});

test('checks run at the moment a batch reaches the command and a failure reports its index',()=>{
 const {state}=fresh();
 const {rules}=portableRules(state,m=>inside(m.object('a'),m.container,{inset:{top:0,left:0,bottom:0,right:310}}));
 const result=reduce(state,{type:'batch',commands:[{type:'edit',target:'a',value:{x:30}},{type:'add',rules}]},{diagnose:true});
 assert.equal(result.ok,false);
 assert.equal(result.reason,'infeasible');
 assert.equal(result.detail.index,1);
 assert.equal(result.conflict,null);
 assert.equal(result.state,state);
});

test('a malformed check is invalid input',()=>{
 const {state}=fresh();
 const bad=reduce(state,{type:'add',rules:[{type:'atLeast',strength:'required',weight:1,expressions:[{constant:0,terms:{'a.x':1}},{constant:0,terms:{}}],checks:[{low:{constant:0,terms:{'ghost.x':1}},high:{constant:0,terms:{}},message:'x'}]}]});
 assert.equal(bad.ok,false);
 assert.equal(bad.reason,'invalid-input');
});

test('assign gives a replayed add the IDs the live model assigned',()=>{
 const {state}=createState({kind:'scalars',values:{a:1,b:2}});
 const {rules}=portableRules(state,m=>equal(m.refs.b,m.refs.a.plus(1)));
 const plain=reduce(state,{type:'add',rules});
 assert.deepEqual(plain.ids,['r1']);
 const burned=reduce(state,{type:'add',rules,assign:['r5']});
 assert.ok(burned.ok);
 assert.deepEqual(burned.ids,['r5']);
 assert.equal(burned.state.sequence,5);
 assert.equal(burned.state.snapshot.rules[0].id,'r5');
 // The next add without assign continues after it.
 assert.deepEqual(reduce(burned.state,{type:'add',rules:[{...rules[0],name:'again'}]}).ids,['r6']);
});

test('assign is validated: it must be consecutive, above the highest ID ever issued, and one per rule',()=>{
 const {state}=createState({kind:'scalars',values:{a:1,b:2}});
 const {rules}=portableRules(state,m=>equal(m.refs.b,m.refs.a.plus(1)));
 const first=reduce(state,{type:'add',rules}).state;
 const low=reduce(first,{type:'add',rules:[{...rules[0],name:'x'}],assign:['r1']});
 assert.equal(low.ok,false);
 assert.equal(low.reason,'invalid-input');
 assert.equal(low.state,first);
 for(const assign of [[],['r2','r3'],['nope'],'r2',[2]]){
  const result=reduce(first,{type:'add',rules:[{...rules[0],name:'x'}],assign});
  assert.equal(result.ok,false,JSON.stringify(assign));
  assert.equal(result.reason,'invalid-input');
 }
 const two=reduce(first,{type:'add',rules:[{...rules[0],name:'x'},{...rules[0],name:'y'}],assign:['r4','r6']});
 assert.equal(two.ok,false);
 const replaced=reduce(first,{type:'replace',ids:['r1'],rules:[{...rules[0],name:'x'}],assign:['r9']});
 assert.ok(replaced.ok);
 assert.deepEqual(replaced.ids,['r9']);
 // A rejected command burns nothing.
 const clash=portableRules(first,m=>[equal(m.refs.a,5),equal(m.refs.a,6)]).rules;
 const rejected=reduce(first,{type:'add',rules:clash,assign:['r50','r51']});
 assert.equal(rejected.ok,false);
 assert.equal(rejected.state,first);
 assert.equal(first.sequence,1);
});
