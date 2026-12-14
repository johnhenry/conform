// constrain#6: link edits are manager history, and links are saved with the workspace.
import test from 'node:test';
import assert from 'node:assert/strict';
import {WA,place,desk,assertLinked} from './window-algebra-helpers.mjs';
import {checkLinkDocument,readLinks,exportLinks,LINK_VERSION} from '../extensions/window-algebra.mjs';

const at=wm=>['earth','mars'].map(id=>place(wm,id));
const ignore=['window/focus','window/blur','window/raise','window/lower'];

test('a link edit and the placements it caused are one undo step, and so are redo, enable, update and remove',()=>{
 const {wm,connection}=desk({history:{ignore}});
 const start=wm.getState(),apart=at(wm);
 connection.add({id:'pair',members:['earth','mars'],gap:24});
 assert.equal(wm.undoLabel,'Link windows');
 wm.focus('mars');wm.raise('earth');
 assert.equal(wm.undoLabel,'Link windows','focus and stacking are not steps (native filtering)');
 const linked=at(wm);
 wm.undo();
 assert.deepEqual(at(wm),apart);assert.equal(connection.links.length,0);
 assert.equal(wm.getState().config.rules.length,0);
 wm.redo();
 assert.deepEqual(at(wm),linked);assert.deepEqual(connection.links.map(l=>l.id),['pair']);
 connection.update('pair',{gap:60});assert.equal(wm.undoLabel,'Change link');assertLinked(wm,{gap:60});
 wm.undo();assertLinked(wm);assert.equal(connection.link('pair').link.gap,24);
 connection.disable('pair');assert.equal(wm.undoLabel,'Disable link');wm.undo();assert.equal(connection.link('pair').enabled,true);
 connection.remove('pair');assert.equal(wm.undoLabel,'Unlink windows');wm.undo();assert.equal(connection.links.length,1);
 wm.undo();
 assert.equal(wm.getState().config.rules.length,0);assert.ok(start);
});

test('a drag of a linked window and everything it moved is one step; undo and redo keep the link',()=>{
 const {wm,connection}=desk({link:true,history:{ignore}});
 const before=at(wm);
 const g={id:'g',kind:'move',origin:place(wm,'earth'),source:'mouse',direction:'ltr'};
 for(const [phase,x] of [['start',50],['update',90],['update',130],['commit',130]])connection.dispatch({type:'window/move',id:'earth',x,y:40,gesture:'g',intent:{...g,phase}});
 assertLinked(wm);
 wm.undo();
 assert.deepEqual(at(wm),before);assert.equal(wm.undoLabel,'Link windows');
 wm.redo();assertLinked(wm);assert.equal(place(wm,'earth').x,130);
 assert.deepEqual(WA.replay(wm.origin,wm.log,wm.extensions),wm.getState(),'replay lands on the live state');
});

test('a cancelled gesture, a refused edit and a rolled-back transaction leave no step and no link',()=>{
 const {wm,connection}=desk({link:true});
 const state=wm.getState(),log=wm.log.length,undo=wm.undoLabel;
 const edit=wm.beginEdit('earth',{kind:'move'});edit.update({dx:200,dy:50});edit.cancel();
 assert.equal(wm.undoLabel,undo);assert.deepEqual(at(wm).map(r=>r.x),[state.windows.earth.placement.x,state.windows.mars.placement.x]);
 const bad=connection.add({id:'z',members:['earth','nobody']});
 assert.equal(bad.ok,false);assert.equal(connection.link('z'),undefined);
 assert.equal(wm.undoLabel,undo);assert.ok(log<=wm.log.length);
});

test('the links round trip through a snapshot, JSON and a fresh manager with their ids, members and enabled state',()=>{
 const a=desk({link:true,windows:{earth:{x:20,y:40,width:300,height:200},mars:{x:400,y:70,width:300,height:200},moon:{x:20,y:300,width:100,height:100}}});
 a.connection.add({id:'off',members:['earth','moon'],axis:'y',gap:8,size:'none',align:'end',enabled:false});
 const saved=a.wm.snapshot();
 assert.doesNotThrow(()=>structuredClone(saved));
 const json=JSON.stringify(saved);
 assert.doesNotMatch(json,/function|Symbol|HTMLElement|undefined/);
 const b=desk({windows:{}});
 const out=b.connection.restore(json);
 assert.equal(out.ok,true);assert.deepEqual(out.links,['pair','off']);
 assert.deepEqual(b.connection.export(),a.connection.export());
 assert.deepEqual(b.wm.snapshot(),saved);
 assert.equal(b.connection.link('off').enabled,false);assert.equal(b.connection.link('pair').enabled,true);
 b.wm.move('earth',{x:150,y:100});assertLinked(b.wm);
 // restoring is one step; undo takes the whole workspace (and its links) back
 b.wm.undo();assert.equal(b.connection.links.length,2,'undo took the move');
 b.wm.undo();assert.equal(b.connection.links.length,0,'undo took the whole restored workspace, links included');
 // an object works as well as a string, and the same document through export/import
 const c=desk({windows:a.wm.getState().windows&&{earth:{x:5,y:5,width:50,height:50},mars:{x:90,y:5,width:50,height:50},moon:{x:5,y:90,width:50,height:50}}});
 const imported=c.connection.import(a.connection.export());
 assert.equal(imported.ok,true);assert.deepEqual(c.connection.links.map(l=>l.id),['pair','off']);
 assertLinked(c.wm);
 assert.equal(c.connection.import(a.connection.export(),{mode:'merge'}).ok,true);assert.equal(c.connection.links.length,2);
 assert.equal(c.connection.import({...a.connection.export(),links:[a.connection.export().links[1]]}).ok,true);assert.deepEqual(c.connection.links.map(l=>l.id),['off']);
});

test('a link whose member is missing after a restore is suspended, never dropped, and resumes when the window returns',()=>{
 const a=desk({link:true});
 a.wm.close('mars');
 const out=desk({windows:{}}).connection;
 const b=desk({windows:{}});
 const restored=b.connection.restore(a.wm.snapshot());
 assert.equal(restored.ok,true);
 assert.deepEqual(restored.suspended,[{id:'pair',reasons:[{window:'mars',reason:'unknown-window'}]}]);
 b.wm.create({id:'mars',mode:'floating',placement:{x:400,y:70,width:300,height:200}});
 assert.equal(b.connection.link('pair').status.state,'active');
 assert.ok(out);
});

test('stale, future and malformed link data refuse the restore and preserve both the manager and the links',()=>{
 const a=desk({link:true});
 const good=a.wm.snapshot();
 const withApp=app=>{const s=structuredClone(good);s.config.rules[0].match.app=app;return s;};
 const payload=a.wm.getState().config.rules[0].match.app;
 const prefix=payload.slice(0,payload.indexOf('{'));
 const data=JSON.parse(payload.slice(prefix.length));
 const cases={
  'unsupported-version':withApp(prefix+JSON.stringify({...data,v:0})),
  'future-version':withApp(prefix+JSON.stringify({...data,v:2})),
  malformed:[withApp(prefix+'{nope'),withApp(prefix+JSON.stringify({...data,members:['earth']})),withApp(prefix+JSON.stringify({...data,gap:'24px'})),withApp(prefix+JSON.stringify({...data,extra:1})),withApp(prefix+JSON.stringify({v:1})),withApp('@johnhenry/constrain/window-algebra:42'),withApp('nothing')],
 };
 const target=desk({link:{id:'keep',members:['earth','mars'],gap:10}});
 for(const [reason,list] of Object.entries(cases))for(const bad of [].concat(list)){
  const state=target.wm.getState(),links=JSON.stringify(target.connection.export()),log=target.wm.log.length;
  const out=target.connection.restore(bad);
  assert.equal(out.ok,false);assert.equal(out.outcome,'rejected');assert.equal(out.reason,reason,JSON.stringify(out));assert.equal(out.category,'invalid');
  assert.equal(target.wm.getState(),state,'the manager is untouched');assert.equal(JSON.stringify(target.connection.export()),links);assert.equal(target.wm.log.length,log);
 }
 for(const junk of ['{nope','[]','3',null,{version:99},{config:{rules:'x'}}]){
  const state=target.wm.getState(),out=target.connection.restore(junk);
  assert.equal(out.ok,false);assert.equal(target.wm.getState(),state);assert.ok(['malformed','invalid-json','invalid-state','future-version'].includes(out.reason),out.reason);
 }
});

test('links documents are versioned plain data: stale and future versions and malformed documents are refused',()=>{
 const doc=desk({link:true}).connection.export();
 assert.equal(doc.version,LINK_VERSION);assert.equal(doc.kind,'constrain/window-algebra/links');
 assert.equal(checkLinkDocument(doc).ok,true);
 assert.deepEqual([checkLinkDocument({...doc,version:0}).reason,checkLinkDocument({...doc,version:7}).reason,checkLinkDocument({...doc,version:'1'}).reason,checkLinkDocument({}).reason,checkLinkDocument(null).reason],['unsupported-version','future-version','malformed','malformed','malformed']);
 assert.equal(checkLinkDocument({...doc,links:[doc.links[0],doc.links[0]]}).reason,'malformed');
 assert.equal(checkLinkDocument({...doc,links:[{...doc.links[0],members:()=>1}]}).reason,'malformed','callbacks are never accepted');
 const {connection}=desk();
 const missing=connection.import({...doc,links:[{...doc.links[0],members:['earth','ghost']}]});
 assert.equal(missing.reason,'unknown-target');assert.equal(connection.links.length,0);
 assert.equal(connection.import(doc,{mode:'sideways'}).reason,'invalid-input');
});

test('a link read from state is frozen data; unreadable carriers are reported, not thrown',()=>{
 const {wm}=desk({link:true});
 const read=readLinks(wm.getState());
 assert.equal(Object.isFrozen(read.links[0]),true);assert.equal(read.problems.length,0);
 const broken=WA.update(wm.getState(),{type:'rule/add',rule:{id:'constrain/link:x',match:{app:'@johnhenry/constrain/window-algebra:{'}}}).state;
 assert.equal(readLinks(broken).problems[0].reason,'malformed');assert.equal(readLinks(broken).links.length,1);
 assert.deepEqual(readLinks({}).links,[]);
 assert.equal(exportLinks(wm.getState()).links.length,1);
});

test('clone and reset keep the links the workspace has; undo after a restore and replay agree',()=>{
 const {wm,floating,connection}=desk({link:true});
 const copy=wm.clone();
 assert.equal(readLinks(copy.getState()).links.length,1);
 copy.move('earth',{x:300});assertLinked(copy);
 wm.move('earth',{x:200,y:100});
 const saved=wm.snapshot();
 wm.move('earth',{x:50,y:50});
 assert.equal(connection.restore(saved).ok,true);
 assert.equal(place(wm,'earth').x,200);
 wm.undo();assert.equal(place(wm,'earth').x,50);assertLinked(wm);
 assert.deepEqual(WA.replay(wm.origin,wm.log,wm.extensions),wm.getState());
 wm.reset();assert.equal(connection.links.length,0,'the baseline is the state the manager was created with');
});
