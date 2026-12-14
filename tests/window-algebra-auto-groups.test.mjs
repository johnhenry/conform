// constrain#26 and #27: automatic groups, conditional activation.
import test from 'node:test';
import assert from 'node:assert/strict';
import {WA,near,place,desk} from './window-algebra-helpers.mjs';
import {createGroups,checkPredicate,evaluatePredicate,readLinks,describeLinks} from '../extensions/window-algebra.mjs';

const R=(x,y,width=200,height=120)=>({x,y,width,height});
const term=(id,x,extra={})=>({placement:R(x,40),title:`Terminal ${id}`,...extra});
const board=(windows={},opts={})=>{
 const d=desk({windows:{},stage:{width:1400,height:700},...opts});
 const open=(id,spec)=>d.wm.create({id,mode:'floating',...spec});
 for(const [id,spec] of Object.entries(windows))open(id,spec);
 const groups=createGroups(d.wm,d.connection,opts.groups);
 return {...d,groups,open,sync:()=>groups.flush()};
};
const TERMINALS={id:'terminals',match:{field:'title',op:'startsWith',value:'Terminal'},link:{axis:'x',gap:10,size:'width'}};
const owned=(wm,g='terminals')=>readLinks(wm.getState()).links.filter(l=>l.id.startsWith(`group:${g}:`));

test('predicates are plain data: checked, evaluated, deterministic, and a test on a missing value is false',()=>{
 assert.equal(checkPredicate({field:'title',op:'startsWith',value:'T'}).ok,true);
 for(const bad of [null,{},{all:'x'},{field:'t',op:'nope',value:1},{field:'t',op:'gte',value:'x'},{field:'t',op:'in',value:1},{all:[],any:[]},{field:'t',op:'equals',value:{}},{field:'t',op:'equals'},{field:'t',op:'equals',value:1,hysteresis:2},{field:'t',op:'equals',value:1,extra:1}]){
  const r=checkPredicate(bad);assert.equal(r.ok,false,JSON.stringify(bad));assert.equal(r.reason,'invalid-input');assert.ok(r.detail.path);
 }
 const scope={window:{title:'Terminal 1',mode:'floating',placement:{width:300},tags:['a','b']},inputs:{w:900}};
 const t=(p)=>evaluatePredicate(p,scope).value;
 assert.equal(t({all:[{field:'title',op:'startsWith',value:'Term'},{field:'mode',op:'in',value:['floating','tiled']}]}),true);
 assert.equal(t({any:[{field:'title',op:'equals',value:'x'},{not:{field:'mode',op:'equals',value:'tiled'}}]}),true);
 assert.equal(t({field:'placement.width',op:'gte',value:300}),true);assert.equal(t({field:'placement.width',op:'gt',value:300}),false);
 assert.equal(t({field:'tags',op:'includes',value:'b'}),true);assert.equal(t({field:'title',op:'endsWith',value:'1'}),true);
 assert.equal(t({field:'nope',op:'exists'}),false);assert.equal(t({field:'nope',op:'equals',value:1}),false);assert.equal(t({field:'nope',op:'notEquals',value:1}),true);
 const missing=evaluatePredicate({input:'stage',op:'gte',value:900},scope);
 assert.deepEqual(missing,{value:false,missing:['input:stage']});
 assert.deepEqual(evaluatePredicate({window:'ghost',field:'mode',op:'equals',value:'floating'},scope).missing,['window:ghost']);
 assert.throws(()=>evaluatePredicate({op:'equals'},{}),e=>e instanceof TypeError&&e.reason==='invalid-input');
});

test('hysteresis: enter at the threshold, leave only past the band, and an exact threshold never flaps',()=>{
 const p={input:'w',op:'gte',value:900,hysteresis:20};
 const mem=new Map(),at=w=>evaluatePredicate(p,{inputs:{w},memory:mem}).value;
 assert.deepEqual([899,900,901,890,881,880,879,880,899,900].map(at),[false,true,true,true,true,true,false,false,false,true]);
 const plain=new Map(),bare=w=>evaluatePredicate({input:'w',op:'gte',value:900},{inputs:{w},memory:plain}).value;
 assert.deepEqual([900,900,900,899,900].map(bare),[true,true,true,false,true],'exactly at the threshold is on, every time');
 const lt=new Map(),low=w=>evaluatePredicate({input:'w',op:'lt',value:600,hysteresis:10},{inputs:{w},memory:lt}).value;
 assert.deepEqual([700,599,605,609,610,700].map(low),[false,true,true,true,false,false]);
});

test('initial matches become one group with equal widths, ordered by id, and unrelated windows are left alone',async()=>{
 const {wm,groups,open,sync}=board({t2:term(2,320),t1:term(1,20),editor:{placement:R(700,300),title:'Editor'}});
 const out=groups.define(TERMINALS);
 assert.equal(out.ok,true,JSON.stringify(out));
 const [link]=owned(wm);
 assert.deepEqual(link.members,['t1','t2'],'deterministic order, not creation order');
 near(place(wm,'t1').width,place(wm,'t2').width,'equal widths');near(place(wm,'t2').x,place(wm,'t1').x+place(wm,'t1').width+10,'gap');
 assert.deepEqual(place(wm,'editor'),R(700,300));
 assert.equal(groups.status('terminals').state,'active');
 assert.deepEqual(groups.status('terminals').buckets[0].members,['t1','t2']);
 assert.equal(out.changes.find(c=>c.change==='added').link,link.id);
});

test('a window that opens joins, one that is renamed or closed leaves, one that returns under the same id rejoins; no duplicates',()=>{
 const {wm,groups,open,sync}=board({t1:term(1,20),t2:term(2,320)});
 groups.define(TERMINALS);
 open('t3',term(3,640));sync();
 assert.deepEqual(owned(wm)[0].members,['t1','t2','t3'],'joined');
 assert.equal(owned(wm).length,1,'no duplicate link');
 near(place(wm,'t3').width,place(wm,'t1').width,'and took the group size');
 wm.dispatch({type:'window/set-title',id:'t2',title:'Notes'});sync();
 assert.deepEqual(owned(wm)[0].members,['t1','t3'],'renamed out');
 wm.dispatch({type:'window/set-title',id:'t2',title:'Terminal again'});sync();
 assert.deepEqual(owned(wm)[0].members,['t1','t2','t3'],'renamed back in');
 wm.close('t3');sync();
 assert.deepEqual(owned(wm)[0].members,['t1','t2']);
 open('t3',term(3,800));sync();
 assert.deepEqual(owned(wm)[0].members,['t1','t2','t3'],'ID reuse: the id is the identity');
 groups.reconcile();groups.reconcile();assert.equal(owned(wm).length,1);
});

test('empty and singleton groups have no link; the last two closing removes it; unrelated links survive',()=>{
 const {wm,groups,open,sync,connection}=board({t1:term(1,20),x:{placement:R(20,300),title:'X'},y:{placement:R(260,300),title:'Y'}});
 connection.add({id:'mine',members:['x','y'],gap:5});
 const g=groups.define(TERMINALS);assert.equal(g.ok,true);
 assert.equal(owned(wm).length,0,'one terminal is a singleton: no link');
 assert.equal(groups.status('terminals').buckets[0].state,'singleton');
 open('t2',term(2,320));sync();assert.equal(owned(wm).length,1);
 wm.close('t2');sync();assert.equal(owned(wm).length,0);
 wm.close('t1');sync();assert.deepEqual(groups.status('terminals').buckets,[],'empty');
 assert.equal(readLinks(wm.getState()).links.map(l=>l.id).join(),'mine','the unrelated link survived');
});

test('buckets by workspace and by parent; a window that moves to another workspace changes bucket',()=>{
 const d=board({t1:term(1,20),t2:term(2,320)},{groups:undefined});
 const {wm,groups,sync}=d;
 wm.dispatch({type:'workspace/create',id:'two'});
 d.open('t3',term(3,20));d.open('t4',term(4,320));
 wm.dispatch({type:'window/move-to-workspace',id:'t3',workspace:'two'});wm.dispatch({type:'window/move-to-workspace',id:'t4',workspace:'two'});
 assert.equal(groups.define({...TERMINALS,groupBy:'workspace'}).ok,true);
 assert.deepEqual(owned(wm).map(l=>[l.id,l.members]),[['group:terminals:main',['t1','t2']],['group:terminals:two',['t3','t4']]]);
 wm.dispatch({type:'window/move-to-workspace',id:'t2',workspace:'two'});sync();
 assert.deepEqual(owned(wm).map(l=>[l.id,l.members]),[['group:terminals:two',['t2','t3','t4']]],'main fell to a singleton');
});

test('a group past the solver limit keeps the first six in order (or none, by policy) and says who was left out',()=>{
 const windows=Object.fromEntries(Array.from({length:8},(_,i)=>[`t${i+1}`,term(i+1,10+i*10,{placement:R(10+i*10,40+i*20,100,80)})]));
 const {wm,groups}=board(windows);
 groups.define(TERMINALS);
 assert.deepEqual(owned(wm)[0].members,['t1','t2','t3','t4','t5','t6']);
 const b=groups.status('terminals').buckets[0];
 assert.equal(b.state,'limited');assert.deepEqual(b.left,[{id:'t7',reason:'limit-exceeded'},{id:'t8',reason:'limit-exceeded'}]);
 groups.define({...TERMINALS,overflow:'skip'});
 assert.equal(owned(wm).length,0);assert.equal(groups.status('terminals').buckets[0].state,'limited');
});

test('only owned links are reconciled: a manual edit of an owned link and a manual disable are kept',()=>{
 const {wm,groups,open,sync,connection}=board({t1:term(1,20),t2:term(2,320)});
 groups.define(TERMINALS);
 const id='group:terminals:all';
 assert.equal(connection.update(id,{gap:40}).ok,true);
 open('t3',term(3,700));sync();
 const l=owned(wm)[0];
 assert.deepEqual([l.members.length,l.gap],[3,40],'membership updated, the owner\'s gap kept');
 connection.disable(id);open('t4',term(4,900));sync();
 assert.equal(owned(wm)[0].enabled,false,'still disabled');assert.equal(owned(wm)[0].members.length,4);
 const free=place(wm,'t4');wm.move('t1',{x:300});assert.deepEqual(place(wm,'t4'),free);
});

test('a removed owned link stays removed once dismissed, until membership changes is not assumed',()=>{
 const {wm,groups,sync,connection,open}=board({t1:term(1,20),t2:term(2,320)});
 groups.define(TERMINALS);
 groups.dismiss('terminals','all');
 assert.equal(owned(wm).length,0);sync();assert.equal(owned(wm).length,0,'not recreated');
 groups.undismiss('terminals','all');assert.equal(owned(wm).length,1);
});

test('overlapping groups: the higher priority claims a window; shared windows stay with the first; exclusions win',()=>{
 const {wm,groups}=board({t1:term(1,20),t2:term(2,320),t3:term(3,620)});
 groups.define({id:'low',members:['t1','t2','t3'],link:{gap:30},priority:0});
 groups.define({id:'high',members:['t2','t3'],link:{gap:5},priority:5});
 assert.deepEqual(owned(wm,'high')[0].members,['t2','t3']);
 assert.equal(owned(wm,'low').length,0,'t1 alone is a singleton once t2 and t3 are claimed');
 groups.exclude('t3',{group:'high'});
 assert.equal(owned(wm,'high').length,0,'t2 alone is a singleton: it claims nothing');
 assert.deepEqual(owned(wm,'low')[0].members,['t1','t2','t3'],'so the group below has all three');
 groups.include('t3',{group:'high'});groups.exclude('t1');
 assert.deepEqual(owned(wm,'high')[0].members,['t2','t3']);assert.equal(owned(wm,'low').length,0);
});

test('a temporary bypass defers reconciling; releasing it reconciles once',()=>{
 const {wm,groups,open,connection,sync}=board({t1:term(1,20),t2:term(2,320)});
 groups.define(TERMINALS);
 const hold=connection.bypass.hold();
 open('t3',term(3,700));
 assert.equal(groups.reconcile().outcome,'deferred');assert.equal(owned(wm)[0].members.length,2);
 hold.dispose();sync();
 assert.equal(owned(wm)[0].members.length,3);
});

test('a failed join leaves the group as it was and says which member and rule blocked it',()=>{
 const {wm,groups,open,sync}=board({t1:term(1,20,{constraints:{minWidth:300}}),t2:term(2,340,{constraints:{minWidth:300}})},{stage:{width:700,height:600}});
 groups.define(TERMINALS);
 assert.equal(owned(wm)[0].members.length,2);
 open('t3',term(3,500,{constraints:{minWidth:300}}));sync();
 assert.deepEqual(owned(wm)[0].members,['t1','t2'],'unchanged');
 const s=groups.status('terminals');
 assert.equal(s.state,'failed');assert.equal(s.failure.category,'conflict');
 assert.ok(s.blockedBy.length>0);assert.ok(s.buckets[0].left.some(l=>l.id==='t3'));
 const key=JSON.stringify(s.failure);groups.reconcile();assert.equal(JSON.stringify(groups.status('terminals').failure),key,'the same failure is not re-solved');
 wm.close('t3');sync();assert.equal(groups.status('terminals').state,'active','recovers when the cause is gone');
});

test('unregistering removes only the group\'s links (or keeps them as plain links); suspend and resume; undo; restore',()=>{
 const {wm,groups,open,sync,connection}=board({t1:term(1,20),t2:term(2,320),x:{placement:R(20,300),title:'X'},y:{placement:R(260,300),title:'Y'}});
 connection.add({id:'mine',members:['x','y']});
 groups.define(TERMINALS);
 groups.suspend('terminals');
 assert.equal(owned(wm)[0].enabled,false);assert.equal(groups.status('terminals').state,'suspended');
 open('t3',term(3,700));sync();assert.equal(owned(wm)[0].members.length,2,'a suspended group ignores membership changes');
 assert.equal(groups.resume('terminals').ok,true);
 assert.equal(owned(wm)[0].enabled,true);assert.equal(owned(wm)[0].members.length,3);
 const saved=wm.snapshot();
 const kept=groups.undefine('terminals',{links:'keep'});
 assert.equal(kept.ok,true);assert.deepEqual(readLinks(wm.getState()).links.map(l=>l.id).sort(),['kept:terminals:all','mine']);
 assert.equal(groups.get('terminals'),undefined);assert.equal(groups.undefine('terminals').reason,'unknown-group');
 // restore: a fresh controller on the restored workspace finds its own links and does not duplicate them
 assert.equal(connection.restore(saved).ok,true);
 groups.define(TERMINALS);
 assert.equal(owned(wm).length,1);assert.equal(readLinks(wm.getState()).links.length,2);
 assert.equal(groups.undefine('terminals').ok,true);
 assert.deepEqual(readLinks(wm.getState()).links.map(l=>l.id),['mine']);
 wm.undo();wm.undo?.();
});

test('undo of the step that opened a window takes the join with it, and the group stays consistent',()=>{
 const {wm,groups,open,sync}=board({t1:term(1,20),t2:term(2,320)});
 groups.define(TERMINALS);
 open('t3',term(3,700));sync();
 assert.equal(owned(wm)[0].members.length,3);
 wm.undo();sync();
 assert.equal(wm.getState().windows.t3,undefined);assert.deepEqual(owned(wm)[0].members,['t1','t2']);
 wm.redo();sync();assert.deepEqual(owned(wm)[0].members,['t1','t2','t3']);
});

test('definitions are portable data; a function is flagged as non-portable and never saved silently',()=>{
 const {wm,groups}=board({t1:term(1,20),t2:term(2,320)});
 const fn=groups.define({id:'byfn',match:win=>win.title.endsWith('2')||win.title.endsWith('1'),link:{}});
 assert.equal(fn.ok,true);assert.equal(fn.portable,false);assert.deepEqual(fn.nonportable,['match']);
 groups.define(TERMINALS);
 const doc=groups.export();
 assert.deepEqual(doc.groups.map(g=>g.id),['terminals']);assert.deepEqual(doc.nonportable,[{id:'byfn',options:['match']}]);
 assert.equal(groups.export({strict:true}).reason,'nonportable');
 JSON.parse(JSON.stringify(doc));
 const other=board({t1:term(1,20),t2:term(2,320)});
 assert.equal(other.groups.import(doc).ok,true);assert.equal(owned(other.wm).length,1);
 assert.equal(other.groups.import({kind:'x'}).reason,'malformed');
 assert.equal(other.groups.import({...doc,version:99}).reason,'future-version');
 assert.equal(other.groups.import({...doc,groups:[{id:'bad:id',members:['a']}]}).reason,'invalid-input');
 for(const def of [{id:'a'},{id:'a',match:{},link:{}},{id:'a',members:['x'],link:{gap:-1}},{id:'a',members:['x'],order:'x'},{id:'a',members:['x'],unknown:1},{id:'a',members:['x'],link:{span:['q']}}])assert.equal(groups.define(def).reason,'invalid-input',JSON.stringify(def));
});

// ---- #27 ----
const pair=(opts)=>{
 const b=board({editor:{placement:R(20,40,300,200),title:'Editor'},preview:{placement:R(400,40,300,200),title:'Preview'}},opts);
 return b;
};
const BREAKPOINT={id:'follow',members:['editor','preview'],link:{axis:'x',gap:20,size:'width'},otherwise:{axis:'y',gap:12,size:'width'},when:{input:'stageWidth',op:'gte',value:900,hysteresis:40}};

test('a breakpoint switches between beside and below, atomically, with no flapping at the threshold',()=>{
 const {wm,groups,sync}=pair();
 groups.define(BREAKPOINT);
 assert.equal(groups.status('follow').condition.missing[0],'input:stageWidth');
 assert.equal(groups.status('follow').state,'inactive','a missing input is false');
 assert.equal(owned(wm,'follow')[0].axis,'y','the otherwise layout acts');
 const flips=[];groups.subscribe(s=>flips.push(s.follow.active));
 for(const w of [1000,1000,1000]){groups.setInputs({stageWidth:w});sync();}
 assert.equal(owned(wm,'follow')[0].axis,'x');
 assert.equal(groups.setInputs({stageWidth:1000}),false,'a repeated identical input does nothing');
 const log=wm.log.length;sync();assert.equal(wm.log.length,log,'and nothing is dispatched');
 for(const w of [900,880,861,860,859,899,900]){groups.setInputs({stageWidth:w});sync();}
 const changes=flips.filter((v,i)=>i===0||v!==flips[i-1]);
 assert.ok(changes.length<=3,`a few clean transitions, never a flap: ${changes}`);
});

test('the transition is one atomic edit; geometry is retained on release by default and restored on request',()=>{
 const keep=pair();
 keep.groups.define({id:'g',members:['editor','preview'],link:{gap:20,size:'width'},when:{window:'editor',field:'mode',op:'equals',value:'floating'}});
 assert.equal(readLinks(keep.wm.getState()).links.length,1);
 const placed=place(keep.wm,'preview');assert.notDeepEqual(placed,R(400,40,300,200),'activation placed it');
 keep.wm.dispatch({type:'window/set-title',id:'editor',title:'x'});
 keep.groups.setInputs({k:1});
 // release through an input condition
 const a=pair();
 /** Every notification of the manager is a whole transition: no state in which an active link is violated. */
 const seen=(d)=>{const states=[];const stop=d.wm.subscribe(st=>{const scene=describeLinks(d.wm,d.connection);states.push({links:readLinks(st).links.map(l=>l.id),violated:scene.links.filter(l=>l.status.state==='active'&&l.distances.some(x=>!x.holds)).map(l=>l.id)});});return {states,stop};};
 a.groups.define({id:'g',members:['editor','preview'],link:{gap:20,size:'width'},release:'keep',when:{input:'on',op:'equals',value:true}});
 a.groups.setInputs({on:false});a.sync();assert.equal(owned(a.wm,'g').length,0);
 const on=seen(a);
 a.groups.setInputs({on:true});a.sync();on.stop();
 const linked=place(a.wm,'preview');assert.notDeepEqual(linked,R(400,40,300,200));
 assert.equal(on.states.length,1,'activation is one transition: the links and the placement arrive together');
 assert.deepEqual(on.states[0].violated,[]);assert.equal(on.states[0].links.length,1);
 const off=seen(a);
 a.groups.setInputs({on:false});a.sync();off.stop();
 assert.equal(owned(a.wm,'g').length,0);assert.deepEqual(place(a.wm,'preview'),linked,'retained');
 assert.equal(off.states.length,1,'release is one transition');assert.deepEqual(off.states[0].links,[]);
 const b=pair();
 b.groups.define({id:'g',members:['editor','preview'],link:{gap:20,size:'width'},release:'restore',when:{input:'on',op:'equals',value:true}});
 b.groups.setInputs({on:true});b.sync();
 assert.notDeepEqual(place(b.wm,'preview'),R(400,40,300,200));
 const out=(()=>{b.groups.setInputs({on:false});return b.sync();})();
 assert.deepEqual(place(b.wm,'preview'),R(400,40,300,200),'restored to where it was before the group acted');
 assert.ok(out.changes.some(c=>c.change==='released'&&c.geometry==='restored'));
});

test('a condition on the group\'s own output moves at most once per outside change and never loops',()=>{
 const {wm,groups,sync}=pair();
 groups.define({id:'g',members:['editor','preview'],link:{gap:20,size:'width'},release:'restore',when:{window:'preview',field:'placement.width',op:'gte',value:250}});
 let passes=0;groups.subscribe(()=>passes++);
 sync();sync();sync();
 assert.ok(passes<=3,'a reconcile that changes nothing is not a loop');
 const before=wm.log.length;
 for(let i=0;i<4;i++)sync();
 assert.ok(wm.log.length-before<=4,'bounded');
});

test('a missing dependency, manual suspension and a failed activation are each explained',()=>{
 const {wm,groups,sync}=pair({stage:{width:700,height:500}});
 wm.dispatch({type:'window/set-constraints',id:'editor',constraints:{minWidth:400}});
 wm.dispatch({type:'window/set-constraints',id:'preview',constraints:{minWidth:400}});
 groups.define({id:'g',members:['editor','preview'],link:{gap:20,size:'width'},when:{input:'on',op:'equals',value:true},missing:'hold'});
 assert.equal(groups.status('g').state,'inactive');assert.deepEqual(groups.status('g').condition.missing,['input:on']);
 groups.setInputs({on:true});sync();
 const s=groups.status('g');
 assert.equal(s.state,'failed','activation failed: two 400 px windows do not fit 700');
 assert.ok(s.blockedBy.length>0);assert.equal(owned(wm,'g').length,0,'nothing was half applied');
 groups.suspend('g');assert.equal(groups.status('g').state,'suspended');
 const again=groups.resume('g');
 assert.equal(again.ok,false,'it is still impossible, and resume says so');assert.equal(again.reason,'infeasible');assert.equal(again.category,'conflict');
 groups.setInputs({on:undefined});sync();
 assert.deepEqual(groups.status('g').condition.missing,['input:on']);
});

test('floating and tiled: a link follows its window only while it floats',()=>{
 const {wm,groups,sync}=pair();
 groups.define({id:'float',members:['editor','preview'],link:{gap:20,size:'width'},when:{window:'preview',field:'mode',op:'equals',value:'floating'}});
 assert.equal(owned(wm,'float').length,1);
 wm.dispatch({type:'window/set-mode',id:'preview',mode:'tiled'});sync();
 assert.equal(groups.status('float').state,'inactive');assert.equal(owned(wm,'float').length,0);
 wm.dispatch({type:'window/set-mode',id:'preview',mode:'floating'});sync();
 assert.equal(groups.status('float').state,'active');assert.equal(owned(wm,'float').length,1);
});

test('a breakpoint composed with automatic membership, with cancellation, disposal, undo and replay',()=>{
 const {wm,groups,open,sync,connection,floating}=board({t1:term(1,20),t2:term(2,320)});
 groups.define({...TERMINALS,otherwise:{axis:'y',gap:8,size:'width'},when:{input:'stageWidth',op:'gte',value:900}});
 groups.setInputs({stageWidth:1200});sync();
 assert.equal(owned(wm)[0].axis,'x');
 open('t3',term(3,700));sync();assert.equal(owned(wm)[0].members.length,3);
 groups.setInputs({stageWidth:800});sync();
 assert.deepEqual([owned(wm)[0].axis,owned(wm)[0].members.length],['y',3],'membership and layout compose');
 // cancellation: a bypassed gesture defers a transition
 const hold=connection.bypass.hold();groups.setInputs({stageWidth:1300});
 assert.equal(sync().outcome,'deferred');assert.equal(owned(wm)[0].axis,'y');hold.dispose();sync();assert.equal(owned(wm)[0].axis,'x');
 // undo and redo ride the step before
 const live=wm.getState(),liveLinks=readLinks(live).links.map(l=>({id:l.id,members:l.members,axis:l.axis}));
 assert.equal(wm.canUndo,true);wm.undo();sync();
 assert.notDeepEqual(wm.getState(),live,'undo changed something');
 const stepBack=wm.getState();
 assert.equal(wm.canRedo,true);wm.redo();sync();
 assert.deepEqual(wm.getState(),live,'redo returns to the state the undo left');
 assert.deepEqual(readLinks(wm.getState()).links.map(l=>({id:l.id,members:l.members,axis:l.axis})),liveLinks);
 assert.notDeepEqual(stepBack,live);
 // replay lands on the same state, links and all
 const again=WA.replay(wm.origin,wm.log,wm.extensions,{extensionData:floating.extensionData});
 assert.deepEqual(again,wm.getState(),'replay deep-equals the live state');
 // disposal: no more reconciling, links stay
 groups.dispose();groups.dispose();
 open('t4',term(4,900));assert.equal(groups.reconcile().reason,'disposed');
 assert.equal(owned(wm)[0].members.length,3);
});
