import test from 'node:test';
import assert from 'node:assert/strict';
import {createLayout,createModel,createPalette,equal,atMost,share,diffSnapshots} from '../model/index.mjs';

const stage=()=>createLayout({bounds:{width:600,height:400},objects:{a:{x:20,y:20,width:100,height:80},b:{x:200,y:20,width:100,height:80}}});
const diff=(a,b,options)=>{const answer=diffSnapshots(a,b,options);assert.equal(answer.ok,true,answer.message);return answer.diff;};

test('comparing a snapshot with itself is empty, and reversing the operands swaps every side',()=>{
 const l=stage(),before=l.snapshot;
 const same=diff(before,before);
 assert.equal(same.empty,true);assert.deepEqual(same.paths,[]);
 const {a,b}=l.refs;
 const added=l.add(share([a.width,b.width],{name:'Same width'}));
 l.edit('a',{width:150});
 const forward=diff(before,l.snapshot),backward=diff(l.snapshot,before);
 assert.equal(forward.empty,false);
 assert.deepEqual(forward.paths,['a.width','b.width']);
 assert.equal(forward.rules.added[0].id,added.handle.ids[0]);
 assert.equal(forward.rules.added[0].name,'Same width');
 assert.deepEqual(backward.paths,forward.paths);
 assert.deepEqual(backward.values.map(v=>[v.before,v.after]),forward.values.map(v=>[v.after,v.before]));
 assert.deepEqual(backward.rules.removed,forward.rules.added);
 assert.deepEqual(backward.rules.added,[]);
});

test('absent and zero are different: adds and removes carry null on the missing side',()=>{
 const l=stage(),before=l.snapshot;
 l.addObject('c',{x:0,y:0,width:50,height:50});
 const grown=diff(before,l.snapshot);
 assert.deepEqual(grown.values.map(v=>[v.path,v.change,v.before]),[['c.height','added',null],['c.width','added',null],['c.x','added',null],['c.y','added',null]]);
 assert.equal(grown.values.find(v=>v.path==='c.x').after,16);
 const shrunk=diff(l.snapshot,before);
 assert.ok(shrunk.values.every(v=>v.change==='removed'&&v.after===null));
 const m=createModel({values:{a:0}}),n=createModel({values:{a:0,b:0}});
 assert.deepEqual(diff(m.snapshot,n.snapshot).values,[{path:'b',change:'added',before:null,after:0}]);
 assert.equal(diff(m.snapshot,m.snapshot).empty,true);
});

test('ordering is stable and independent of operand construction order',()=>{
 const l=stage();
 l.add(share([l.refs.a.width,l.refs.b.width]));
 const before=l.snapshot;
 l.edit('b',{width:130});l.edit('a',{x:40});
 const d=diff(before,l.snapshot);
 assert.deepEqual(d.paths,[...d.paths].sort());
 assert.deepEqual(diff(before,l.snapshot),d);
 const m=createModel({values:{b:1,a:1,c:1}}),before2=m.snapshot;
 m.edit('c',5);m.edit('a',3);
 assert.deepEqual(diff(before2,m.snapshot).paths,['a','c']);
 const ids=[];
 for(let i=0;i<11;i++)ids.push(m.add(atMost(m.refs.b,100+i)).handle.ids[0]);
 assert.deepEqual(diff(before2,m.snapshot).rules.added.map(r=>r.id),ids);
});

test('numeric tolerance hides noise but not real edits',()=>{
 const m=createModel({values:{x:1}}),a=m.snapshot,b=m.snapshot;
 b.values.x=1+1e-12;
 assert.equal(diff(a,b).empty,true);
 assert.equal(diff(a,b,{tolerance:0}).empty,false);
 b.values.x=1.4;
 assert.equal(diff(a,b,{tolerance:0.5}).empty,true);
 assert.equal(diff(a,b,{tolerance:0.3}).values.length,1);
 for(const bad of [-1,NaN,Infinity,'1'])assert.throws(()=>diffSnapshots(a,b,{tolerance:bad}),TypeError);
});

test('bounds, settings and enablement changes are separate from value edits',()=>{
 const m=createModel({values:{x:1},bounds:{x:{min:0,max:10}}});
 const rule=m.add(atMost(m.refs.x,5,{name:'Cap'}));
 const before=m.snapshot;
 m.disable(rule.handle);
 let d=diff(before,m.snapshot);
 assert.deepEqual(d.rules.disabled,[rule.handle.ids[0]]);assert.deepEqual(d.rules.enabled,[]);
 assert.deepEqual(d.rules.changed,[]);assert.deepEqual(d.values,[]);
 d=diff(m.snapshot,before);assert.deepEqual(d.rules.enabled,[rule.handle.ids[0]]);
 const moved=m.snapshot;moved.bounds.x={min:0,max:20};
 assert.deepEqual(diff(m.snapshot,moved).bounds,[{path:'x',before:{min:0,max:10},after:{min:0,max:20}}]);
 const dropped=m.snapshot;delete dropped.bounds.x;
 assert.deepEqual(diff(m.snapshot,dropped).bounds[0].after,null);
 const l=stage(),bigger=l.snapshot;bigger.inset=24;bigger.width=700;
 const layoutDiff=diff(l.snapshot,bigger);
 assert.deepEqual(layoutDiff.settings,[{key:'inset',before:16,after:24}]);
 assert.deepEqual(layoutDiff.paths,['container.width']);
 const p=createPalette({colors:{ink:{lightness:.2,chroma:0,hue:0}}}),q=p.snapshot;q.gamut='css';
 assert.deepEqual(diff(p.snapshot,q).settings,[{key:'gamut',before:'srgb',after:'css'}]);
});

test('a rule with the same ID but different content is a replacement; a replace() call yields new IDs',()=>{
 const m=createModel({values:{x:1,y:2}});
 const first=m.add(atMost(m.refs.x,5,{name:'Cap'}));
 const before=m.snapshot,edited=m.snapshot;
 edited.rules[0].strength='weak';edited.rules[0].expressions[1].constant=9;
 const d=diff(before,edited);
 assert.equal(d.rules.changed.length,1);
 assert.equal(d.rules.changed[0].id,first.handle.ids[0]);
 assert.deepEqual(d.rules.changed[0].fields,['expressions','strength']);
 assert.equal(d.rules.changed[0].before.strength,'required');
 const swapped=m.replace(first.handle,atMost(m.refs.x,8));
 const e=diff(before,m.snapshot);
 assert.deepEqual(e.rules.removed.map(r=>r.id),first.handle.ids);
 assert.deepEqual(e.rules.added.map(r=>r.id),swapped.handle.ids);
 assert.deepEqual(e.rules.changed,[]);
});

test('results are detached from both operands and from each other',()=>{
 const m=createModel({values:{x:1}});m.add(atMost(m.refs.x,5));
 const a=m.snapshot,b=m.snapshot;b.rules[0].name='renamed';b.rules.push({...b.rules[0],id:'r9'});
 const d=diff(a,b);
 d.rules.added[0].name='mutated';d.rules.changed[0].after.weight=99;d.values.push({});
 assert.equal(b.rules[1].name,'renamed');assert.equal(b.rules[0].weight,1);
 const again=diff(a,b);
 assert.equal(again.rules.added[0].name,'renamed');assert.equal(again.values.length,0);
 assert.notEqual(again.rules.added[0],b.rules[1]);
});

test('incompatible snapshots are reported with a code instead of a misleading diff',()=>{
 const l=stage().snapshot,m=createModel({values:{x:1}}).snapshot,p=createPalette({colors:{ink:{lightness:.2,chroma:0,hue:0}}}).snapshot;
 assert.equal(diffSnapshots(l,m).reason,'incompatible-kind');
 assert.equal(diffSnapshots(m,p).reason,'incompatible-kind');
 assert.equal(diffSnapshots(m,{...m,version:7}).reason,'future-version');
 assert.match(diffSnapshots(m,{...m,version:7}).message,/after snapshot/);
 assert.equal(diffSnapshots({...l,version:1},l).reason,'unsupported-version');
 assert.equal(diffSnapshots(null,m).reason,'malformed');
 assert.equal(diffSnapshots(m,{...m,values:{x:'1'}}).reason,'malformed');
 assert.equal(diffSnapshots(m,m).ok,true);
});
