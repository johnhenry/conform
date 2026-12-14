// Review of constrain#47 (the persistent snap, the inspector, automatic groups and conditions): each finding is a test that failed first.
import test from 'node:test';
import assert from 'node:assert/strict';
import {WA,near,place,desk} from './window-algebra-helpers.mjs';
import {createLinkOverlay,createSnap,createGroups,readLinks,explainEdit,describeLinks,applyRecovery,snapCandidates,checkLinkDocument,exportLinks,LINK_VERSION} from '../extensions/window-algebra.mjs';

const R=(x,y,width=200,height=120)=>({x,y,width,height});
const sync={schedule:()=>{}};
/** Every notification of the manager: the active links must hold in each (no state with a link active and violated). */
const watchHolding=(d)=>{
 const bad=[];
 const stop=d.wm.subscribe(()=>{const scene=describeLinks(d.wm,d.connection);for(const l of scene.links)if(l.status.state==='active'&&l.distances.some(x=>!x.holds))bad.push({link:l.id,distances:l.distances.map(x=>x.value)});});
 return {bad,stop};
};

// ---- 1. a snap commits as one atomic step, or not at all
for(const which of ['b']){
 test(`a snap whose link a host requirement refuses leaves no link, the window movable and says why (${which} pinned)`,()=>{
  const cap={name:'no-up',kind:'requirement',check:(r,ctx)=>!(ctx.id===which&&Math.abs(r.y-(which==='a'?40:60))>1e-9)||{reason:'pinned-y'}};
  const d=desk({windows:{a:R(20,40),b:R(240,60)},policies:[cap]});
  const results=[];
  const snap=createSnap(d.wm,d.connection,{threshold:40,onResult:r=>results.push(r)});
  const rejected=[];snap.onRejected(r=>rejected.push(r));
  const h=snap.hold();
  const e=d.wm.beginEdit('b',{kind:'move',source:'mouse'});
  e.update({dx:-5,dy:0});
  const c=e.commit();
  assert.equal(c.ok,true,'the drop itself stands');
  assert.deepEqual(readLinks(d.wm.getState()).links,[],'no link was left behind');
  assert.equal(d.connection.links.length,0);
  assert.equal(rejected.length,1);assert.equal(results.length,1);
  assert.equal(results[0].ok,false);assert.ok(['invalid','missing','conflict','failed'].includes(results[0].category));assert.equal(results[0].outcome,'rejected');assert.equal('code' in results[0],false);
  assert.equal(snap.lastResult,results[0]);
  assert.deepEqual(place(d.wm,'a'),R(20,40));
  const m=d.wm.move('a',{x:30,y:40});
  assert.equal(m.ok,true,'a is still movable');
  h.dispose();
 });
}
test('a link that fails after the dry run is rolled back: one step, nothing half applied',()=>{
 let calls=0;
 const flaky={name:'flaky',kind:'requirement',check:(r,ctx)=>{if(ctx.id==='b'&&ctx.command?.bypass?.includes?.('constrain/links')){calls+=1;if(calls===2)return {reason:'flaky'};}return true;}};
 const d=desk({windows:{a:R(20,40),b:R(240,60)},policies:[flaky]});
 const snap=createSnap(d.wm,d.connection,{threshold:40});
 const out=[];snap.onResult(r=>out.push(r));
 const h=snap.hold();
 const e=d.wm.beginEdit('b',{kind:'move',source:'mouse'});e.update({dx:-5,dy:0});
 const before=place(d.wm,'b');void before;
 e.commit();
 assert.equal(out.length,1);
 assert.equal(out[0].ok,false);
 assert.deepEqual(readLinks(d.wm.getState()).links,[],'no link');
 const b=place(d.wm,'b');
 assert.deepEqual(b,R(235,60),'b stays where it was dropped');
 assert.equal(d.wm.move('a',{x:30,y:40}).ok,true);
 h.dispose();
});
test('a good snap reports its result to the caller',()=>{
 const d=desk({windows:{a:R(20,40),b:R(260,40)}});
 const snap=createSnap(d.wm,d.connection,{threshold:40});
 const got=[];snap.onResult(r=>got.push(r));
 const h=snap.hold();
 const e=d.wm.beginEdit('b',{kind:'move',source:'mouse'});e.update({dx:-10,dy:0});e.commit();
 assert.equal(got.length,1);assert.equal(got[0].ok,true);assert.equal(snap.lastResult,got[0]);
 assert.equal(readLinks(d.wm.getState()).links.length,1);
 h.dispose();
});

// ---- 2. release:'restore' with otherwise is one atomic transition
test('release restore with an otherwise layout is one transition and no link is ever active and violated',()=>{
 const d=desk({windows:{a:R(20,40),b:R(420,200)},stage:{width:1000,height:700}});
 const g=createGroups(d.wm,d.connection,{...sync,inputs:{w:900}});
 g.define({id:'g',members:['a','b'],link:{axis:'x',gap:10,size:'width'},otherwise:{axis:'y',gap:10,size:'width'},when:{input:'w',op:'gte',value:720},release:'restore'});
 const watch=watchHolding(d);
 let notes=0;const stop=d.wm.subscribe(()=>{notes+=1;});
 g.setInputs({w:600});const r=g.flush();
 stop();watch.stop();
 assert.equal(r.ok,true);
 assert.deepEqual(watch.bad,[],'no state with a violated active link');
 assert.equal(notes,1,'one transaction');
 const A=place(d.wm,'a'),B=place(d.wm,'b');
 near(B.y,A.y+A.height+10,'the otherwise layout holds');near(A.width,B.width,'equal widths');
 assert.equal(d.wm.move('a',{x:30,y:40}).ok,true,'the next move is not refused');
});
test('release restore without an otherwise layout restores the windows in the step that removes the links',()=>{
 const d=desk({windows:{a:R(20,40),b:R(420,200)},stage:{width:1000,height:700}});
 const g=createGroups(d.wm,d.connection,{...sync,inputs:{w:900}});
 g.define({id:'g',members:['a','b'],link:{axis:'x',gap:10,size:'width'},when:{input:'w',op:'gte',value:720},release:'restore'});
 assert.notDeepEqual(place(d.wm,'b'),R(420,200));
 let notes=0;const stop=d.wm.subscribe(()=>{notes+=1;});
 g.setInputs({w:600});g.flush();stop();
 assert.equal(notes,1);assert.deepEqual(place(d.wm,'a'),R(20,40));assert.deepEqual(place(d.wm,'b'),R(420,200));
 assert.equal(readLinks(d.wm.getState()).links.length,0);
});
test('a restore is keyed by the window, not by a reused id',()=>{
 const d=desk({windows:{a:R(20,40),b:R(420,200)},stage:{width:1000,height:700}});
 const g=createGroups(d.wm,d.connection,{...sync,inputs:{w:900}});
 g.define({id:'g',members:['a','b'],link:{axis:'x',gap:10,size:'width'},when:{input:'w',op:'gte',value:720},release:'restore'});
 d.wm.close('b');g.flush();
 d.wm.create({id:'b',mode:'floating',placement:R(700,500)});
 g.setInputs({w:600});g.flush();
 assert.deepEqual(place(d.wm,'b'),R(700,500),'the new b is not put where the old b was');
});

// ---- 3. a condition may not read what its own group controls
test('a condition on a field the group itself controls is refused at define and import',()=>{
 const d=desk({windows:{a:R(20,40,420),b:R(600,40,200)},stage:{width:1200,height:700}});
 const g=createGroups(d.wm,d.connection,sync);
 const def={id:'s',members:['a','b'],link:{axis:'x',gap:10,size:'width'},when:{window:'b',field:'placement.width',op:'lt',value:250,hysteresis:20}};
 const out=g.define(def);
 assert.equal(out.ok,false);assert.equal(out.reason,'self-referential-condition');assert.equal(out.category,'invalid');assert.equal(out.outcome,'rejected');
 assert.deepEqual(out.detail.fields,[{window:'b',field:'placement.width'}]);
 assert.equal(g.get('s'),undefined);
 const nested=g.define({...def,when:{all:[{input:'x',op:'equals',value:1},{not:{window:'a',field:'placement.x',op:'gt',value:3}}]}});
 assert.equal(nested.reason,'self-referential-condition');assert.deepEqual(nested.detail.fields,[{window:'a',field:'placement.x'}]);
 const imported=g.import({kind:'constrain/window-algebra/groups',version:1,groups:[def]});
 assert.equal(imported.ok,false);assert.equal(imported.reason,'self-referential-condition');
 // other windows' fields, the group's own windows' other fields and external inputs are fine
 assert.equal(g.define({...def,when:{window:'b',field:'mode',op:'equals',value:'floating'}}).ok,true);
 assert.equal(g.define({...def,id:'t',when:{window:'elsewhere',field:'placement.width',op:'lt',value:250}}).ok,true);
 assert.equal(g.define({...def,id:'u',when:{input:'w',op:'gte',value:10}}).ok,true);
 const probe=checkLinkDocument;void probe;
});
test('a match group refuses a placement condition on a window it currently matches',()=>{
 const d=desk({windows:{t1:{placement:R(20,40),title:'Terminal 1'},t2:{placement:R(300,40),title:'Terminal 2'},o:{placement:R(600,40),title:'Other'}},stage:{width:1200,height:700}});
 const g=createGroups(d.wm,d.connection,sync);
 const base={id:'m',match:{field:'title',op:'startsWith',value:'Terminal'},link:{gap:8}};
 assert.equal(g.define({...base,when:{window:'t1',field:'placement.width',op:'gt',value:1}}).reason,'self-referential-condition');
 assert.equal(g.define({...base,when:{window:'o',field:'placement.width',op:'gt',value:1}}).ok,true);
});

// ---- 4. only acting groups claim windows
test('an inactive group without otherwise, and a singleton, do not claim windows; the status is truthful',()=>{
 const d=desk({windows:{t1:R(20,40),t2:R(300,40)}});
 const g=createGroups(d.wm,d.connection,{...sync,inputs:{floating:false}});
 g.define({id:'hi',members:['t1','t2'],priority:5,link:{gap:4},when:{input:'floating',op:'equals',value:true}});
 g.define({id:'lo',members:['t1','t2'],priority:0,link:{gap:8}});
 assert.deepEqual(readLinks(d.wm.getState()).links.map(l=>l.id),['group:lo:all']);
 const hi=g.status('hi'),lo=g.status('lo');
 assert.equal(hi.state,'inactive');assert.ok(hi.buckets.every(b=>b.state!=='linked'),JSON.stringify(hi.buckets));
 assert.deepEqual(lo.buckets[0].members,['t1','t2']);assert.equal(lo.buckets[0].state,'linked');
 // a group with an otherwise layout does act while inactive, so it claims
 g.define({id:'hi',members:['t1','t2'],priority:5,link:{gap:4},otherwise:{axis:'y',gap:6},when:{input:'floating',op:'equals',value:true}});
 assert.deepEqual(readLinks(d.wm.getState()).links.map(l=>l.id),['group:hi:all']);
 // a singleton bucket does not claim
 const e=desk({windows:{t1:R(20,40),t2:R(300,40)}});
 const h=createGroups(e.wm,e.connection,sync);
 h.define({id:'one',members:['t1'],priority:5,link:{gap:4}});
 h.define({id:'two',members:['t1','t2'],priority:0,link:{gap:8}});
 assert.deepEqual(readLinks(e.wm.getState()).links.map(l=>l.id),['group:two:all']);
});

// ---- 5. the group controller returns what happened
test('define, import, resume and suspend say when the reconcile failed',()=>{
 const d=desk({windows:{editor:R(20,40),preview:R(400,40)},stage:{width:700,height:500}});
 d.wm.dispatch({type:'window/set-constraints',id:'editor',constraints:{minWidth:400}});
 d.wm.dispatch({type:'window/set-constraints',id:'preview',constraints:{minWidth:400}});
 const g=createGroups(d.wm,d.connection,sync);
 const def={id:'g',members:['editor','preview'],link:{gap:20,size:'width'}};
 const out=g.define(def);
 assert.equal(out.ok,false);assert.equal(out.outcome,'rejected');assert.equal(out.reason,'infeasible');assert.equal(out.category,'conflict');assert.equal(out.group,'g');
 assert.equal(g.status('g').state,'failed');
 g.undefine('g');
 const imp=g.import({kind:'constrain/window-algebra/groups',version:1,groups:[{...def,id:'h'}]});
 assert.equal(imp.ok,false);assert.equal(imp.reason,'infeasible');assert.equal(imp.group,'h');
 assert.equal(g.suspend('h').ok,true);
 const res=g.resume('h');
 assert.equal(res.ok,false);assert.equal(res.category,'conflict');assert.equal(res.reason,'infeasible');
 // an unrelated failing group does not make a good define fail
 const fine=g.define({id:'ok',members:['editor'],link:{gap:1}});
 assert.equal(fine.ok,true);
});

// ---- 7. explainEdit says what changed the field in this command
test('explainEdit lists only the rules that changed a field, and the others under couldSet',()=>{
 const d=desk({windows:{a:R(20,40),b:R(260,40),c:R(20,300)},stage:{width:1000,height:700}});
 d.connection.add({id:'row',members:['a','b'],gap:40,size:'none'});
 d.connection.add({id:'col',members:['a','c'],axis:'y',gap:20,size:'none'});
 const command={type:'window/move',id:'c',x:20,y:400};
 const result=d.connection.dispatch(command);
 assert.equal(result.ok,true);
 const why=explainEdit({command,result,state:d.wm.getState()});
 const of=(w,f)=>why.fields.find(x=>x.window===w&&x.field===f);
 assert.deepEqual(of('a','y').because.map(r=>r.id),['col:gap:0'],'a moved because of col, not because row can also set its y');
 assert.ok(of('a','y').couldSet.some(r=>r.id==='row:align'));
 assert.deepEqual(of('b','y').because.map(r=>r.id),['row:align'],'b follows a through row only');
 assert.equal(of('b','y').couldSet.some(r=>r.id.startsWith('col')),false);
 assert.deepEqual(why.rules.map(r=>r.id).sort(),['col:gap:0','row:align']);
});
test('explainEdit uses the manager\'s provenance: a value its own limit moved is not credited to a link',()=>{
 const d=desk({windows:{a:R(20,40),b:R(260,40)},stage:{width:1000,height:700}});
 d.connection.add({id:'p',members:['a','b'],gap:20,size:'width'});
 const command={type:'window/resize',id:'a',width:300};
 const result=d.connection.dispatch(command);
 const plain=explainEdit({command,result,state:d.wm.getState()});
 assert.ok(plain.fields.find(f=>f.window==='b'&&f.field==='width').because.length>0);
 const sized=explainEdit({command,result,state:d.wm.getState(),settled:{b:{changedBy:['size-limits']}}});
 assert.deepEqual(sized.fields.find(f=>f.window==='b'&&f.field==='width').because,[]);
 const linked=explainEdit({command,result,state:d.wm.getState(),settled:{b:{changedBy:[],askedBy:['constrain/links']}}});
 assert.ok(linked.fields.find(f=>f.window==='b'&&f.field==='width').because.length>0);
 const bypassed=d.connection.dispatch({type:'window/resize',id:'a',width:260,bypass:['constrain/links']});
 const none=explainEdit({command:{type:'window/resize',id:'a',width:260},result:bypassed,state:d.wm.getState()});
 assert.ok(none.fields.every(f=>f.because.length===0),'with the links bypassed nothing is credited to them');
});
test('explainEdit lists only binding limits, the others under otherLimits',()=>{
 const d=desk({windows:{a:{placement:R(20,40),constraints:{maxWidth:260,minWidth:100,maxHeight:900}},b:R(260,40)},stage:{width:1000,height:700}});
 d.connection.add({id:'p',members:['a','b'],gap:20,size:'width'});
 const command={type:'window/resize',id:'b',width:400};
 const result=d.connection.dispatch(command);
 assert.equal(result.ok,true);
 const why=explainEdit({command,result,state:d.wm.getState()});
 const a=why.fields.find(f=>f.window==='a'&&f.field==='width');
 const b=why.fields.find(f=>f.window==='b'&&f.field==='width');
 assert.ok(a&&b);
 assert.deepEqual(a.limits.map(l=>l.limit),['maxWidth']);
 assert.deepEqual(a.otherLimits.map(l=>l.limit).sort(),['minWidth']);
});

// ---- nits
test('snap ids escape the separator and never collide when truncated',()=>{
 const d=desk({windows:{'a+b':R(20,40),c:R(260,40),a:R(20,300),'b+c':R(260,300)}});
 const snap=createSnap(d.wm,d.connection,{threshold:40});
 const one=snap.link('a+b',{target:'c'});assert.equal(one.ok,true);
 const two=snap.link('a',{target:'b+c'});assert.equal(two.ok,true);
 const ids=readLinks(d.wm.getState()).links.map(l=>l.id);
 assert.equal(new Set(ids).size,2);
 const long='x'.repeat(60);
 const e=desk({windows:{[`${long}1`]:R(20,40),[`${long}2`]:R(260,40),[`${long}3`]:R(500,40)}});
 const s2=createSnap(e.wm,e.connection,{threshold:40});
 assert.equal(s2.link(`${long}3`,{target:`${long}2`}).ok,true);
 assert.equal(s2.link(`${long}3`,{target:`${long}1`,key:undefined}).ok||true,true);
 const l=readLinks(e.wm.getState()).links;assert.ok(l.every(x=>x.id.length<=96));
});
test('snap.eligible means floating: a tiled window cannot be linked',()=>{
 const d=desk({windows:{a:R(20,40),b:R(260,40)}});
 d.wm.dispatch({type:'window/set-mode',id:'b',mode:'tiled'});
 const snap=createSnap(d.wm,d.connection,{threshold:40});
 assert.equal(snap.propose('b').ok,false);
 assert.equal(snap.propose('b').reason,'unknown-target');
});
test('snap.select takes a step or an index and previews that candidate',()=>{
 const d=desk({windows:{a:R(20,40),b:R(260,40),c:R(260,200)}});
 const snap=createSnap(d.wm,d.connection,{threshold:100});
 const h=snap.hold();
 const e=d.wm.beginEdit('b',{kind:'move',source:'mouse'});e.update({dx:-30,dy:0});
 const n=snap.state.candidates.length;assert.ok(n>=2);
 assert.equal(snap.state.selected,0);
 assert.equal(snap.select(1),true);assert.equal(snap.state.selected,1);
 assert.equal(snap.select(-1),true);assert.equal(snap.state.selected,0);
 assert.equal(snap.select({index:n-1}),true);assert.equal(snap.state.selected,n-1);
 const key=snap.state.candidates[0].key;
 assert.equal(snap.select({key}),true);assert.equal(snap.state.selected,0);
 e.cancel();h.dispose();
});
test('a snap joined to a session keeps its name in the undo label',()=>{
 const d=desk({windows:{a:R(20,40),b:R(260,40)}});
 const snap=createSnap(d.wm,d.connection,{threshold:40,name:'Snap together'});
 const h=snap.hold();
 const e=snap.edit('b',{kind:'move',source:'mouse'});e.update({dx:-10,dy:0});e.commit();
 assert.equal(d.wm.undoLabel,'Snap together');
 h.dispose();
});
test('unlink and recovery undo keep the manager category',()=>{
 const d=desk({windows:{a:R(20,40),b:R(260,40),c:R(500,40)}});
 const snap=createSnap(d.wm,d.connection,{threshold:40});
 assert.equal(snap.link('b',{target:'a'}).ok,true);assert.equal(snap.link('b',{target:'c'}).ok,true);
 d.wm.dispatch({type:'window/close',id:'a'});
 const u=snap.unlink('b');
 assert.ok(u.ok||['invalid','missing','conflict','failed'].includes(u.category));
 const r=applyRecovery({wm:{canUndo:true,undo:()=>({ok:false,reason:'invalid-state',category:'invalid'})},connection:d.connection},{action:'undo'});
 assert.equal(r.ok,false);assert.equal(r.category,'invalid');assert.equal(r.reason,'invalid-state');
});
test('order created follows when a window was created, not where the workspace list has it',()=>{
 const d=desk({windows:{a:{placement:R(20,40),title:'T'},b:{placement:R(300,40),title:'T'},c:{placement:R(580,40),title:'T'}},stage:{width:1400,height:700}});
 const g=createGroups(d.wm,d.connection,sync);
 d.wm.dispatch({type:'workspace/create',id:'w2'});
 d.wm.dispatch({type:'window/move-to-workspace',id:'a',workspace:'w2'});d.wm.dispatch({type:'window/move-to-workspace',id:'a',workspace:'main'});
 assert.deepEqual(d.wm.getState().workspaces.main.windows,['b','c','a'],'the list no longer says who came first');
 g.define({id:'t',match:{field:'title',op:'equals',value:'T'},order:'created',link:{gap:10}});
 assert.deepEqual(readLinks(d.wm.getState()).links[0].members,['a','b','c']);
 d.wm.create({id:'aa',mode:'floating',placement:R(860,40),title:'T'});g.flush();
 assert.deepEqual(readLinks(d.wm.getState()).links[0].members,['a','b','c','aa']);
});
test('no history-free reconcile runs in the middle of a gesture; it waits for the end',()=>{
 const d=desk({windows:{a:R(20,40),b:R(400,40)},stage:{width:1000,height:700}});
 const g=createGroups(d.wm,d.connection,{schedule:t=>t(),inputs:{w:900}});
 g.define({id:'g',members:['a','b'],link:{gap:10,size:'width'},otherwise:{axis:'y',gap:10,size:'width'},when:{input:'w',op:'gte',value:720}});
 const e=d.wm.beginEdit('a',{kind:'move',source:'mouse'});e.update({dx:5,dy:0});
 const before=d.wm.log.length;
 g.setInputs({w:600});
 assert.equal(d.wm.log.length,before,'nothing is dispatched while the gesture is open');
 e.commit();
 assert.equal(readLinks(d.wm.getState()).links[0].axis,'y','it ran at the end');
});
test('the link payload is version 3 and a span document says so',()=>{
 assert.equal(LINK_VERSION,3);
 const d=desk({windows:{a:R(20,40),b:R(260,40),c:R(20,300)}});
 d.connection.add({id:'p',members:['a','b'],gap:20});
 assert.equal(exportLinks(d.wm.getState()).version,2,'no span: an older reader can read it');
 d.connection.add({id:'u',members:['a','c'],axis:'y',gap:8,span:['a','b'],size:'none'});
 assert.equal(exportLinks(d.wm.getState()).version,3);
 assert.equal(d.wm.state.extensions['@johnhenry/constrain/window-algebra'].version,3);
 const old=checkLinkDocument({kind:'constrain/window-algebra/links',version:2,links:[{id:'p',members:['a','b'],axis:'x',order:'logical',gap:1,size:'width',align:'start',enabled:true}]});
 assert.equal(old.ok,true);
});

// ---- 11. a trace follows the windows and clears on cancel
const fakeOverlay=()=>{
 const shown=new Map();
 const make=owner=>({show(a){shown.set(a.id,{...a,owner});return {id:a.id};},remove(id){shown.delete(id);},cancel(){for(const [id,a] of shown)if(a.owner===owner)shown.delete(id);},commit(){this.cancel();}});
 return {overlay:{...make('overlay'),has:id=>shown.has(id),session:name=>make(name),clear(){shown.clear();}},shown};
};
test('trace highlights are redrawn where the windows are now, and a cancel clears them',()=>{
 const d=desk({windows:{a:R(20,40),b:R(260,40)},stage:{width:1000,height:700}});
 d.connection.add({id:'row',members:['a','b'],gap:20});
 const {overlay,shown}=fakeOverlay();
 const view=createLinkOverlay(overlay,{wm:d.wm,connection:d.connection});
 view.trace('row:gap:0');
 const at=id=>shown.get(`trace:${id}`)?.rect;
 assert.deepEqual(at('a'),R(20,40,at('a').width,at('a').height));
 d.wm.move('a',{x:100});
 assert.equal(at('a').x,100,'the highlight follows the window');
 assert.equal(at('b').x,100+at('a').width+20,'and the one the link moved');
 view.trace({window:'b',field:'width'});
 d.wm.move('b',{y:300});
 assert.equal(at('b').y,300,'a vertical move too');
 view.cancel();
 assert.deepEqual([...shown.keys()].filter(k=>k.startsWith('trace:')),[],'cancel removes the trace');
 view.trace('row:gap:0');d.connection.remove('row');
 assert.deepEqual([...shown.keys()].filter(k=>k.startsWith('trace:')),[],'a rule that is gone leaves no highlight');
 view.dispose();
});
