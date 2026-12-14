import test from 'node:test';
import assert from 'node:assert/strict';
import {constrain,createLayout,createPalette,equal,atMost} from '../model/index.mjs';

const make=()=>{
 const model=constrain({a:0,b:0,c:0,total:0});
 return model;
};
const labels=steps=>steps.map(s=>s.label??s.kind);

test('steps describe themselves with immutable metadata and querying never mutates',()=>{
 const m=make();
 m.edit('a',1);
 const cap=m.add(atMost(m.refs.b,10,{name:'cap'}));
 m.transaction(t=>{t.edit('b',5);t.edit('c',6);},{name:'Two edits'});
 const before=JSON.stringify([m.values,m.rules,m.canUndo,m.canRedo,m.undoLabel]);
 const {undo,redo}=m.history;
 assert.deepEqual(redo,[]);
 assert.deepEqual(labels(undo),['Two edits','add','edit']);
 assert.deepEqual(undo[0].paths,['b','c']);
 assert.deepEqual(undo[0].categories,['edit']);
 assert.equal(undo[0].kind,'transaction');
 assert.deepEqual(undo[1].rules,cap.handle.ids);
 assert.deepEqual(undo[1].categories,['rule']);
 assert.deepEqual(undo[2].paths,['a']);
 assert.ok(Object.isFrozen(undo[0])&&Object.isFrozen(undo[0].paths));
 assert.throws(()=>{undo[0].paths.push('x');});
 // Reading history, asking availability and a failed filter change nothing.
 m.canUndoWhere({path:'a'});m.canRedoWhere(()=>true);m.undo({where:{path:'nope'}});
 assert.equal(JSON.stringify([m.values,m.rules,m.canUndo,m.canRedo,m.undoLabel]),before);
});

test('filtered undo moves whole steps back through the nearest match, like Window Algebra',()=>{
 const m=make();
 m.edit('a',1);m.edit('b',2);m.edit('c',3);m.edit('total',4);
 assert.equal(m.canUndoWhere({path:'b'}),true);
 assert.equal(m.canUndoWhere({path:'zzz'}),false);
 const seen=[];
 const answer=m.undo({where:step=>{seen.push(step.paths[0]);return step.paths.includes('b');}});
 // Newest first: total, c, then b matches; the steps after it move too.
 assert.deepEqual(seen,['total','c','b']);
 assert.deepEqual(m.values,{a:1,b:0,c:0,total:0});
 assert.equal(answer.ok,true);assert.equal(answer.outcome,'applied');
 assert.deepEqual(labels(m.history.undo),['edit']);
 assert.deepEqual(m.history.redo.map(s=>s.paths[0]),['b','c','total']);
 // Redo mirrors it: the next matching step and the steps before it.
 assert.equal(m.canRedoWhere({path:'c'}),true);
 m.redo({where:{path:'c'}});
 assert.deepEqual(m.values,{a:1,b:2,c:3,total:0});
 assert.deepEqual(m.history.redo.map(s=>s.paths[0]),['total']);
 assert.equal(m.canRedoWhere({path:'a'}),false);
});

test('filtered undo is one notification and a no-match is a silent unchanged result',()=>{
 const m=make();
 m.edit('a',1);m.edit('b',2);m.edit('c',3);
 const seen=[];m.subscribe(v=>seen.push(v));
 const none=m.undo({where:{path:'zzz'}});
 assert.deepEqual(none,{ok:true,values:m.values,outcome:'unchanged',edits:[]});
 assert.deepEqual(seen,[]);
 m.undo({where:{path:'a'}});
 assert.equal(seen.length,1);
 assert.deepEqual(seen[0],{a:0,b:0,c:0,total:0});
 assert.equal(m.canUndo,false);
});

test('where accepts a function or a declarative matcher and rejects anything else',()=>{
 const m=make();
 m.add(equal(m.refs.total,m.refs.a));
 m.transaction(t=>t.edit('a',3),{name:'Grow'});
 m.edit('b',1);
 assert.equal(m.canUndoWhere({label:'Grow'}),true);
 assert.equal(m.canUndoWhere({label:'Shrink'}),false);
 assert.equal(m.canUndoWhere({category:'rule'}),true);
 assert.equal(m.canUndoWhere({kind:'gesture'}),false);
 assert.equal(m.canUndoWhere({path:'total'}),true,'affected paths include values that moved because of a rule');
 const id=m.rules[0].id;
 assert.equal(m.canUndoWhere({rule:id}),true);
 assert.equal(m.canUndoWhere({path:'a',category:'rule'}),false,'every key must match: the rule step moved no values');
 assert.throws(()=>m.canUndoWhere(),TypeError);
 assert.throws(()=>m.undo({where:5}),TypeError);
 assert.throws(()=>m.undo({when:()=>true}),TypeError);
 assert.throws(()=>m.canUndoWhere({color:'red'}),TypeError);
});

test('gestures and transactions are indivisible steps',()=>{
 const m=make();
 m.edit('a',1);
 const g=m.beginEdit('b');g.update(2);g.update(5);g.update(7);g.commit();
 m.transaction(t=>{t.edit('c',1);t.edit('total',2);},{name:'Pair'});
 const steps=m.history.undo;
 assert.equal(steps.length,3);
 assert.equal(steps[1].kind,'gesture');assert.deepEqual(steps[1].paths,['b']);
 // Matching any command of the transaction takes the whole transaction.
 m.undo({where:{path:'c'}});
 assert.deepEqual(m.values,{a:1,b:7,c:0,total:0});
 // Matching inside the gesture takes the whole gesture, never one update.
 m.undo({where:{path:'b'}});
 assert.deepEqual(m.values,{a:1,b:0,c:0,total:0});
 assert.equal(m.history.undo.length,1);
 m.redo({where:{kind:'gesture'}});
 assert.equal(m.values.b,7);
});

test('empty stacks, a new edit after undo, reset and clearHistory',()=>{
 const m=make();
 assert.equal(m.canUndoWhere(()=>true),false);assert.equal(m.canRedoWhere(()=>true),false);
 assert.equal(m.undo({where:()=>true}).outcome,'unchanged');
 assert.equal(m.redo({where:()=>true}).outcome,'unchanged');
 m.edit('a',1);m.edit('b',2);
 m.undo();
 assert.equal(m.canRedoWhere({path:'b'}),true);
 m.edit('c',9);
 assert.equal(m.canRedoWhere(()=>true),false,'a new edit clears redo');
 assert.deepEqual(m.history.redo,[]);
 const reset=m.reset();
 assert.ok(reset.ok);
 assert.equal(m.history.undo.at(0).kind,'reset');
 assert.deepEqual(m.history.undo.at(0).categories,['reset']);
 assert.ok(m.history.undo.at(0).paths.includes('c'));
 assert.equal(m.canUndoWhere({path:'c'}),true);
 m.undo({where:{kind:'reset'}});
 assert.equal(m.values.c,9);
 m.clearHistory();
 assert.equal(m.canUndoWhere(()=>true),false);assert.deepEqual(m.history,{undo:[],redo:[]});
});

test('history exclusion: a model without history records and travels nothing',()=>{
 const m=constrain({a:0,b:0},{history:false});
 assert.ok(m.edit('a',1).ok);
 assert.equal(m.canUndo,false);assert.equal(m.canUndoWhere(()=>true),false);
 assert.deepEqual(m.history,{undo:[],redo:[]});
 assert.equal(m.undo().outcome,'unchanged');assert.equal(m.values.a,1);
 assert.equal(m.undo({where:()=>true}).outcome,'unchanged');
 // Reset still works: it is the construction state, not a history entry.
 assert.ok(m.reset().ok);assert.equal(m.values.a,0);assert.equal(m.canUndo,false);
 // A clone keeps the setting; the default is on.
 assert.equal(m.clone().edit('a',2).ok,true);assert.equal(m.clone().canUndo,false);
 assert.equal(constrain({a:0}).clone().canUndo,false);
 const c=constrain({a:0});c.edit('a',1);assert.equal(c.canUndo,true);
 assert.throws(()=>constrain({a:0},{history:'yes'}),TypeError);
 assert.throws(()=>constrain({a:0},{history:{limit:0}}),TypeError);
});

test('history limit bounds the stacks, oldest first',()=>{
 const m=constrain({a:0},{history:{limit:3}});
 for(let i=1;i<=5;i++)m.edit('a',i);
 assert.equal(m.history.undo.length,3);
 m.undo({where:()=>true});m.undo({where:()=>true});m.undo({where:()=>true});
 assert.equal(m.values.a,2);assert.equal(m.canUndo,false);
});

test('save point and dirty state follow the accepted state, not the number of steps',()=>{
 const m=make();
 assert.equal(m.dirty,false);
 m.edit('a',1);assert.equal(m.dirty,true);
 m.undo();assert.equal(m.dirty,false,'undo back to the saved state is clean');
 m.redo();m.markSaved();assert.equal(m.dirty,false);
 m.edit('b',2);assert.equal(m.dirty,true);
 m.edit('b',0);assert.equal(m.dirty,false,'returning to the saved values is clean');
 m.edit('b',3);m.undo({where:{path:'a'}});
 assert.equal(m.dirty,true,'a is now 0, which differs from the saved a=1');
 m.redo({where:{path:'b'}});
 m.reset();assert.equal(m.dirty,true);
 m.undo();assert.equal(m.dirty,true);
 // Rules count: a saved model whose rules changed is dirty.
 const n=make();n.markSaved();const added=n.add(equal(n.refs.a,0));assert.equal(n.dirty,true);n.remove(added.handle);assert.equal(n.dirty,false);
 // No history needed to know it is dirty.
 const h=constrain({a:0},{history:false});h.edit('a',1);assert.equal(h.dirty,true);h.markSaved();assert.equal(h.dirty,false);
 // Dirty does not depend on the transient state of a simulation.
 n.simulate(t=>t.edit('a',9));assert.equal(n.dirty,false);
});

test('transactions that fail or simulate leave no step',()=>{
 const m=make();
 m.add(atMost(m.refs.a,5));
 const before=m.history.undo.length;
 m.simulate(t=>t.edit('b',1));
 assert.equal(m.transaction(t=>{t.edit('b',1);t.add(equal(m.refs.a,9));}).ok,false);
 assert.equal(m.history.undo.length,before);
});

test('layouts and palettes share the same history surface',()=>{
 const layout=createLayout({bounds:{width:400,height:300},objects:{a:{x:10,y:10,width:100,height:80},b:{x:200,y:10,width:100,height:80}}});
 const first=layout.values.a.x,second=layout.values.b.width;
 layout.edit('a',{x:50});
 layout.edit('b',{width:120});
 layout.resize({width:500});
 assert.deepEqual(layout.history.undo.map(s=>s.kind),['resize','edit','edit']);
 assert.deepEqual(layout.history.undo[2].paths,['a.x']);
 assert.deepEqual(layout.history.undo[0].categories,['object']);
 assert.ok(layout.history.undo[0].paths.includes('container.width'));
 layout.undo({where:{path:'a.x'}});
 assert.equal(layout.values.a.x,first);assert.equal(layout.values.b.width,second,'the later steps moved with it');assert.equal(layout.canRedo,true);
 const palette=createPalette({colors:{a:{lightness:.5,chroma:.05,hue:10},b:{lightness:.5,chroma:.05,hue:20}}});
 palette.edit('a',{hue:30});palette.edit('b',{hue:40});
 assert.deepEqual(palette.history.undo[1].paths.sort(),['a.hue']);
 palette.undo({where:{path:'a.hue'}});
 assert.equal(palette.values.a.hue,10);assert.equal(palette.values.b.hue,20);
});

test('layout object changes count as object steps and delete removes paths',()=>{
 const layout=createLayout({bounds:{width:400,height:300},objects:{a:{x:10,y:10,width:100,height:80},b:{x:200,y:10,width:100,height:80}}});
 layout.deleteObject('b');
 const step=layout.history.undo[0];
 assert.equal(step.kind,'deleteObject');
 assert.deepEqual(step.paths,['b.height','b.width','b.x','b.y']);
 layout.undo({where:{path:'b.x'}});
 assert.ok('b' in layout.values);
});

test('labels carry over undo and redo for filtered travel',()=>{
 const m=make();
 m.transaction(t=>t.edit('a',1),{name:'First'});
 m.transaction(t=>t.edit('b',1),{name:'Second'});
 m.undo({where:{label:'First'}});
 assert.equal(m.redoLabel,'First');
 assert.deepEqual(labels(m.history.redo),['First','Second']);
 m.redo({where:{label:'Second'}});
 assert.equal(m.undoLabel,'Second');
 assert.deepEqual(labels(m.history.undo),['Second','First']);
});
