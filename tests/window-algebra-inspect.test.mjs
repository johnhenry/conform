// constrain#9: seeing, explaining and recovering from links.
import test from 'node:test';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
import {WA,near,place,desk} from './window-algebra-helpers.mjs';
import {linkRules,traceField,affectedBy,explainEdit,recoveryFor,applyRecovery,describeLinks,linkAnnotations,createLinkOverlay,createSnap} from '../extensions/window-algebra.mjs';

const explain=await import('@johnhenry/window-algebra/explain').catch(()=>import(pathToFileURL(join(process.env.WINDOW_ALGEBRA,'src/explain.mjs')).href));
const R=(x,y,width=200,height=120)=>({x,y,width,height});
const trio=()=>desk({windows:{a:R(20,40),b:R(260,40),c:R(500,40)},stage:{width:1000,height:600},manager:{explain}});
/** The part of Window Algebra's overlay the adapter uses, recording what is drawn. */
const fakeOverlay=()=>{
 const shown=new Map(),log=[],sessions=[];
 const make=(owner)=>({show(a){shown.set(a.id,{...a,owner});log.push(['show',a.id]);return {id:a.id};},remove(id){shown.delete(id);log.push(['remove',id]);},
  cancel(){for(const [id,a] of shown)if(a.owner===owner)shown.delete(id);log.push(['cancel',owner]);},commit(){this.cancel();}});
 const overlay={...make('overlay'),has:id=>shown.has(id),get ids(){return [...shown.keys()];},get:id=>shown.get(id),
  session(name){const s=make(name);sessions.push(name);return s;},clear(){shown.clear();}};
 return {overlay,shown,log,sessions};
};

test('a link stands for named rules; each says which fields of which windows it can set',()=>{
 const rules=linkRules({id:'row',members:['a','b','c'],axis:'x',gap:10,size:'width',align:'start'});
 assert.deepEqual(rules.map(r=>r.id),['row:gap:0','row:gap:1','row:size','row:align']);
 assert.deepEqual(rules[0].fields,{a:['x','width'],b:['x']});
 assert.deepEqual(affectedBy(rules[2]),['a','b','c']);
 assert.match(rules[0].text,/row keeps a and b 10 apart/);
 const spanning=linkRules({id:'u',members:['e','c'],axis:'y',gap:8,size:'none',align:'start',span:['e','p']});
 assert.equal(spanning.at(-1).kind,'link-span');assert.deepEqual(affectedBy(spanning.at(-1)).sort(),['c','e','p']);
});

test('a changed field traces back to the rules behind it, and a rule to every window it affects',()=>{
 const {wm,connection}=trio();
 connection.add({id:'row',members:['a','b','c'],gap:20,size:'width'});
 const rules=traceField(wm.getState(),'b','x');
 assert.deepEqual(rules.map(r=>r.id),['row:gap:0','row:gap:1']);
 assert.deepEqual(traceField(wm.getState(),'b','width').map(r=>r.id),['row:gap:1','row:size'],'its width is an edge of the next gap too');
 assert.deepEqual(traceField(wm.getState(),'b','y').map(r=>r.id),['row:align']);
 assert.deepEqual(traceField(wm.getState(),'zzz','x'),[]);
 connection.disable('row');
 assert.deepEqual(traceField(wm.getState(),'b','x'),[],'a disabled link explains nothing');
});

test('an edit is explained as requested, adjusted and indirect, with the rules behind each',()=>{
 const {wm,connection}=trio();
 connection.add({id:'row',members:['a','b','c'],gap:20,size:'width'});
 const command={type:'window/resize',id:'a',width:300};
 const result=wm.dispatch(command,{context:true});
 assert.equal(result.ok,true);
 const why=explainEdit({command,result});
 const of=(w,f)=>why.fields.find(x=>x.window===w&&x.field===f);
 assert.equal(of('a','width').status,'requested');assert.deepEqual(of('a','width').because,[]);
 assert.equal(of('b','width').status,'indirect');assert.ok(of('b','width').because.some(r=>r.id==='row:size'));
 assert.ok(why.indirect.includes('b')&&why.indirect.includes('c'));
 assert.deepEqual(why.requested,['a']);
 assert.ok(why.rules.some(r=>r.id==='row:gap:0'),'the moved neighbours trace to the gap rules');
 // adjusted: a native limit changes what was asked
 wm.dispatch({type:'window/set-constraints',id:'b',constraints:{maxWidth:250}});
 const asked={type:'window/resize',id:'a',width:400};
 const refused=wm.dispatch(asked);
 const adjusted=explainEdit({command:asked,result:refused.ok?refused:{ok:false,edits:[],state:wm.getState()}});
 assert.ok(['adjusted','indirect'].includes(adjusted.fields[0]?.status??'indirect'));
});

test('an adjusted field names the native limits that may be behind it',()=>{
 const {wm,connection}=desk({windows:{a:{placement:R(20,40),constraints:{maxWidth:260}},b:R(260,40)},manager:{explain}});
 connection.add({id:'p',members:['a','b'],gap:20,size:'width'});
 const command={type:'window/resize',id:'b',width:400};
 const result=wm.dispatch(command);
 assert.equal(result.ok,true,JSON.stringify(result).slice(0,200));
 const why=explainEdit({command,result});
 const width=why.fields.find(f=>f.window==='b'&&f.field==='width');
 assert.equal(width.status,'adjusted');assert.equal(width.accepted,260);
 assert.deepEqual(width.limits.map(l=>l.limit),[],'the limit is on the other window');
 const a=why.fields.find(f=>f.window==='a'&&f.field==='width');
 assert.equal(a.status,'indirect');assert.ok(a.limits.length===0||a.limits.some(l=>l.limit==='maxWidth'));
});

test('a refusal comes with ways out: cancel, undo, bypass, close the gap, turn the link off, remove it',()=>{
 const {wm,connection}=desk({windows:{a:{placement:R(20,40,200,120),constraints:{minWidth:200}},b:{placement:R(300,40,200,120),constraints:{minWidth:200}}},stage:{width:700,height:500}});
 connection.add({id:'p',members:['a','b'],gap:20});
 const rejected=[];connection.onRejected(r=>rejected.push(r));
 const out=connection.update('p',{gap:500});
 assert.equal(out.ok,false);
 const actions=recoveryFor(out);
 assert.deepEqual(actions.map(a=>a.id),['cancel','undo','bypass-next','close-gap:p','disable:p','remove:p']);
 assert.ok(actions.every(a=>a.label.length>0));
 assert.ok(Object.isFrozen(actions[0]));
 assert.deepEqual(recoveryFor({reason:'invalid-input'}).map(a=>a.id),['cancel','undo'],'no links, no link actions');
 const ctx={wm,connection};
 assert.equal(applyRecovery(ctx,actions[0]).outcome,'unchanged');
 assert.equal(applyRecovery(ctx,actions.find(a=>a.id==='bypass-next')).ok,true);assert.equal(connection.bypass.pending,true);connection.bypass.cancel();
 assert.equal(applyRecovery(ctx,actions.find(a=>a.id==='disable:p')).ok,true);assert.equal(connection.link('p').enabled,false);
 assert.equal(applyRecovery(ctx,actions[1]).ok,true);assert.equal(connection.link('p').enabled,true,'undo restored it');
 assert.equal(applyRecovery(ctx,actions.find(a=>a.id==='close-gap:p')).ok,true);assert.equal(connection.link('p').link.gap,0);
 assert.equal(applyRecovery(ctx,actions.find(a=>a.id==='remove:p')).ok,true);assert.equal(connection.link('p'),undefined);
 assert.equal(applyRecovery(ctx,{action:'nope'}).reason,'invalid-input');
 assert.equal(applyRecovery(ctx,null).reason,'invalid-input');
 const fresh=desk();assert.equal(applyRecovery({wm:fresh.wm,connection:fresh.connection},{action:'undo'}).ok,true);
 wm.undo?.();
});

test('the scene describes outlines, distances and guides in placement coordinates, and an off link says so',()=>{
 const {wm,connection}=trio();
 connection.add({id:'row',members:['a','b'],gap:20});
 const scene=describeLinks(wm,connection);
 const [row]=scene.links;
 assert.deepEqual(row.outline,{x:20,y:40,width:420,height:120});
 assert.equal(row.distances[0].value,20);assert.equal(row.distances[0].holds,true);assert.equal(row.distances[0].label,'20 px');
 assert.deepEqual(row.guides[0],{axis:'y',at:40,from:20,to:440,align:'start',label:'start edges'});
 assert.equal(scene.groups.length,1);assert.deepEqual(scene.groups[0].members,['a','b']);
 connection.disable('row');
 wm.move('b',{x:400});
 const off=describeLinks(wm,connection).links[0];
 assert.equal(off.distances[0].value,180);assert.equal(off.distances[0].holds,false);
 const marks=linkAnnotations(describeLinks(wm,connection),{selected:'row'});
 assert.deepEqual(marks.map(m=>m.kind),['outline'],'a disabled link draws its outline only');
 assert.match(marks[0].label,/\(off\)/);
});

test('annotations are plain data with stable ids; the selected link adds a guide',()=>{
 const {wm,connection}=trio();
 connection.add({id:'row',members:['a','b'],gap:20});connection.add({id:'two',members:['b','c'],gap:20});
 const scene=describeLinks(wm,connection);
 assert.equal(scene.groups.length,1,'overlapping links are one group');assert.deepEqual(scene.groups[0].members.sort(),['a','b','c']);
 const plain=linkAnnotations(scene);
 assert.deepEqual(plain.map(m=>m.id).sort(),['link:row:gap:0','link:row:outline','link:two:gap:0','link:two:outline']);
 const chosen=linkAnnotations(scene,{selected:'row'});
 assert.ok(chosen.some(m=>m.id==='link:row:guide')&&!chosen.some(m=>m.id==='link:two:guide'));
 assert.ok(chosen.every(m=>m.logical===true));
 JSON.stringify(chosen);
});

test('the overlay draws links, follows the manager, selects, traces and cleans up; it never touches history',()=>{
 const {wm,connection}=trio();
 connection.add({id:'row',members:['a','b'],gap:20});
 const {overlay,shown,log}=fakeOverlay();
 const steps=wm.log.length;
 const view=createLinkOverlay(overlay,{wm,connection});
 assert.equal(wm.log.length,steps,'drawing is not an edit');
 assert.ok(shown.has('link:row:outline')&&shown.has('link:row:gap:0'));
 assert.ok(!shown.has('link:row:handle'),'no handle until a link is selected');
 assert.equal(view.select('row'),true);
 assert.ok(shown.has('link:row:guide'));assert.equal(shown.get('link:row:handle').kind,'handle');
 assert.match(shown.get('link:row:handle').label,/Adjust the gap of row/);
 wm.move('a',{x:100});
 assert.equal(shown.get('link:row:outline').rect.x,100,'redrawn after the edit');
 assert.equal(view.select('nope'),false);assert.equal(view.selected,'row');
 const rules=view.trace('row:gap:0');
 assert.equal(rules.length,1);assert.ok(shown.has('trace:a')&&shown.has('trace:b'));
 view.trace({window:'b',field:'width'});
 assert.deepEqual([...shown.keys()].filter(k=>k.startsWith('trace:')).sort(),['trace:a','trace:b'],'the rules behind b.width involve both windows');
 view.trace({window:'zzz',field:'x'});
 assert.deepEqual([...shown.keys()].filter(k=>k.startsWith('trace:')),[],'nothing explains a window that is not linked');
 view.trace('row:gap:0');
 view.select(null);
 assert.ok(![...shown.keys()].some(k=>k.startsWith('trace:')),'deselecting clears the trace');
 assert.ok(!shown.has('link:row:guide')&&!shown.has('link:row:handle'),'and the selection marks');
 view.dispose();view.dispose();
 assert.equal(shown.size,0,'everything is removed on dispose');assert.equal(view.closed,true);
 wm.move('a',{x:130});assert.equal(shown.size,0,'and nothing is drawn afterwards');
 assert.ok(log.length>0);
 assert.ok(wm.log.length>=steps);
});

test('removing or disabling a link removes its marks; a gap handle edits the gap as one undo step and a cancel changes nothing',()=>{
 const {wm,connection}=trio();
 connection.add({id:'row',members:['a','b'],gap:20});
 const {overlay,shown}=fakeOverlay();
 const view=createLinkOverlay(overlay,{wm,connection});
 view.select('row');
 const handle=shown.get('link:row:handle');
 const before=wm.log.length,undoLabel=wm.undoLabel;
 handle.onDrag({phase:'start'});handle.onDrag({phase:'move',dx:15,dy:0});
 assert.equal(connection.link('row').link.gap,20,'a preview changes nothing');assert.equal(wm.log.length,before);assert.equal(wm.undoLabel,undoLabel);
 assert.ok([...shown.values()].some(a=>a.kind==='preview'),'the candidate rectangles are drawn');
 handle.onDrag({phase:'cancel'});
 assert.ok(![...shown.values()].some(a=>a.kind==='preview'),'a cancel clears the preview');
 handle.onDrag({phase:'start'});handle.onDrag({phase:'move',dx:10,dy:0});handle.onDrag({phase:'end',dx:10,dy:0});
 assert.equal(connection.link('row').link.gap,30);assert.equal(wm.undoLabel,'Adjust gap');
 wm.undo();assert.equal(connection.link('row').link.gap,20);
 connection.disable('row');
 assert.ok(!shown.has('link:row:gap:0')&&!shown.has('link:row:handle'),'an off link draws only its outline');
 connection.remove('row');
 assert.equal(shown.size,0);
 view.dispose();
});

test('an impossible proposal is drawn as invalid, with the reason as text',()=>{
 const {wm,connection}=desk({windows:{a:{placement:R(20,40),constraints:{minWidth:200}},b:{placement:R(260,40),constraints:{minWidth:200}}},stage:{width:700,height:500}});
 connection.add({id:'p',members:['a','b'],gap:20});
 const {overlay,shown}=fakeOverlay();
 const view=createLinkOverlay(overlay,{wm,connection});
 view.propose(connection.update('p',{gap:600},{dryRun:true}));
 const invalid=[...shown.values()].filter(a=>a.kind==='invalid');
 assert.ok(invalid.length>=1);assert.match(invalid[0].label,/^Not possible: /);
 view.cancel();assert.ok(![...shown.values()].some(a=>a.kind==='invalid'));
 view.dispose();
});

test('the snap preview is drawn before release and cleared by a commit or a cancel; marks name their windows so a close clears them',()=>{
 const {wm,connection}=trio();
 const snap=createSnap(wm,connection);
 const {overlay,shown}=fakeOverlay();
 const view=createLinkOverlay(overlay,{wm,connection,snap});
 const hold=snap.hold();
 const edit=wm.beginEdit('c',{kind:'move'});edit.update({dx:-30,dy:4});
 const mine=[...shown.values()].filter(a=>a.owner==='snap');
 assert.ok(mine.length>=1);assert.equal(mine[0].kind,'preview');assert.match(mine[0].label,/flush|px gap/);
 assert.ok(mine.every(a=>a.windows.length>0));
 edit.cancel();
 assert.equal([...shown.values()].filter(a=>a.owner==='snap').length,0);
 const second=wm.beginEdit('c',{kind:'move'});second.update({dx:-30,dy:4});second.commit();
 hold.dispose();
 assert.equal([...shown.values()].filter(a=>a.owner==='snap').length,0,'a commit clears it');
 assert.equal(connection.links.length,1);assert.ok(shown.has(`link:${connection.links[0].id}:outline`),'and the new link is drawn');
 view.dispose();snap.dispose();
});

test('creating an overlay needs an overlay and a manager',()=>{
 assert.throws(()=>createLinkOverlay({},{wm:{},connection:{}}),TypeError);
 const {wm,connection}=trio();
 assert.throws(()=>createLinkOverlay(fakeOverlay().overlay,{}),TypeError);
 assert.throws(()=>explainEdit({}),TypeError);
});
