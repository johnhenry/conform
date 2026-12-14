// constrain#10: a console that spans a linked pair, and the edit options the persistent snap, the groups and the previews use.
import test from 'node:test';
import assert from 'node:assert/strict';
import {WA,near,place,desk} from './window-algebra-helpers.mjs';
import {readLinks,exportLinks,checkLinkDocument} from '../extensions/window-algebra.mjs';

const trio={editor:{x:20,y:20,width:300,height:180},preview:{x:344,y:20,width:300,height:180},console:{x:20,y:230,width:200,height:100}};
const wired=(options={})=>{
 const d=desk({windows:trio,...options});
 assert.equal(d.connection.add({id:'pair',members:['editor','preview'],gap:24,size:'width'}).ok,true);
 const out=d.connection.add({id:'under',members:['editor','console'],axis:'y',gap:16,size:'none',span:['editor','preview']});
 assert.equal(out.ok,true,JSON.stringify(out));
 return d;
};
const spans=wm=>{
 const e=place(wm,'editor'),p=place(wm,'preview'),c=place(wm,'console');
 near(c.x,e.x,'console starts where the editor does');near(c.x+c.width,p.x+p.width,'console ends where the preview does');
 near(c.y,e.y+e.height+16,'console sits below the editor');
};

test('a link can stretch its last member across other windows, and keeps doing it from every side',()=>{
 const {wm}=wired();
 spans(wm);
 wm.move('editor',{x:60,y:40});spans(wm);
 wm.resize('preview',{width:420});spans(wm);
 wm.resize('editor',{width:260});spans(wm);
 wm.move('console',{x:200,y:300});spans(wm);
});

test('span is saved with the link, exported, validated and read back',()=>{
 const {wm,connection}=wired();
 assert.deepEqual(readLinks(wm.getState()).links.find(l=>l.id==='under').span,['editor','preview']);
 assert.equal(readLinks(wm.getState()).links.find(l=>l.id==='pair').span,undefined,'no span key when there is none');
 const doc=exportLinks(wm.getState());
 assert.equal(checkLinkDocument(doc).ok,true);
 const again=desk({windows:trio});
 assert.equal(again.connection.import(doc).ok,true);
 spans(again.wm);
 const saved=wm.snapshot(),other=desk({windows:trio});
 assert.equal(other.connection.restore(saved).ok,true);
 assert.deepEqual(readLinks(other.wm.getState()).links.map(l=>l.span),[undefined,['editor','preview']]);
 for(const span of [[],'editor',['console'],['editor','editor'],[1]])assert.equal(connection.add({id:'bad',members:['editor','console'],axis:'y',span},{dryRun:true}).reason,'invalid-input',JSON.stringify(span));
 assert.equal(connection.add({id:'bad',members:['editor','console'],axis:'y',span:['ghost']},{dryRun:true}).reason,'unknown-target');
});

test('a spanned window is part of the group: it counts toward the cap and suspends the link when it closes',()=>{
 const {wm,connection}=wired();
 const link=connection.link('under');
 wm.close('preview');
 assert.deepEqual(link.status.reasons,[{window:'preview',reason:'unknown-window'}]);
 const before=place(wm,'console');wm.move('editor',{x:100});assert.deepEqual(place(wm,'console'),before,'suspended, nothing moves');
});

test('a span that cannot hold is refused with the reasons',()=>{
 const limited=Object.fromEntries(Object.entries(trio).map(([id,placement])=>[id,{placement,constraints:{minWidth:200}}]));
 const {wm,connection}=wired({windows:limited,stage:{width:700,height:600}});
 const out=connection.update('pair',{gap:400});
 assert.equal(out.ok,false);assert.equal(out.reason,'infeasible');
 assert.ok(out.detail.blockedBy.length>0);
 assert.deepEqual(place(wm,'editor'),trio.editor,'nothing changed');
});

test('dryRun reports the placements and changes nothing; history false rides with the step before; name labels the step',()=>{
 const {wm,connection}=desk();
 const log=wm.log.length,label=wm.undoLabel;
 const dry=connection.add({id:'p',members:['earth','mars'],gap:24},{dryRun:true});
 assert.equal(dry.ok,true);assert.equal(dry.dryRun,true);assert.deepEqual(dry.moved.map(m=>m.id),['mars']);
 assert.equal(connection.links.length,0);assert.equal(wm.log.length,log);assert.equal(wm.undoLabel,label);
 const bad=connection.add({id:'p',members:['earth','mars'],gap:2000},{dryRun:true});
 assert.equal(bad.ok,false);assert.equal(bad.category,'conflict');
 const quiet=connection.add({id:'p',members:['earth','mars'],gap:24},{history:false});
 assert.equal(quiet.ok,true);assert.equal(wm.undoLabel,label,'no step of its own');assert.equal(connection.links.length,1);
 const named=connection.update('p',{gap:40},{name:'Widen the gap'});
 assert.equal(named.ok,true);assert.equal(wm.undoLabel,'Widen the gap');
 wm.undo();assert.equal(connection.link('p').link.gap,24);
});

test('a gesture token joins the link edit to the drag that made it: one undo step',()=>{
 const {wm,connection}=desk();
 wm.dispatch({type:'window/move',id:'mars',x:380,y:60,gesture:'g1'});
 wm.dispatch({type:'window/move',id:'mars',x:350,y:50,gesture:'g1'});
 const out=connection.add({id:'p',members:['earth','mars'],gap:24},{gesture:'g1'});
 assert.equal(out.ok,true,JSON.stringify(out));
 assert.equal(connection.links.length,1);
 wm.undo();
 assert.equal(connection.links.length,0,'the link went with the drag');
 assert.deepEqual(place(wm,'mars'),{x:400,y:70,width:300,height:200},'and so did the move');
});
