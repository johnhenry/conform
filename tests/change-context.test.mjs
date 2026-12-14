import test from 'node:test';
import assert from 'node:assert/strict';
import {createLayout,createModel,equal,atMost,share,diffSnapshots} from '../model/index.mjs';

const scene=()=>{
 const l=createLayout({bounds:{width:900,height:400},objects:{
  a:{x:20,y:20,width:100,height:80},b:{x:140,y:20,width:100,height:80},c:{x:260,y:20,width:100,height:80}
 }});
 const {a,b,c}=l.refs;
 const same=l.add(share([a.width,b.width,c.width],{name:'Same width'}));
 const gap=l.add(equal(b.left,a.right.plus(10),{name:'Gap'}));
 const idle=l.add(equal(c.height,80,{name:'Fixed height'}));
 return {l,same,gap,idle};
};

test('simulate and transaction attach the same opt-in change summary',()=>{
 const {l}=scene();
 const request=m=>m.edit('a',{width:150});
 const before=JSON.stringify(l.snapshot);
 assert.equal('change' in l.simulate(request),false);
 const trial=l.simulate(request,{context:true});
 assert.equal(JSON.stringify(l.snapshot),before);
 const {diff,context}=trial.change;
 assert.deepEqual(context.requested,['a.width']);
 assert.deepEqual(context.adjusted,[]);
 assert.ok(context.affected.includes('b.width')&&context.affected.includes('c.width'));
 assert.ok(!context.affected.includes('a.width'));
 assert.deepEqual(context.affected,[...context.affected].sort());
 assert.deepEqual(diff.paths,[...new Set([...context.requested,...context.affected])].sort());
 assert.deepEqual(context.replacements,[]);
 const done=l.transaction(request,{context:true,name:'Widen'});
 assert.deepEqual(done.change,trial.change);
 assert.equal(l.undoLabel,'Widen');
});

test('contributing rules are listed by ID and never ordered causally',()=>{
 const {l,same,gap,idle}=scene();
 const {change}=l.simulate(m=>m.edit('a',{width:150}),{context:true});
 assert.deepEqual(change.context.rules.map(r=>r.id),[...same.handle.ids,...gap.handle.ids]);
 assert.deepEqual(change.context.rules.map(r=>r.name),['Same width','Gap']);
 assert.ok(!change.context.rules.some(r=>idle.handle.ids.includes(r.id)));
 // The list is the same whichever order the callback makes the edits in.
 const forward=l.simulate(m=>{m.edit('a',{width:150});m.edit('c',{x:300});},{context:true}).change.context;
 const reverse=l.simulate(m=>{m.edit('c',{x:300});m.edit('a',{width:150});},{context:true}).change.context;
 assert.deepEqual(forward.rules,reverse.rules);
 assert.deepEqual(forward.requested,reverse.requested);
 assert.deepEqual(forward.affected,reverse.affected);
});

test('adjusted paths are the requested ones the solver moved, and affected paths exclude requested ones',()=>{
 const {l}=scene();
 l.add(atMost(l.refs.a.width,130,{name:'Cap'}));
 const {change,outcome,edits}=l.simulate(m=>m.edit('a',{width:400}),{context:true});
 assert.equal(outcome,'adjusted');
 assert.deepEqual(change.context.requested,['a.width']);
 assert.deepEqual(change.context.adjusted,['a.width']);
 assert.equal(edits[0].requested,400);
 assert.ok(change.context.rules.some(r=>r.name==='Cap'));
 const edge=l.simulate(m=>m.edit(m.refs.a.right,200),{context:true}).change.context;
 assert.deepEqual(edge.requested,['a.right']);
 assert.ok(!edge.affected.includes('a.x')&&!edge.affected.includes('a.width'));
});

test('a no-op has an empty diff but still names what was asked and the rules that touch it; a failed transaction has no change',()=>{
 const {l}=scene();
 const noop=l.simulate(m=>m.edit('a',{width:m.values.a.width}),{context:true});
 assert.equal(noop.outcome,'unchanged');assert.equal(noop.change.diff.empty,true);
 assert.deepEqual(noop.change.context.affected,[]);assert.deepEqual(noop.change.context.adjusted,[]);
 assert.deepEqual(noop.change.context.requested,['a.width']);assert.deepEqual(noop.change.context.rules.map(r=>r.name),['Same width','Gap']);assert.deepEqual(noop.change.context.replacements,[]);
 const nothing=l.transaction(()=>{},{context:true});
 assert.equal(nothing.outcome,'unchanged');assert.equal(nothing.change.diff.empty,true);
 const failed=l.transaction(m=>{m.edit('a',{width:120});m.add(equal(m.refs.a.width,50),equal(m.refs.a.width,60));},{context:true});
 assert.equal(failed.ok,false);assert.equal(failed.outcome,'rejected');assert.equal('change' in failed,false);
 assert.equal(l.values.a.width,100);
});

test('rule changes are reported with their intent: replacements and enablement come from the calls, not from guessing',()=>{
 const {l,same,gap}=scene();
 const replaced=l.simulate(m=>m.replace(gap.handle,equal(m.refs.b.left,m.refs.a.right.plus(30),{name:'Wider gap'})),{context:true});
 const {context,diff}=replaced.change;
 assert.deepEqual(context.requested,[]);
 assert.equal(context.replacements.length,1);
 assert.deepEqual(context.replacements[0].removed,gap.handle.ids);
 assert.deepEqual(context.replacements[0].added,diff.rules.added.map(r=>r.id));
 assert.equal(diff.rules.removed[0].id,gap.handle.ids[0]);assert.equal(diff.rules.added[0].name,'Wider gap');
 assert.ok(context.affected.includes('b.x'));
 const off=l.simulate(m=>m.disable(same.handle),{context:true}).change;
 assert.deepEqual(off.diff.rules.disabled,same.handle.ids);assert.deepEqual(off.context.requested,[]);
 // The same two snapshots, diffed without the calls, carry no intent at all.
 const before=l.snapshot;
 l.transaction(m=>m.replace(gap.handle,equal(m.refs.b.left,m.refs.a.right.plus(30))));
 const bare=diffSnapshots(before,l.snapshot).diff;
 assert.equal('context' in bare,false);assert.equal('requested' in bare,false);
});

test('undo and redo are diffed from snapshots and mirror the original change',()=>{
 const {l}=scene();
 const start=l.snapshot;
 l.transaction(m=>m.edit('a',{width:150}),{context:true});
 const edited=l.snapshot;
 l.undo();
 const undone=diffSnapshots(edited,l.snapshot).diff;
 const original=diffSnapshots(start,edited).diff;
 assert.deepEqual(undone.paths,original.paths);
 assert.deepEqual(undone.values.map(v=>[v.path,v.before,v.after]),original.values.map(v=>[v.path,v.after,v.before]));
 assert.equal(diffSnapshots(start,l.snapshot).diff.empty,true);
 l.redo();
 assert.equal(diffSnapshots(edited,l.snapshot).diff.empty,true);
});

test('scalar models carry the same summary',()=>{
 const m=createModel({values:{start:0,end:10,duration:10}});
 const {start,end,duration}=m.refs;
 m.add(equal(duration,end.minus(start),{name:'Span'}),atMost(duration,30,{name:'Clip limit'}));
 const answer=m.simulate(x=>x.edit('duration',45),{context:true});
 assert.equal(answer.outcome,'adjusted');
 assert.deepEqual(answer.change.context.requested,['duration']);
 assert.deepEqual(answer.change.context.adjusted,['duration']);
 assert.deepEqual(answer.change.context.rules.map(r=>r.name),['Span','Clip limit']);
 assert.equal(answer.change.diff.kind,'scalars');
});
