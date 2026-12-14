import assert from 'node:assert/strict';
import test from 'node:test';
import {constrain,createModel,createLayout,createPalette,atLeast,equal,average,weightedAverage,weightedSum,product,lerp,prefer,between,within,ordered,spaced,evenlySpaced,mirror,proportional,total,select,min,max,clamp,hypot} from '../model/index.mjs';
import {nonlinear} from '../model/nonlinear.mjs';
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,a+' != '+b);
const ok=result=>{assert.ok(result.ok,result.message);return result;};
test('linear math, nested projections and invalid operands',()=>{
 const m=createModel({values:{a:{x:4},b:{x:8}}});
 const [x,y]=select(Object.values(m.refs),'x');
 assert.deepEqual(m.variables(['a.x','b.x']),[x,y]);
 for(const [expr,value] of [[average([x,y]),6],[weightedSum([x,y],[1,-2]),-12],[weightedAverage([x,y],[1,3]),7],[lerp(x,y,.25),5],[product([2,x,3]),24],[y.negated(),-8]])near(m.value(expr),value);
 assert.deepEqual(select([m.refs],'a.x'),[x]);
 for(const run of [()=>select([{}],'constructor'),()=>average([]),()=>weightedSum([x],[]),()=>weightedAverage([x],[0]),()=>proportional([x,y],[0,1]),()=>within(x,y,-1),()=>product([x,y]),()=>x.abs(),()=>prefer(equal(x,2),{strength:'required'})])assert.throws(run);
});
test('ordered markers, soft spacing, tolerance and symmetry',()=>{
 const m=createModel({values:{start:0,mid:6,end:10}});
 const {start,mid,end}=m.refs;
 ok(m.add(equal(start,0),equal(end,10),ordered([start,mid,end],{gap:2}),prefer(evenlySpaced([start,mid,end])),within(mid,5,2)));
 near(m.values.mid,5);ok(m.edit(mid,9));near(m.values.mid,7);
 ok(m.add(mirror(start,end,mid)));near(m.values.mid,5);
 assert.equal(m.add(spaced([start,mid,end],4)).ok,false);
 ok(m.add(spaced([start,mid,end],5)));
});
test('inspect soft violations and grouped rule management with named undo',()=>{
 const m=createModel({values:{x:1,y:3}}),{x,y}=m.refs;
 assert.equal(m.canReset,false);
 let handle;
 ok(m.transaction(t=>{
  handle=ok(t.add(between(x,1,4),total([x,y],8),prefer(proportional([x,y],[1,3]),{name:'ratio'}))).handle;
 },{name:'Budget'}));
 assert.equal(m.undoLabel,'Budget');assert.equal(m.canReset,true);
 m.undo();assert.equal(m.redoLabel,'Budget');m.redo();assert.equal(m.undoLabel,'Budget');
 near(m.values.x,2);ok(m.edit(x,6));near(m.values.x,4);
 const rules=m.inspect(x).constraints;
 assert.equal(rules.length,4);assert.equal(rules[0].active,false);assert.equal(rules[1].active,true);
 assert.equal(rules[3].satisfied,false);near(rules[3].residual,8);
 assert.equal(m.rulesFor(y).length,2);
 assert.ok(m.has(handle));ok(m.toggle(handle));assert.ok(m.rules.every(r=>r.disabled));
 assert.equal(m.inspect(y).constraints[0].residual,null);
 ok(m.toggle(handle));m.rules.pop();assert.equal(m.rules.length,4);
 ok(m.clear());assert.equal(m.has(handle),false);
 m.undo();assert.ok(m.has(handle));m.clearHistory();assert.ok(!m.canUndo&&!m.canRedo);
});
test('layout container expressions and palette references share inspection',()=>{
 const l=createLayout({objects:{a:{x:20,y:20,width:60,height:60}},bounds:{width:200,height:150}});
 ok(l.add(equal(l.refs.a.width,l.container.width.dividedBy(2))));
 near(l.inspect('a.width').constraints[0].residual,0);
 const p=createPalette({colors:{a:{lightness:.4,chroma:0,hue:10}}});
 ok(p.add(atLeast(p.refs.a.hue,5)));assert.equal(p.rulesFor('a.hue')[0].active,false);
});
test('explicit nonlinear solver, inverse, snapshots, rollback and ownership',()=>{
 const m=createModel({values:{x:3,y:9},solver:nonlinear()});
 const {x,y}=m.refs;
 ok(m.add(equal(y,x.squared(),{name:'area'})));
 ok(m.edit(y,25));near(m.values.x,5);
 near(m.inspect(y).constraints[0].residual,0);
 const saved=JSON.parse(JSON.stringify(m.snapshot));
 assert.throws(()=>createModel.from(saved));
 const clone=createModel.from(saved,{solver:nonlinear()});
 ok(clone.edit('x',-4));near(clone.values.y,16);near(m.clone().values.x,5);
 assert.throws(()=>x.times(clone.refs.x));
 assert.equal(m.edit(y,-1).ok,false);assert.deepEqual(m.snapshot,saved);
 assert.equal(m.add(equal(y,0),equal(x,3)).ok,false);
 m.undo();near(m.values.x,3);
});
test('nonlinear expressions compose, survive serialization and reject invalid domains',()=>{
 for(const [formula,expected] of [
  [(x,y)=>product([x,y]).plus(2),14],[(x,y)=>x.dividedBy(y),.75],
  [(x,y)=>min([x,y]),3],[(x,y)=>max([x,y]),4],[(x,y)=>hypot([x,y]),5],
  [x=>clamp(x,1,2),2],[x=>x.negated().abs(),3],[(x,y)=>y.sqrt(),2]
 ]){
  const m=createModel({values:{x:3,y:4,z:expected},solver:nonlinear()});
  const {x,y,z}=m.refs;
  const expression=formula(x,y);near(m.value(expression),expected);
  ok(m.add(equal(z,expression),equal(y,4)));
  const copy=m.clone();ok(copy.edit('x',2));
  near(copy.values.z,copy.value(formula(copy.refs.x,copy.refs.y)));
 }
 const m=createModel({values:{a:-1,b:0},solver:nonlinear()});
 const {a,b}=m.refs;
 assert.equal(m.add(equal(a.sqrt(),b)).category,'conflict');
 assert.equal(m.add(equal(a.dividedBy(b),2)).category,'conflict');
 assert.equal(m.rules.length,0);
});

test('zero square uses a positive seed, negative input retains its local branch',()=>{
 for(const start of [0,-2]){
  const m=createModel({values:{x:start,y:start*start},solver:nonlinear()});
  const {x,y}=m.refs;
  ok(m.add(equal(y,x.squared())));
  ok(m.edit(y,9));near(m.values.x,start===0?3:-3);
 }
});
test('linear models accept constant reductions and reject nonlinear refs',()=>{
 const m=createModel({values:{x:3}});
 near(m.value(max([2,3])),3);near(m.value(hypot([3,4])),5);
 assert.throws(()=>m.refs.x.squared());
 assert.throws(()=>clamp(m.refs.x,1,2));
});

test('constrain keeps values separate from settings and shares scalar snapshots',()=>{
 const m=constrain({width:100,height:50},{bounds:{height:{max:90}}});
 const {width,height}=m.refs;
 ok(m.add(equal(width,height.times(2))));
 near(ok(m.edit(height,80)).values.width,160);
 const restored=constrain.from(createModel.from(m.snapshot).snapshot);
 near(ok(restored.edit('width',240)).values.height,90);
 assert.equal(constrain({values:1,solver:2,bounds:3}).values.values,1);
 assert.throws(()=>constrain({width:1},{values:{width:2}}));
 const square=constrain({x:2,y:4},{solver:nonlinear()});
 ok(square.add(equal(square.refs.y,square.refs.x.squared())));
 near(ok(constrain.from(square.snapshot,{solver:nonlinear()}).edit('x',3)).values.y,9);
});
