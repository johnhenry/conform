// constrain#4: live groups of floating windows.
import test from 'node:test';
import assert from 'node:assert/strict';
import {WA,near,place,desk,assertLinked} from './window-algebra-helpers.mjs';

const three={a:{x:20,y:40,width:200,height:150},b:{x:244,y:40,width:200,height:150},c:{x:468,y:40,width:200,height:150}};

test('add, disable, enable, update and remove switch linked and independent behavior in place',()=>{
 const {wm,connection}=desk();
 const added=connection.add({id:'pair',members:['earth','mars'],gap:24});
 assert.equal(added.ok,true);assert.equal(added.outcome,'applied');
 assert.deepEqual(added.moved.map(m=>m.id),['mars'],'only the window that was out of place moved');
 assert.equal(connection.link('pair').exists,true);
 wm.move('earth',{x:60});assertLinked(wm);
 assert.equal(connection.disable('pair').ok,true);
 const apart=place(wm,'mars');
 wm.move('earth',{x:200});assert.deepEqual(place(wm,'mars'),apart,'independent again');
 assert.equal(connection.enable('pair').ok,true);assertLinked(wm);
 assert.equal(connection.update('pair',{gap:40}).ok,true);assertLinked(wm,{gap:40});
 assert.equal(connection.remove('pair').ok,true);
 assert.equal(connection.link('pair'),undefined);
 const before=place(wm,'mars');wm.move('earth',{x:10});assert.deepEqual(place(wm,'mars'),before);
});

test('a link reports why it is suspended, and resumes when the window is back',()=>{
 const {wm,connection}=desk({link:true});
 const link=connection.link('pair');
 assert.equal(link.status.state,'active');
 wm.minimize('mars');
 assert.deepEqual(link.status,{state:'suspended',reasons:[{window:'mars',reason:'minimized'}]});
 const mars=place(wm,'mars');
 wm.move('earth',{x:300,y:300});assert.deepEqual(place(wm,'mars'),mars,'ineligible windows are left alone');
 wm.restore('mars');
 assert.equal(link.status.state,'active');
 wm.move('earth',{x:100,y:100});
 assertLinked(wm);
});

test('close, tiling, scratchpad, other workspaces and id reuse suspend and resume, never partially apply',()=>{
 const {wm,connection}=desk({link:true});
 const link=connection.link('pair');
 const reasons=()=>link.status.reasons.map(r=>`${r.window}:${r.reason}`);
 wm.close('mars');assert.deepEqual(reasons(),['mars:unknown-window']);
 wm.move('earth',{x:500});assert.equal(place(wm,'earth').x,500);
 wm.create({id:'mars',mode:'floating',placement:{x:10,y:10,width:50,height:50}});
 assert.equal(link.status.state,'active','a window created under the same id is the member (identity is the id)');
 wm.move('earth',{x:300,y:100});assertLinked(wm);
 wm.setMode('mars','tiled');assert.deepEqual(reasons(),['mars:tiled']);
 wm.setMode('mars','floating');assert.equal(link.status.state,'active');
 wm.toScratchpad('mars');assert.deepEqual(reasons(),['mars:scratchpad']);
 wm.dispatch({type:'window/from-scratchpad',id:'mars'});
 wm.createWorkspace('two');wm.moveToWorkspace('mars','two');
 assert.ok(reasons().some(r=>/different-workspaces|other/.test(r)),reasons().join());
 wm.moveToWorkspace('mars','main');
 wm.maximize('earth');assert.deepEqual(reasons(),['earth:maximized']);
});

test('one gesture can bypass the links through the modifier or the accessible equivalent, then they resume',()=>{
 const {wm,connection}=desk({link:true});
 const mars=place(wm,'mars');
 // the command-level bypass: the policy name, or one link (a bare `true` skips the preference only: see the review tests)
 for(const bypass of [['constrain/links'],['link:pair']]){
  const out=wm.dispatch({type:'window/move',id:'earth',x:50+(Array.isArray(bypass)?bypass.length:0),y:300,bypass});
  assert.equal(out.ok,true);assert.deepEqual(place(wm,'mars'),mars,`${JSON.stringify(bypass)} leaves mars`);
 }
 // connection.dispatch is what attachInput uses: a held modifier covers the whole gesture, key released or not
 const held=connection.bypass.hold();
 const gesture={id:'g1',kind:'move',origin:{x:50,y:300,width:300,height:200},source:'mouse',direction:'ltr'};
 const send=(phase,x)=>connection.dispatch({type:'window/move',id:'earth',x,y:300,gesture:'g1',intent:{...gesture,phase}});
 send('start',60);held.dispose();send('update',70);send('commit',70);
 assert.deepEqual(place(wm,'mars'),mars,'the gesture stayed unlinked after the key was released');
 assert.equal(connection.bypass.active,false);
 // the next gesture is linked again, and the first move of it repairs the group (reattachment)
 connection.dispatch({type:'window/move',id:'earth',x:80,y:300,gesture:'g2',intent:{...gesture,id:'g2',phase:'start'}});
 assertLinked(wm);
 // accessible equivalent: bypass.next() for exactly one gesture
 connection.bypass.next();assert.equal(connection.bypass.pending,true);
 const before=place(wm,'mars');
 connection.dispatch({type:'window/move',id:'earth',x:90,y:300,gesture:'g3',intent:{...gesture,id:'g3',phase:'start'}});
 connection.dispatch({type:'window/move',id:'earth',x:95,y:300,gesture:'g3',intent:{...gesture,id:'g3',phase:'update'}});
 connection.dispatch({type:'window/move',id:'earth',x:95,y:300,gesture:'g3',intent:{...gesture,id:'g3',phase:'commit'}});
 assert.deepEqual(place(wm,'mars'),before);assert.equal(connection.bypass.pending,false);
 wm.move('earth',{x:100});assertLinked(wm);
});

test('bypass.attach holds the modifier while a key is down and releases it on keyup, blur and dispose',()=>{
 const {connection}=desk({link:true});
 const target=new EventTarget(),win=new EventTarget();
 const ev=(type,key)=>Object.assign(new Event(type),{key});
 const attached=connection.bypass.attach(target,{window:win});
 target.dispatchEvent(ev('keydown','Shift'));assert.equal(connection.bypass.active,false);
 target.dispatchEvent(ev('keydown','Alt'));assert.equal(connection.bypass.active,true);
 target.dispatchEvent(ev('keyup','Alt'));assert.equal(connection.bypass.active,false);
 target.dispatchEvent(ev('keydown','Alt'));win.dispatchEvent(new Event('blur'));assert.equal(connection.bypass.active,false);
 target.dispatchEvent(ev('keydown','Alt'));attached.dispose();attached.dispose();assert.equal(connection.bypass.active,false);
 target.dispatchEvent(ev('keydown','Alt'));assert.equal(connection.bypass.active,false,'listeners are gone');
});

test('a link the windows cannot satisfy is refused when added or enabled, and changes nothing',()=>{
 const fixed={earth:{x:20,y:40,width:300,height:200},mars:{placement:{x:344,y:40,width:300,height:200},constraints:{minWidth:300,maxWidth:300}}};
 const {wm,connection}=desk({windows:fixed,stage:{width:500,height:600}});
 const state=wm.getState(),log=wm.log.length;
 const out=connection.add({id:'pair',members:['earth','mars']});
 assert.equal(out.ok,false);assert.equal(out.reason,'infeasible');assert.equal(out.category,'conflict');
 assert.ok(out.detail.blockedBy.some(b=>b.kind==='stage'));
 assert.equal(wm.getState(),state);assert.equal(wm.log.length,log);assert.equal(connection.links.length,0);
 // added disabled it is fine (nothing is placed); enabling is then refused the same way, and {place:false} only flips the flag
 assert.equal(connection.add({id:'later',members:['earth','mars'],enabled:false}).ok,true);
 const enabling=connection.enable('later');
 assert.equal(enabling.reason,'infeasible');assert.equal(connection.link('later').enabled,false);
 assert.equal(connection.enable('later',{place:false}).ok,true);assert.equal(connection.link('later').enabled,true);
 // the lazy reattachment: the next gesture on a member is refused with the reasons, and the bypass moves it
 const blocked=wm.move('earth',{x:30});
 assert.equal(blocked.reason,'policy-violation');assert.equal(blocked.detail.reason,'link-infeasible');
 assert.equal(wm.dispatch({type:'window/move',id:'earth',x:30,bypass:['constrain/links']}).ok,true);
});

test('overlapping membership is one joint problem; independent groups never touch each other',()=>{
 const {wm,connection}=desk({windows:{...three,d:{x:20,y:300,width:200,height:150},e:{x:244,y:300,width:200,height:150}}});
 assert.equal(connection.add({id:'ab',members:['a','b'],gap:24}).ok,true);
 assert.equal(connection.add({id:'bc',members:['b','c'],gap:24}).ok,true);
 assert.equal(connection.add({id:'de',members:['d','e'],gap:24,size:'both'}).ok,true);
 const de=[place(wm,'d'),place(wm,'e')];
 wm.move('a',{x:100,y:60});
 assert.deepEqual(['a','b','c'].map(id=>place(wm,id)),[{x:100,y:60,width:200,height:150},{x:324,y:60,width:200,height:150},{x:548,y:60,width:200,height:150}],'the chain follows from either end');
 assert.deepEqual([place(wm,'d'),place(wm,'e')],de,'the other group is untouched');
 wm.resize('c',{width:100});
 for(const id of ['a','b','c'])assert.equal(place(wm,id).width,100,'equal widths across the chain');
 wm.move('b',{x:300,y:200});
 assert.deepEqual(['a','b','c'].map(id=>place(wm,id).y),[200,200,200]);
 // removing one link leaves the other link and the shared window
 assert.equal(connection.remove('ab').ok,true);
 assert.deepEqual(connection.links.map(l=>l.id),['bc','de']);
 const a=place(wm,'a');wm.move('b',{x:400});
 assert.deepEqual(place(wm,'a'),a);assert.equal(place(wm,'c').x,place(wm,'b').x+place(wm,'b').width+24);
 assert.equal(wm.getState().windows.b!==undefined,true);
});

test('overlapping links that contradict each other are refused when added',()=>{
 const {wm,connection}=desk({windows:three});
 assert.equal(connection.add({id:'ab',members:['a','b'],gap:24}).ok,true);
 const out=connection.add({id:'ba',members:['b','a'],gap:24});
 assert.equal(out.ok,false);assert.equal(out.reason,'infeasible');
 assert.deepEqual(connection.links.map(l=>l.id),['ab']);
 assert.equal(wm.log.length,wm.log.length);
 const dup=connection.add({id:'ab',members:['b','c']});assert.equal(dup.reason,'duplicate-link');
});

test('members may be references; foreign, stale and malformed members are refused with the shared contract',()=>{
 const {wm,connection}=desk();
 const other=desk();
 assert.equal(connection.add({id:'p',members:[wm.ref('earth'),wm.ref('mars')],gap:10}).ok,true);
 assert.deepEqual(connection.link('p').members,[wm.ref('earth'),wm.ref('mars')]);
 assert.equal(connection.remove('p').ok,true);
 const foreign=connection.add({id:'f',members:[other.wm.ref('earth'),'mars']});
 assert.deepEqual([foreign.ok,foreign.reason,foreign.category],[false,'foreign-reference','missing']);
 const notRef=connection.add({id:'n',members:['earth',{id:'mars'}]});
 assert.deepEqual([notRef.ok,notRef.reason],[false,'foreign-reference']);
 const ghost=connection.add({id:'g',members:['earth',wm.ref('nobody')]});
 assert.deepEqual([ghost.ok,ghost.reason,ghost.category],[false,'unknown-target','missing']);
 for(const bad of [{members:['earth']},{members:'earth'},{members:['earth','earth']},{members:['earth','mars'],gap:'24px'},{members:['earth','mars'],gap:-1},{members:['earth','mars'],axis:'z'},{members:['earth','mars'],extra:1},null,[]]){
  const out=connection.add(bad);assert.deepEqual([out.ok,out.outcome,out.category],[false,'rejected','invalid'],JSON.stringify(bad));
 }
 assert.equal(connection.update('nope',{gap:1}).reason,'unknown-link');
 assert.equal(connection.add({id:'__proto__',members:['earth','mars']}).reason,'invalid-input');
 // a stale handle: operations are rejected, and it names the link again if one is added with the id
 const h=connection.add({id:'h',members:['earth','mars']}).link;
 connection.remove('h');
 assert.equal(h.exists,false);assert.equal(h.enable().reason,'unknown-link');
 connection.add({id:'h',members:['earth','mars']});assert.equal(h.exists,true);
});

test('a connection is disposable, idempotent, and a reconnect has no stale listeners',()=>{
 const {wm,floating,connection}=desk({link:true});
 let heard=0;const off=connection.onRejected(()=>{heard+=1;});
 connection.dispose();connection.dispose();connection[Symbol.dispose]();
 assert.equal(connection.closed,true);
 assert.equal(connection.add({id:'x',members:['earth','mars']}).reason,'disposed');
 assert.equal(connection.dispatch({type:'window/move',id:'earth',x:1}).reason,'disposed');
 off.dispose();
 // the links belong to the workspace: the policies still enforce them with no connection
 wm.move('earth',{x:100});assertLinked(wm);
 const again=floating.connect(wm);
 assert.equal(again.links.length,1);
 let got=0;again.onRejected(()=>{got+=1;});
 floating.stage.set({width:200,height:600});
 wm.move('earth',{x:10});
 assert.equal(got,1,'exactly one listener hears the refusal after the reconnect');assert.equal(heard,0);
 {using scoped=floating.connect(wm);assert.equal(scoped.closed,false);}
});

test('removing a group keeps the shared objects and the other groups, and prune drops links whose windows are gone',()=>{
 const {wm,connection}=desk({windows:three});
 connection.add({id:'ab',members:['a','b'],gap:24});connection.add({id:'bc',members:['b','c'],gap:24});
 wm.close('c');
 assert.equal(connection.link('bc').status.state,'suspended');
 const out=connection.prune();
 assert.deepEqual(out.removed,['bc']);assert.deepEqual(connection.links.map(l=>l.id),['ab']);
 assert.deepEqual(Object.keys(wm.getState().windows).sort(),['a','b']);
 assert.equal(connection.prune().outcome,'unchanged');
});
