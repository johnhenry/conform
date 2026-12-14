import test from 'node:test';
import assert from 'node:assert/strict';
import {createLayout,createModel,createPalette,equal,atMost,atLeast,diffSnapshots} from '../model/index.mjs';
import {alignLeft,rightOf,inside} from '../model/recipes.mjs';
import {recordEdits,replay,checkRecording,createBugReport,verifyBugReport,redactRecording} from '../model/recording.mjs';

const layoutOptions={bounds:{width:700,height:400},objects:{a:{x:40,y:40,width:120,height:80},b:{x:300,y:200,width:100,height:90},c:{x:500,y:100,width:80,height:60}}};
const layout=(extra={})=>createLayout({...layoutOptions,...extra});
const scalars=(extra={})=>createModel({values:{start:0,end:10,duration:10,cap:30},bounds:{start:{min:0}},...extra});

// Replaying the recording must land on the live model: same snapshot, same history depth.
const agree=(model,recorder,message='')=>{
 const log=recorder.export();
 const played=replay(log);
 assert.equal(played.ok,true,message+JSON.stringify(played.message));
 const diff=diffSnapshots(model.snapshot,played.state.snapshot,{tolerance:1e-6});
 assert.equal(diff.ok,true);
 assert.equal(diff.diff.empty,true,message+JSON.stringify(diff.diff));
 assert.deepEqual(played.state.snapshot.rules.map(r=>r.id),model.snapshot.rules.map(r=>r.id),message);
 return {log,played};
};

test('a recording replays to the live state, through rules, transactions, undo, redo and branch invalidation',()=>{
 const m=scalars();
 const rec=recordEdits(m);
 const sum=m.add(equal(m.refs.duration,m.refs.end.minus(m.refs.start)));
 m.edit('duration',25);
 m.transaction(t=>{t.edit('start',2);t.add(atMost(t.refs.duration,30,{name:'limit'}));},{name:'Clip'});
 m.undo();
 m.edit('end',40);                       // branch: the undone transaction can never be redone
 assert.equal(m.canRedo,false);
 m.undo();m.redo();
 m.disable(sum.handle);m.enable(sum.handle);
 m.toggle(sum.handle);
 const {log,played}=agree(m,rec);
 assert.equal(log.format,'constrain-recording');
 assert.equal(log.version,1);
 assert.equal(played.history.undo,m.history.undo.length);
 assert.equal(played.history.redo,m.history.redo.length);
 assert.deepEqual(log.entries.map(e=>e.kind==='command'?e.command.type:e.kind),['add','edit','batch','undo','edit','undo','redo','disable','enable','disable']);
 assert.equal(log.entries[2].command.name,'Clip');
 // The commands carry the IDs the live model assigned.
 assert.deepEqual(log.entries[0].command.assign,['r1']);
});

test('assigned IDs make replay exact even when simulations and rolled-back transactions burned IDs',()=>{
 const m=scalars();
 const rec=recordEdits(m);
 m.simulate(s=>{s.add(equal(s.refs.cap,5));});                       // burns r1
 m.transaction(t=>{t.add(atLeast(t.refs.duration,1));t.edit('missing',1);});  // rolled back, burns r2
 const kept=m.add(atMost(m.refs.duration,30));
 assert.deepEqual(kept.handle.ids,['r3']);
 m.replace(kept.handle,equal(m.refs.end,12));
 m.remove(m.rules.at(-1).id);
 const {log}=agree(m,rec);
 assert.deepEqual(log.entries[0].command.assign,['r3']);
 assert.deepEqual(log.entries[1].command.ids,['r3']);
 assert.deepEqual(log.entries[1].command.assign,['r4']);
});

test('a layout gesture is one entry and replays exactly, intent included',()=>{
 const m=layout();
 const rec=recordEdits(m);
 m.add(alignLeft([m.object('a'),m.object('b')]),rightOf(m.object('c'),m.object('a'),{gap:24}));
 const g=m.beginEdit('a',{preserve:'right'});
 for(let x=50;x<=150;x+=10)g.update({x});
 g.commit();
 const g2=m.beginEdit('b.width');
 g2.update(130);g2.update(160);
 g2.cancel();                                            // a cancelled gesture is not recorded
 const {log,played}=agree(m,rec);
 assert.equal(log.entries.length,2);
 assert.deepEqual(log.entries[1].gesture,{updates:11});
 assert.equal(log.entries[1].command.type,'edit');
 assert.equal(played.history.undo,m.history.undo.length);
});

test('a gesture whose last update does not reproduce the result is recorded as all its updates',()=>{
 const m=scalars();
 const rec=recordEdits(m,{gestures:'updates'});
 const g=m.beginEdit('duration');
 g.update(12);g.update(14);g.commit();
 const {log}=agree(m,rec);
 assert.equal(log.entries[0].command.type,'batch');
 assert.deepEqual(log.entries[0].gesture,{updates:2,expanded:true});
});

test('references and recipes record as portable rules',()=>{
 const m=layout();
 const rec=recordEdits(m);
 m.add(inside(m.object('a'),m.container,{inset:8}));
 m.edit(m.object('b'),{x:310});
 m.edit(m.object('a').width,130);
 const {log}=agree(m,rec);
 assert.equal(log.entries[1].command.target,'b');
 assert.equal(log.entries[2].command.target,'a.width');
 assert.ok(log.entries[0].command.rules.every(rule=>!('checks' in rule)),'accepted commands never carry checks');
});

test('rejected attempts are kept only when asked, separate from the accepted commands, and replay still refuses them',()=>{
 const m=scalars();
 const quiet=recordEdits(m);
 const rec=recordEdits(m,{attempts:true});
 m.edit('duration',20);
 const rejected=m.add(atMost(m.refs.start,-5));
 assert.equal(rejected.ok,false);
 m.edit('nothing',1);
 m.transaction(t=>{t.edit('cap',31);t.add(atMost(t.refs.start,-9));});
 assert.equal(quiet.export().attempts,undefined);
 const {log}=agree(m,rec);
 assert.equal(log.entries.length,1);
 assert.deepEqual(log.attempts.map(a=>[a.after,a.reason,a.category]),[[1,'infeasible','conflict'],[1,'unknown-target','missing'],[1,'infeasible','conflict']]);
 assert.equal(log.attempts[2].command.type,'batch');
 const checked=replay(log,{attempts:true});
 assert.deepEqual(checked.findings,[]);
});

test('an attempt that is accepted later is reported by the replay',()=>{
 const m=scalars();
 const rec=recordEdits(m,{attempts:true});
 m.add(atMost(m.refs.start,-5));
 const log=rec.export();
 log.attempts[0].reason='unknown-target';
 assert.deepEqual(replay(log,{attempts:true}).findings,[{after:0,reason:'unknown-target',now:'infeasible'}]);
});

test('recording is opt-in: a model with no recorder pays nothing and a stopped recorder keeps what it had',()=>{
 const m=scalars();
 m.edit('duration',15);
 const rec=recordEdits(m);
 assert.equal(rec.size,0);
 m.edit('duration',16);
 rec.stop();rec.stop();
 m.edit('duration',17);
 assert.equal(rec.active,false);
 assert.equal(rec.size,1);
 assert.equal(rec.export().entries.length,1);
 rec.checkpoint('late');rec.clear();rec.pause();rec.resume();
 assert.equal(rec.size,1);
});

test('pause and resume never leave a silently wrong replay: unseen edits rebase the log',()=>{
 const m=scalars();
 const rec=recordEdits(m);
 m.edit('duration',15);
 rec.pause();
 m.edit('duration',16);
 rec.resume();
 assert.equal(rec.stats.rebased,1);
 assert.equal(rec.size,0);
 agree(m,rec);
 rec.pause();rec.resume();                               // nothing changed while paused: no rebase
 assert.equal(rec.stats.rebased,1);
 m.edit('duration',18);
 const {log}=agree(m,rec);
 assert.match(log.notes[0].reason,/paused/);
});

test('operations commands cannot express rebase the log instead of lying',()=>{
 const m=layout();
 const rec=recordEdits(m);
 m.edit('a',{x:60});
 m.resize({width:800});
 assert.equal(rec.stats.rebased,1);
 m.edit('a',{x:80});
 m.undo();m.undo();                                       // the second undo crosses the boundary
 assert.equal(rec.stats.rebased,2);
 agree(m,rec);
 m.addObject('d',{x:10,y:10,width:50,height:50});
 m.deleteObject('d');
 m.reset();
 assert.equal(rec.stats.rebased,5);
 agree(m,rec);
});

test('clear starts a new origin and checkpoints let a replay stop partway',()=>{
 const m=scalars();
 const rec=recordEdits(m);
 m.edit('duration',11);
 rec.checkpoint('one');
 m.edit('duration',12);
 m.edit('duration',13);
 rec.checkpoint('three');
 const log=rec.export();
 assert.equal(replay(log,{to:'one'}).values.duration,11);
 assert.equal(replay(log,{to:0}).values.duration,10);
 assert.equal(replay(log,{to:2}).values.duration,12);
 assert.equal(replay(log,{to:'nope'}).reason,'unknown-target');
 assert.equal(replay(log,{to:99}).reason,'invalid-input');
 rec.clear();
 assert.equal(rec.size,0);
 assert.equal(replay(rec.export()).values.duration,13);
});

test('a bounded log keeps an independently replayable origin, through undo and redo',async()=>{
 const m=scalars();
 const rec=recordEdits(m,{limit:8});
 for(let i=1;i<=30;i++){
  m.edit('duration',10+i);
  if(i%5===0){m.undo();m.undo();m.redo();}
  if(i%7===0)m.transaction(t=>{t.edit('end',20+i);t.edit('cap',40+i);},{name:'T'+i});
 }
 // Folding runs after the edits that crossed the limit, not during them.
 await new Promise(resolve=>setTimeout(resolve,0));
 assert.ok(rec.size<=8,String(rec.size));
 assert.ok(rec.stats.folded>0);
 const {log,played}=agree(m,rec);
 assert.equal(played.history.undo<=m.history.undo.length,true);
 assert.equal(log.truncation.folded,rec.stats.folded);
 // The kept entries replay without the folded ones: the origin is a complete state.
 const standalone=replay(JSON.parse(JSON.stringify(log)));
 assert.equal(standalone.ok,true);
 assert.equal(standalone.values.duration,m.values.duration);
});

test('replay reports the failing entry and the last good state, and never touches a live model',()=>{
 const m=scalars();
 const rec=recordEdits(m);
 m.edit('duration',12);
 m.edit('duration',13);
 m.edit('duration',14);
 const before=JSON.stringify(m.snapshot);
 const log=rec.export();
 log.entries[1].command.target='ghost';
 const played=replay(log);
 assert.equal(played.ok,false);
 assert.equal(played.reason,'unknown-target');
 assert.equal(played.category,'missing');
 assert.equal(played.detail.index,1);
 assert.equal(played.applied,1);
 assert.equal(played.values.duration,12);
 assert.equal(played.state.snapshot.values.duration,12);
 assert.equal(JSON.stringify(m.snapshot),before);
 const batch=scalars();
 const r2=recordEdits(batch);
 batch.transaction(t=>{t.edit('start',1);t.edit('cap',50);});
 const bad=r2.export();
 bad.entries[0].command.commands[1].target='ghost';
 const inner=replay(bad);
 assert.equal(inner.detail.index,0);
 assert.equal(inner.detail.inner,1);
 const undo=rec.export();
 undo.entries.push({kind:'undo',steps:50});
 assert.equal(replay(undo).detail.index,3);
});

test('versions are checked: a newer recording, a newer origin and an unreadable snapshot are refused, never downgraded',()=>{
 const m=scalars();
 const rec=recordEdits(m);
 m.edit('duration',12);
 const log=rec.export();
 const clone=()=>JSON.parse(JSON.stringify(log));
 const newer=clone();newer.version=2;
 assert.deepEqual([replay(newer).reason,replay(newer).category],['future-version','invalid']);
 const state=clone();state.origin.version=9;
 assert.equal(replay(state).reason,'future-version');
 const snap=clone();snap.origin.snapshot.version=99;
 assert.equal(replay(snap).reason,'future-version');
 assert.match(replay(snap).detail.path,/recording\.origin\.snapshot/);
 const old=clone();old.origin.snapshot.version=0;
 assert.equal(replay(old).ok,false);
 for(const junk of [null,1,'x',[],{},{format:'constrain-recording'},{...clone(),entries:{}},{...clone(),entries:[{kind:'nope'}]},{...clone(),entries:[{kind:'undo',steps:0}]},{...clone(),extra:1}])
  assert.equal(checkRecording(junk).ok,false,JSON.stringify(junk)?.slice(0,60));
 assert.equal(checkRecording(clone()).ok,true);
});

test('nonlinear models record with the solver they were made with',async()=>{
 const {nonlinear}=await import('../model/nonlinear.mjs');
 const solver=nonlinear();
 const m=createModel({values:{a:3,b:4,c:5},solver});
 assert.throws(()=>recordEdits(m),/solver/);
 const rec=recordEdits(m,{solver});
 m.edit('a',6);
 const log=rec.export();
 assert.equal(replay(log).reason,'missing-solver');
 assert.equal(replay(log,{solver}).ok,true);
});

test('invalid options and models are refused',()=>{
 const m=scalars();
 assert.throws(()=>recordEdits({}),TypeError);
 assert.throws(()=>recordEdits(m,{limit:0}),TypeError);
 assert.throws(()=>recordEdits(m,{nope:1}),TypeError);
 assert.throws(()=>recordEdits(m,{attempts:{limit:0}}),TypeError);
 assert.throws(()=>recordEdits(m,{source:''}),TypeError);
 const rec=recordEdits(m,{timestamps:true,now:()=>42,source:'test'});
 m.edit('duration',12);
 assert.equal(rec.export().entries[0].at,42);
 assert.equal(rec.export().entries[0].source,'test');
 rec.source='other';m.edit('duration',13);
 assert.equal(rec.export().entries[1].source,'other');
 assert.throws(()=>{rec.source='';},TypeError);
 assert.throws(()=>rec.checkpoint(''),TypeError);
 assert.throws(()=>replay(rec.export(),{x:1}),TypeError);
});

test('a bug report holds the recording, the final snapshot and every intermediate diff, and verifies on a clean build',()=>{
 const m=layout();
 const rec=recordEdits(m,{source:'user@example.test'});
 m.add(alignLeft([m.object('a'),m.object('b')],{name:'Private rule name'}));
 m.edit('a',{x:90});
 m.transaction(t=>{t.edit('b',{y:210});t.edit('c',{x:520});},{name:'Secret batch'});
 const made=createBugReport(rec.export(),{title:'Left edge drifts'});
 assert.equal(made.ok,true);
 const {report}=made;
 assert.equal(report.format,'constrain-bug-report');
 assert.ok(report.warnings[0].includes('redactRecording'));
 assert.equal(report.expected.steps.length,3);
 assert.ok(report.expected.steps[1].diff.paths.includes('a.x'));
 const round=JSON.parse(JSON.stringify(report));
 const verified=verifyBugReport(round);
 assert.equal(verified.ok,true);
 assert.equal(verified.matches,true,JSON.stringify(verified.differences));
 // Tampering with the expected state or an intermediate diff is found.
 const drift=JSON.parse(JSON.stringify(report));
 drift.expected.snapshot.nodes[0].x+=5;
 assert.deepEqual(verifyBugReport(drift).differences.map(d=>d.kind),['final']);
 const wrongStep=JSON.parse(JSON.stringify(report));
 wrongStep.expected.steps[1].diff.values[0].after+=3;
 assert.deepEqual(verifyBugReport(wrongStep).differences.map(d=>[d.kind,d.index]),[['diff',1]]);
 const newer=JSON.parse(JSON.stringify(report));newer.version=3;
 assert.equal(verifyBugReport(newer).reason,'future-version');
 assert.equal(verifyBugReport({format:'x'}).reason,'malformed');
 assert.equal(createBugReport({}).ok,false);
});

test('redaction drops free text and keeps what a replay needs',()=>{
 const m=layout();
 const rec=recordEdits(m,{source:'user@example.test',attempts:true});
 m.add(alignLeft([m.object('a'),m.object('b')],{name:'Private rule name'}));
 m.transaction(t=>{t.edit('b',{y:210});},{name:'Secret batch'});
 m.add(equal(m.object('a').width,5000,{name:'Impossible'}));
 rec.checkpoint('Before the bug');
 const log=rec.export();
 const text=JSON.stringify(log);
 for(const secret of ['Private rule name','Secret batch','user@example.test','Impossible','Before the bug'])assert.ok(text.includes(secret),secret);
 const {recording}=redactRecording(log);
 const after=JSON.stringify(recording);
 for(const secret of ['Private rule name','Secret batch','user@example.test','Impossible','Before the bug'])assert.ok(!after.includes(secret),secret);
 assert.equal(recording.redacted,true);
 const a=replay(log),b=replay(recording);
 assert.deepEqual(a.values,b.values);
 assert.equal(redactRecording(null).ok,false);
});

test('intermediate diffs are available on every entry',()=>{
 const m=scalars();
 const rec=recordEdits(m);
 m.edit('duration',12);
 m.add(atMost(m.refs.duration,30));
 m.edit('duration',99);
 const played=replay(rec.export(),{diffs:true});
 assert.deepEqual(played.entries.map(e=>e.outcome),['applied','applied','adjusted']);
 assert.deepEqual(played.entries[0].diff.paths,['duration']);
 assert.equal(played.entries[1].diff.rules.added.length,1);
 assert.equal(replay(rec.export()).entries[0].diff,undefined);
});

test('palettes record and replay too',()=>{
 const p=createPalette({colors:{base:{lightness:.65,chroma:.08,hue:30},accent:{lightness:.65,chroma:.08,hue:210}}});
 const rec=recordEdits(p);
 p.add(equal(p.color('accent').hue,p.color('base').hue.plus(180)));
 p.edit('base',{hue:100});
 agree(p,rec);
});

// A seeded random session: whatever happens, the log replays to the live model.
const random=seed=>()=>{seed=(seed*1664525+1013904223)%4294967296;return seed/4294967296;};
for(const [name,make,targets] of [
 ['scalars',()=>scalars(),['start','end','duration','cap']],
 ['layout',()=>layout(),['a','b','c','a.width','b.right']]
]){
 test(`a random ${name} session replays to the live model at every checkpoint`,()=>{
  for(const seed of [1,2,3,4,5,6]){
   const rand=random(seed),pick=list=>list[Math.floor(rand()*list.length)];
   const m=make(),rec=recordEdits(m,{limit:12,attempts:true});
   const number=()=>Math.round(rand()*300)-20;
   const value=target=>target.includes('.')||name==='scalars'?number():{x:number(),y:number()};
   const move=()=>{const target=pick(targets);return [target,value(target)];};
   for(let step=0;step<60;step++){
    const roll=rand();
    if(roll<.4)m.edit(...move());
    else if(roll<.5)m.undo();
    else if(roll<.58)m.redo();
    else if(roll<.66){
     const ids=m.rules.map(r=>r.id);
     if(ids.length)(rand()<.5?m.remove:m.toggle)({ids:[pick(ids)]});
    }else if(roll<.74){
     const e=name==='scalars'?[equal(m.refs.duration,m.refs.end.minus(m.refs.start))]:[alignLeft([m.object('a'),m.object('c')])];
     m.add(...e);
    }else if(roll<.8)m.simulate(s=>{s.edit(...move());});
    else if(roll<.88)m.transaction(t=>{t.edit(...move());if(rand()<.3)t.edit('ghost',1);t.edit(...move());});
    else if(roll<.95){
     const t=pick(targets),g=m.beginEdit(t);
     for(let i=0;i<3;i++)g.update(value(t));
     if(rand()<.7)g.commit();else g.cancel();
    }else m.add(atMost(m.refs?.start??m.object('a').width,-1000));
    if(step===59)assert.ok(rec.stats.entries+rec.stats.folded>5,JSON.stringify(rec.stats));
    if(step%10===9)agree(m,rec,`${name} seed ${seed} step ${step}: `);
   }
   agree(m,rec,`${name} seed ${seed}: `);
  }
 });
}
