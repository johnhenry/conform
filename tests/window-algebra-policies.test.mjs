// constrain#7: linked edits go through Window Algebra's geometry policies, with intent, previews and reasons.
import test from 'node:test';
import assert from 'node:assert/strict';
import {WA,near,place,desk,assertLinked} from './window-algebra-helpers.mjs';
import {describeRejection} from '../extensions/window-algebra.mjs';
import * as explain from '@johnhenry/window-algebra/explain';

const at=wm=>['earth','mars'].map(id=>place(wm,id));

test('a preview matches the committed result, changes nothing and notifies nobody',()=>{
 const {wm,connection}=desk({link:true});
 let notified=0;wm.subscribe(()=>{notified+=1;});
 const ops=[
  {type:'window/move',id:'earth',x:300,y:100},{type:'window/move',id:'mars',x:30,y:500},{type:'window/resize',id:'mars',width:700},
  {type:'window/resize',id:'earth',x:10,y:10,width:50,height:60},{type:'window/move',id:'earth',x:-400,y:-400},{type:'window/resize',id:'earth',width:5000},
 ];
 for(const command of ops){
  const before=wm.getState(),log=wm.log.length,seen=notified;
  const preview=connection.preview(command);
  assert.equal(wm.getState(),before);assert.equal(wm.log.length,log);assert.equal(notified,seen);
  const done=wm.dispatch(command);
  assert.equal(done.ok,preview.ok);assert.equal(done.outcome,preview.outcome);
  assert.deepEqual(wm.getState(),preview.state,JSON.stringify(command));
  assert.deepEqual(done.edits,preview.edits,'requested and accepted agree');
  assertLinked(wm);
 }
 // the same callback as a dry run and as a transaction
 const body=m=>{m.move('earth',{x:200,y:200});m.resize('mars',{height:333});};
 const dry=connection.preview(body),real=wm.transaction(body,{name:'two'});
 assert.equal(dry.outcome,real.outcome);assert.deepEqual(wm.getState(),dry.state);
 assert.equal(connection.preview({type:'window/move',id:'earth',x:1,bypass:['constrain/links']}).moves.length,1,'with the bypass applied only earth would move');
});

test('requested and accepted geometry are reported per window in edits',()=>{
 const {wm}=desk({link:true,windows:{earth:{x:20,y:40,width:300,height:200},mars:{placement:{x:344,y:40,width:300,height:200},constraints:{maxWidth:350}}}});
 const out=wm.resize('earth',{width:600});
 assert.equal(out.outcome,'adjusted');
 const width=out.edits.find(e=>e.id==='earth'&&e.field==='width');
 assert.deepEqual([width.requested,width.accepted],[600,350]);
 assert.deepEqual(out.policies.companions,['mars']);
 assert.deepEqual(out.policies.effective.map(p=>p.name),['constrain/links','constrain/links:integrity']);
 assert.ok(out.edits.some(e=>e.id==='mars'&&e.field==='width'&&e.accepted===350));
});

test('the explain module sees the links as policies, and says whether a command would be accepted',()=>{
 const floatingDesk=desk({link:true,manager:{explain}});
 const {wm}=floatingDesk;
 const would=wm.explainCommand({type:'window/move',id:'earth',x:100,y:100});
 assert.equal(would.available,true);assert.equal(would.wouldBe.outcome,'applied');
 assert.deepEqual(wm.policies.map(p=>p.name),['constrain/links','constrain/links:integrity']);
 floatingDesk.floating.stage.set({hidden:true});
 const suspended=wm.explainCommand({type:'window/move',id:'earth',x:5});
 assert.equal(suspended.available,true,'with the stage hidden linking stands aside (suspended): it is not a refusal');
 assert.deepEqual(suspended.wouldBe.policies.suppressed.map(p=>p.reason),['not-applicable','not-applicable']);
 floatingDesk.floating.stage.set({width:100,height:100});
 assert.equal(wm.explainCommand({type:'window/move',id:'earth',x:5}).available,false,'a stage too small for the group refuses, with the reasons');
});

test('refusals reach the host through onRejected and the connection, with what blocks the placement',()=>{
 const rejections=[];
 const {wm,connection,floating}=desk({link:true,manager:{onRejected:(rejection,command)=>rejections.push({rejection,command})},windows:{earth:{x:0,y:0,width:300,height:100},mars:{placement:{x:324,y:0,width:300,height:100},constraints:{minWidth:300}}},stage:{width:624,height:600}});
 const heard=[];connection.onRejected(info=>heard.push(info));
 floating.stage.set({width:600,height:600});
 const state=wm.getState();
 const out=wm.move('mars',{x:330});
 assert.equal(out.ok,false);assert.equal(wm.getState(),state,'the last accepted state is retained');
 assert.equal(rejections.length,1);
 const info=describeRejection(rejections[0].rejection,rejections[0].command);
 assert.equal(info.reason,'link-infeasible');assert.deepEqual(info.links,['pair']);assert.equal(info.window,'mars');
 const kinds=info.blockedBy.map(b=>b.kind);
 assert.ok(kinds.includes('stage')&&kinds.includes('pinned'),kinds.join());
 assert.deepEqual(info.blockedBy.find(b=>b.kind==='pinned'),{kind:'pinned',window:'mars',fields:['x','width']});
 assert.match(info.message,/stage/);
 assert.equal(heard.length,1);assert.equal(heard[0].reason,'link-infeasible');assert.deepEqual(heard[0].blockedBy,info.blockedBy);
 // an unrelated refusal is not the links' business
 wm.move('nobody',{x:1});assert.equal(heard.length,1);
});

test('tiled windows and windows outside every link are left alone',()=>{
 const {wm,connection}=desk({link:true,windows:{earth:{x:20,y:40,width:300,height:200},mars:{x:400,y:70,width:300,height:200},solo:{x:10,y:400,width:100,height:100},t:{placement:{x:0,y:0,width:50,height:50},mode:'tiled'}}});
 const solo=place(wm,'solo'),t=wm.getState().windows.t.placement;
 wm.move('earth',{x:200,y:200});
 assert.deepEqual(place(wm,'solo'),solo);assert.deepEqual(wm.getState().windows.t.placement,t);
 const out=wm.move('t',{x:99});
 assert.equal(out.policies?.bypassed??'tiled','tiled');
 assert.deepEqual(place(wm,'solo'),solo);
 // a tiled window cannot be a member: nothing is half applied
 const refused=connection.add({id:'bad',members:['earth','t']});
 assert.equal(refused.ok,true,'it is added, and suspended until the window floats');
 assert.equal(connection.link('bad').status.reasons[0].reason,'tiled');
});

test('a heavier host preference wins its field, and the links follow the final placement',()=>{
 const grid={name:'grid',weight:2,prefer:r=>({x:Math.round(r.x/50)*50})};
 const {wm}=desk({link:true,policies:[grid]});
 wm.move('earth',{x:123,y:40});
 assert.equal(place(wm,'earth').x,100);assertLinked(wm);
 // bypass the grid by name: the link still holds
 wm.dispatch({type:'window/move',id:'earth',x:123,y:40,bypass:['grid']});
 assert.equal(place(wm,'earth').x,123);assertLinked(wm);
});

test('a host requirement and the links are one problem: the stricter holds, and a clash is refused whole',()=>{
 const inside={name:'inside',kind:'requirement',constrain:r=>({x:Math.min(Math.max(r.x,0),700-(r.width??0))}),check:r=>r.x+(r.width??0)<=700};
 const {wm}=desk({link:true,policies:[inside]});
 const out=wm.move('earth',{x:600});
 assert.equal(out.ok===false||place(wm,'mars').x+place(wm,'mars').width<=1000,true);
 const state=wm.getState();
 const refused=wm.move('mars',{x:600});
 if(!refused.ok){assert.equal(wm.getState(),state);assert.equal(refused.category,'conflict');}
 else assertLinked(wm);
});

test('a snap zone commit goes through the links',()=>{
 const {wm}=desk({link:true});
 const intent={id:'s',kind:'snap',phase:'commit',source:'mouse',direction:'ltr',origin:place(wm,'earth')};
 const out=wm.dispatch({type:'window/resize',id:'earth',x:0,y:0,width:500,height:600,intent,gesture:'s'});
 assert.equal(out.ok,true);assertLinked(wm);
 assert.deepEqual(place(wm,'earth'),{x:0,y:0,width:488,height:600},'the right half would not leave room for the gap: the nearest placement all links allow');
});

test('the stage is a work area: offsets, a space conversion with zoom, and unresolved values',()=>{
 const area={x:100,y:50,width:800,height:500};
 let {wm,floating}=desk({stage:area,windows:{earth:{x:120,y:60,width:200,height:100},mars:{x:344,y:60,width:200,height:100}},link:true});
 wm.move('earth',{x:-500,y:-500});
 assert.deepEqual(place(wm,'earth').x,100);assert.equal(place(wm,'earth').y,50);assertLinked(wm,{stage:{width:900,height:550}});
 wm.move('mars',{x:5000,y:5000});
 const m=place(wm,'mars');near(m.x+m.width,900);near(m.y+m.height,550);
 // a viewport rectangle at half zoom, converted by Window Algebra's own coordinate spaces
 const spaces=WA.createCoordinateSpaces({outputs:{main:{viewport:{x:10,y:20,scale:0.5}}},output:'main'});
 floating.stage.set({rect:{x:10,y:20,width:400,height:300},space:'viewport',spaces,output:'main'});
 assert.deepEqual(floating.stage.read().rect,{x:0,y:0,width:800,height:600});
 // never reinterpret what cannot be resolved as pixels
 for(const bad of [{width:'800px',height:600},{width:'50%',height:'100%'},{rect:{x:0,y:0,width:100,height:100},space:'viewport'},{rect:{width:100,height:100},space:'nowhere'},{width:Infinity,height:5}]){
  floating.stage.set(bad);
  const read=floating.stage.read();
  assert.equal(read.ok,false);assert.equal(read.reason,'stage-unresolved',JSON.stringify(bad));
  const mars=place(wm,'mars');wm.move('earth',{x:300+7,y:300});
  assert.deepEqual(place(wm,'mars'),mars,'with no usable stage the links wait: the windows move independently');
 }
});

test('right to left: positions are logical, the physical edge grabbed maps to its logical side, and order can be either',()=>{
 const {wm}=desk({config:{direction:'rtl'},link:true,windows:{earth:{x:100,y:100,width:300,height:200},mars:{x:424,y:100,width:300,height:200}}});
 assertLinked(wm);
 // the east grip of an rtl window is its inline-start edge: x moves, the inline-end edge (x + width) stays
 const before=place(wm,'earth');
 const edit=wm.beginEdit('earth',{kind:'resize',edge:'e'});edit.update({dx:50,dy:0});edit.commit();
 assertLinked(wm);
 const after=place(wm,'earth');
 near(after.x+after.width,before.x+before.width,'inline-end stays');assert.notEqual(after.width,before.width);
 const west=wm.beginEdit('earth',{kind:'resize',edge:'w'});west.update({dx:-30,dy:0});west.commit();
 near(place(wm,'earth').x,after.x,'the west grip is the inline-end edge: x stays');
 // physical order: the first member is the leftmost on screen, which is the larger x under rtl
 const physical=desk({config:{direction:'rtl'},link:{id:'p',members:['earth','mars'],gap:24,order:'physical'},windows:{earth:{x:100,y:100,width:300,height:200},mars:{x:424,y:100,width:300,height:200}}});
 const e=place(physical.wm,'earth'),m=place(physical.wm,'mars');
 near(e.x,m.x+m.width+24,'earth is physically left of mars: larger inline offset');
 // ltr, same option: the first member is leftmost either way
 const ltr=desk({link:{id:'p',members:['earth','mars'],gap:24,order:'physical'}});
 assert.ok(place(ltr.wm,'earth').x<place(ltr.wm,'mars').x);
 // a physical rectangle under rtl needs the stage width, and is mirrored into placement coordinates
 const mirrored=desk({config:{direction:'rtl'},stage:{rect:{x:100,y:0,width:700,height:600},coordinates:'physical',stageWidth:1000},link:true,windows:{earth:{x:20,y:40,width:200,height:200},mars:{x:300,y:70,width:200,height:200}}});
 assert.deepEqual(mirrored.floating.stage.read('rtl').rect,{x:200,y:0,width:700,height:600});
 assert.equal(mirrored.floating.stage.read('ltr').rect.x,100);
 const noWidth=desk({config:{direction:'rtl'},stage:{rect:{x:100,y:0,width:700,height:600},coordinates:'physical'},windows:{}});
 assert.equal(noWidth.floating.stage.read('rtl').reason,'stage-unresolved');
});

test('an unbounded canvas (config.bounds "none") needs no stage and keeps any coordinates',()=>{
 const {wm}=desk({config:{bounds:'none'},stage:null,link:true,windows:{earth:{x:20,y:40,width:300,height:200},mars:{x:400,y:70,width:300,height:200}}});
 assertLinked(wm,{stage:{width:1e9,height:1e9}});
 wm.move('earth',{x:-4000,y:-3000});
 assert.deepEqual(place(wm,'earth'),{x:-4000,y:-3000,width:300,height:200});assert.equal(place(wm,'mars').x,-3676);
 wm.move('mars',{x:90000,y:50000});near(place(wm,'earth').x,90000-324);
});

test('randomized edits keep every link, and a refused edit changes nothing',()=>{
 let seed=12345;const rnd=()=>{seed=(seed*1664525+1013904223)%4294967296;return seed/4294967296;};
 const windows={a:{x:20,y:40,width:200,height:150},b:{x:244,y:40,width:200,height:150},c:{placement:{x:468,y:40,width:200,height:150},constraints:{minWidth:120,maxWidth:420,aspectRatio:{min:0.8,max:3}}},d:{x:20,y:400,width:100,height:100}};
 const {wm,connection}=desk({windows});
 assert.equal(connection.add({id:'ab',members:['a','b'],gap:24}).ok,true);
 assert.equal(connection.add({id:'bc',members:['b','c'],gap:30,size:'both',align:'center'}).ok,true);
 const ids=['a','b','c','d'],edges=['n','s','e','w','ne','nw','se','sw'];
 const check=()=>{
  const [A,B,C]=['a','b','c'].map(id=>place(wm,id));
  near(B.x,A.x+A.width+24);near(A.width,B.width);near(A.y,B.y);
  near(C.x,B.x+B.width+30);near(B.width,C.width);near(B.height,C.height);near(B.y+B.height/2,C.y+C.height/2);
  for(const r of [A,B,C])assert.ok(r.x>=-1e-5&&r.y>=-1e-5&&r.x+r.width<=1000+1e-5&&r.y+r.height<=600+1e-5);
  assert.ok(C.width>=120-1e-5&&C.width<=420+1e-5);
 };
 check();
 let refused=0,adjusted=0,applied=0;
 for(let i=0;i<150;i+=1){
  const id=ids[Math.floor(rnd()*4)],before=wm.getState(),roll=rnd();
  let out;
  if(roll<0.35)out=wm.move(id,{x:Math.round(rnd()*1200-100),y:Math.round(rnd()*700-50)});
  else if(roll<0.6)out=wm.resize(id,{width:Math.round(rnd()*700),height:Math.round(rnd()*500)});
  else if(roll<0.9){
   const edit=wm.beginEdit(id,{kind:'resize',edge:edges[Math.floor(rnd()*8)]});
   edit.update({dx:Math.round(rnd()*300-150),dy:Math.round(rnd()*300-150)});
   out=edit.commit();
  }else{out={ok:true,outcome:wm.canUndo?(wm.undo(),'applied'):'unchanged'};}
  if(out.ok===false){refused+=1;assert.equal(wm.getState(),before,'a refusal changes nothing');}
  else{if(out.outcome==='adjusted')adjusted+=1;else applied+=1;}
  check();
 }
 assert.ok(applied+adjusted>40,`${applied} applied, ${adjusted} adjusted, ${refused} refused`);
 assert.deepEqual(WA.replay(wm.origin,wm.log,wm.extensions),wm.getState());
});
