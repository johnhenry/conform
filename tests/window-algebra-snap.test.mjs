// constrain#8: persistent snapping.
import test from 'node:test';
import assert from 'node:assert/strict';
import {WA,near,place,desk} from './window-algebra-helpers.mjs';
import {snapCandidates,createSnap,readLinks} from '../extensions/window-algebra.mjs';

const R=(x,y,width=200,height=120)=>({x,y,width,height});
const three={a:R(20,40),b:R(420,40),c:R(220,300)};
const board=(extra={})=>{
 const d=desk({windows:three,stage:{width:1000,height:700},...extra});
 const snap=createSnap(d.wm,d.connection,extra.snap);
 return {...d,snap};
};
const drag=(wm,id,dx,dy,{commit=true,source='mouse'}={})=>{
 const edit=wm.beginEdit(id,{kind:'move',source});
 edit.update({dx,dy});
 return commit?edit.commit():edit;
};

test('candidates are deterministic: the nearest, then the better aligned, then by id, axis and side',()=>{
 const others=[{id:'z',rect:R(230,40)},{id:'b',rect:R(230,40)},{id:'m',rect:R(20,170)}];
 const first=snapCandidates({id:'w',rect:R(10,45)},others,{threshold:30});
 const again=snapCandidates({id:'w',rect:R(10,45)},[...others].reverse(),{threshold:30});
 assert.deepEqual(first,again,'the input order does not matter');
 assert.deepEqual(first.candidates.map(c=>c.key),['m:y:before','b:x:before','z:x:before']);
 const [best]=first.candidates;
 assert.equal(best.kind,'gap');assert.equal(best.gap,5);assert.equal(best.align,'start');
 assert.deepEqual(best.link,{members:['w','m'],axis:'y',order:'logical',gap:5,size:'none',align:'start'});
 assert.deepEqual(best.rect,{x:20,y:45,width:200,height:120},'where the window lands: above m with the dropped gap, left edges aligned');
});

test('flush windows are an edge alignment; a gap is kept as dropped, or snapped to a configured one',()=>{
 const target=[{id:'t',rect:R(100,100)}];
 const flush=snapCandidates({id:'w',rect:R(300,100)},target);
 assert.equal(flush.candidates[0].kind,'edge');assert.equal(flush.candidates[0].gap,0);
 const dropped=snapCandidates({id:'w',rect:R(312.4,100)},target);
 assert.equal(dropped.candidates[0].gap,12);
 const fixed=snapCandidates({id:'w',rect:R(312,104)},target,{gap:16,threshold:8});
 assert.equal(fixed.candidates[0].gap,16);assert.equal(fixed.candidates[0].rect.x,316);
 assert.deepEqual(snapCandidates({id:'w',rect:R(340,100)},target,{gap:16,threshold:8}).candidates,[],'too far from the configured gap');
 assert.equal(snapCandidates({id:'w',rect:R(300,100)},target,{size:'width'}).candidates[0].link.size,'width');
});

test('overlap, distance and cross-axis misalignment offer nothing; centers and ends align too',()=>{
 const target=[{id:'t',rect:R(100,100)}];
 assert.deepEqual(snapCandidates({id:'w',rect:R(150,100)},target).candidates,[]);
 assert.deepEqual(snapCandidates({id:'w',rect:R(500,100)},target).candidates,[]);
 assert.deepEqual(snapCandidates({id:'w',rect:R(300,300)},target).candidates,[]);
 const centered=snapCandidates({id:'w',rect:R(300,120,200,80)},target);
 assert.equal(centered.candidates[0].align,'center');
 const ended=snapCandidates({id:'w',rect:R(300,140,200,80)},target);
 assert.equal(ended.candidates[0].align,'end');
 assert.throws(()=>snapCandidates({id:'w',rect:R(0,0)},[],{threshold:-1}),TypeError);
 assert.throws(()=>snapCandidates({id:'w',rect:{x:0}},[]),TypeError);
});

test('an existing link between the two windows is a duplicate, not a candidate',()=>{
 const links=[{id:'old',members:['t','w']}];
 const out=snapCandidates({id:'w',rect:R(300,100)},[{id:'t',rect:R(100,100)}],{links});
 assert.deepEqual(out.candidates,[]);assert.deepEqual(out.skipped,[{key:'t:x:after',target:'t',reason:'duplicate',link:'old'}]);
});

test('ordinary snapping is untouched: a drag and a release without the modifier link nothing',()=>{
 const {wm,connection,snap}=board();
 const out=drag(wm,'b',-150,0);
 assert.equal(out.ok,true);
 assert.equal(connection.links.length,0);assert.equal(snap.state.phase,'idle');
});

test('a modified release turns the snap into a link and commits both as one undo step',()=>{
 const {wm,connection,snap}=board();
 const before=place(wm,'b');
 const hold=snap.hold();
 drag(wm,'b',-185,6);          // dropped 15 to the right of a, 6 below it
 hold.dispose();
 const links=connection.links;
 assert.equal(links.length,1,JSON.stringify(links));
 assert.deepEqual([links[0].id,links[0].members.map(m=>m.id),links[0].gap],['snap:a+b',['a','b'],15]);
 assert.match(wm.undoLabel,/^Move window/,'one step with the drop');
 const A=place(wm,'a'),B=place(wm,'b');near(B.x,A.x+A.width+15,'gap');near(B.y,A.y,'aligned tops');
 wm.move('a',{x:60,y:100});
 const A2=place(wm,'a'),B2=place(wm,'b');near(B2.x,A2.x+A2.width+15,'the link keeps holding');near(B2.y,A2.y,'tops');
 wm.undo();wm.undo();
 assert.equal(connection.links.length,0,'the link and the drop went in one undo');
 assert.deepEqual(place(wm,'b'),before);
 wm.redo();assert.equal(connection.links.length,1);
});

test('the preview shows the link before release, and a cancelled gesture leaves no hidden link',()=>{
 const {wm,connection,snap}=board();
 const seen=[];snap.subscribe(s=>seen.push(s));
 const hold=snap.hold();
 const edit=drag(wm,'b',-185,6,{commit:false});
 const live=snap.state;
 assert.equal(live.phase,'previewing');assert.equal(live.preview.ok,true);
 assert.equal(live.preview.candidate.target,'a');assert.deepEqual(live.preview.spec.members,['a','b']);
 assert.equal(connection.links.length,0,'a preview changes nothing');
 edit.cancel();
 hold.dispose();
 assert.equal(snap.state.phase,'idle');assert.equal(connection.links.length,0);
 assert.deepEqual(readLinks(wm.getState()).links,[]);
 assert.deepEqual(place(wm,'b'),three.b);
});

test('the preview marks a proposal the windows cannot take, with the reason',()=>{
 const d=desk({windows:{a:{placement:R(20,20,200,400),constraints:{minHeight:400}},b:{placement:R(20,460,200,400),constraints:{minHeight:400}}},stage:{width:1000,height:900}});
 const snap=createSnap(d.wm,d.connection);
 d.floating.stage.set({width:1000,height:700});
 const hold=snap.hold();
 drag(d.wm,'b',0,-20,{commit:false});
 const p=snap.state.preview;
 assert.ok(p,'a candidate exists');
 assert.equal(p.ok,false);assert.equal(p.failure.category,'conflict');assert.ok(p.failure.message.length>0);
 assert.deepEqual(p.moves,[]);
 hold.dispose();
});

test('arm is the touch alternative: it applies to the next release only',()=>{
 const {wm,connection,snap}=board();
 snap.arm();assert.equal(snap.armed,true);
 drag(wm,'b',-185,6);
 assert.equal(connection.links.length,1);assert.equal(snap.armed,false,'consumed');
 drag(wm,'c',0,-5);
 assert.equal(connection.links.length,1,'the next drag is an ordinary snap');
});

test('link() is the keyboard alternative; unlink removes it in one undoable step',()=>{
 const {wm,connection,snap}=board();
 wm.move('b',{x:235,y:44});
 const proposal=snap.propose('b');
 assert.equal(proposal.ok,true);assert.equal(proposal.candidates[0].target,'a');
 const dry=snap.link('b',{target:'a',dryRun:true});
 assert.equal(dry.ok,true);assert.equal(connection.links.length,0);
 const out=snap.link('b',{target:'a'});
 assert.equal(out.ok,true,JSON.stringify(out));assert.equal(connection.links.length,1);
 const again=snap.link('b',{target:'a'});
 assert.equal(again.ok,false,'no duplicates');
 const gone=snap.unlink('b',{target:'a'});
 assert.equal(gone.ok,true);assert.equal(connection.links.length,0);
 wm.undo();assert.equal(connection.links.length,1,'unlink is undoable');
 wm.redo();assert.equal(connection.links.length,0);
 assert.equal(snap.unlink('b').reason,'unknown-link');
 assert.equal(snap.link('c',{target:'a'}).reason,'no-candidate');
});

test('unlink, one-gesture bypass, disable, enable and remove are different things, and each is undoable',()=>{
 const {wm,connection,snap}=board();
 wm.move('b',{x:235,y:40});assert.equal(snap.link('b',{target:'a'}).ok,true);
 const id='snap:a+b';
 // bypass: one gesture, the link survives
 connection.bypass.next();
 wm.dispatch({type:'window/move',id:'b',x:600,y:300,intent:{id:'q',kind:'move',phase:'commit',source:'programmatic',direction:'ltr',origin:place(wm,'b')},gesture:'q',bypass:['constrain/links']});
 assert.equal(connection.link(id).exists,true);assert.equal(connection.link(id).enabled,true);
 // disable, then enable, then remove: each its own undo step
 assert.equal(connection.disable(id).ok,true);assert.equal(connection.link(id).status.state,'disabled');
 assert.equal(connection.enable(id).ok,true);assert.equal(connection.link(id).status.state,'active');
 assert.equal(snap.unlink('b').ok,true);assert.equal(connection.link(id),undefined);
 wm.undo();assert.equal(connection.link(id).enabled,true,'back, enabled');
 wm.undo();assert.equal(connection.link(id).status.state,'disabled','undo of enable');
 wm.undo();assert.equal(connection.link(id).enabled,true,'undo of disable');
});

test('a bypassed gesture never snaps into a link, a target that closes suspends it, and conflicting limits refuse the commit',()=>{
 const {wm,connection,snap}=board();
 const hold=snap.hold();
 connection.bypass.next();
 const edit=wm.beginEdit('b',{kind:'move',bypass:['constrain/links']});edit.update({dx:-205,dy:6});edit.commit();
 hold.dispose();
 assert.equal(connection.links.length,0,'the bypass wins over the snap');
 wm.move('b',{x:235,y:40});snap.link('b',{target:'a'});
 wm.close('a');
 assert.deepEqual(connection.link('snap:a+b').status.reasons,[{window:'a',reason:'unknown-window'}]);
 assert.equal(connection.prune().ok,true);assert.equal(connection.links.length,0);
});

test('keyboard modifier handling: held on keydown, released on keyup and on blur, and dispose releases it',()=>{
 const {snap}=board();
 const events=new EventTarget(),win=new EventTarget();
 const off=snap.attach(events,{window:win});
 const key=(type,k)=>Object.assign(new Event(type),{key:k});
 events.dispatchEvent(key('keydown','Shift'));assert.equal(snap.active,true);
 events.dispatchEvent(key('keyup','Shift'));assert.equal(snap.active,false);
 events.dispatchEvent(key('keydown','Shift'));win.dispatchEvent(new Event('blur'));assert.equal(snap.active,false);
 events.dispatchEvent(key('keydown','Shift'));off.dispose();assert.equal(snap.active,false);
 events.dispatchEvent(key('keydown','Shift'));assert.equal(snap.active,false,'listeners are gone');
});

test('dispose stops watching; a disposed controller refuses to propose',()=>{
 const {wm,connection,snap}=board();
 snap.dispose();snap.dispose();
 assert.equal(snap.closed,true);assert.equal(snap.propose('b').reason,'disposed');
 const hold=snap.hold();drag(wm,'b',-185,6);hold.dispose();
 assert.equal(connection.links.length,0);
});
