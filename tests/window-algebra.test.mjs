// constrain#1 and #7: linked floating windows as Window Algebra geometry policies.
import test from 'node:test';
import assert from 'node:assert/strict';
import {WA,STAGE,near,place,desk,assertLinked} from './window-algebra-helpers.mjs';
import * as adapter from '../extensions/window-algebra.mjs';

test('moving either window moves the other with equal widths, aligned tops and a fixed gap',()=>{
 const {wm}=desk({link:true});
 assertLinked(wm);
 assert.equal(wm.move('earth',{x:100,y:10}).outcome,'applied');
 assertLinked(wm);
 assert.deepEqual(place(wm,'mars'),{x:424,y:10,width:300,height:200});
 assert.equal(wm.move('mars',{x:500,y:300}).ok,true);
 assertLinked(wm);
 assert.deepEqual(place(wm,'earth'),{x:176,y:300,width:300,height:200});
});

test('a resize from either window keeps the link, for every edge and corner, with the opposite edge anchored',()=>{
 for(const edge of ['e','w','s','n','se','sw','ne','nw']){
  for(const id of ['earth','mars']){
   const {wm}=desk({link:true,windows:{earth:{x:100,y:100,width:300,height:200},mars:{x:424,y:100,width:300,height:200}}});
   const before=place(wm,id);
   const edit=wm.beginEdit(id,{kind:'resize',edge});
   assert.notEqual(edit.ok,false,`${edge} ${id} refused`);
   assert.equal(edit.update({dx:edge.includes('e')?40:edge.includes('w')?-40:0,dy:edge.includes('s')?30:edge.includes('n')?-30:0}).ok,true);
   assert.equal(edit.commit().ok,true);
   assertLinked(wm);
   const after=place(wm,id);
   if(edge.includes('w'))near(after.x+after.width,before.x+before.width,`${id} ${edge}: east edge anchored`);
   if(edge.includes('e'))near(after.x,before.x,`${id} ${edge}: west edge anchored`);
   if(edge.includes('n'))near(after.y+after.height,before.y+before.height,`${id} ${edge}: south edge anchored`);
   if(edge.includes('s'))near(after.y,before.y,`${id} ${edge}: north edge anchored`);
  }
 }
});

test('native size limits are respected jointly: the linked window may be the one that limits',()=>{
 const {wm}=desk({link:true,windows:{earth:{x:20,y:40,width:300,height:200},mars:{placement:{x:344,y:40,width:300,height:200},constraints:{minWidth:200,maxWidth:380}}}});
 const out=wm.resize('earth',{width:900});
 assert.equal(out.outcome,'adjusted');
 assertLinked(wm);
 assert.equal(place(wm,'earth').width,380,'mars cannot be wider than 380, so neither can earth');
 assert.equal(out.edits.find(e=>e.id==='earth'&&e.field==='width').accepted,380);
 const small=wm.resize('mars',{width:10});
 assert.equal(small.ok,true);
 assert.equal(place(wm,'earth').width,200);
 assertLinked(wm);
});

test('an exact aspect ratio, an aspect range and size increments hold together with the link',()=>{
 let {wm}=desk({link:true,windows:{earth:{x:20,y:40,width:300,height:150},mars:{placement:{x:344,y:40,width:300,height:150},constraints:{aspectRatio:2}}}});
 assert.equal(wm.resize('earth',{width:400,height:50}).ok,true);
 assertLinked(wm);
 assert.equal(place(wm,'mars').width/place(wm,'mars').height,2,'mars keeps its ratio when the equal width changes');
 ({wm}=desk({link:{id:'p',members:['earth','mars'],gap:24,size:'both'},windows:{earth:{x:20,y:40,width:300,height:200},mars:{placement:{x:344,y:40,width:300,height:200},constraints:{aspectRatio:{min:1,max:2}}}}}));
 assert.equal(wm.resize('earth',{width:300,height:50}).ok,true);
 const m=place(wm,'mars');assert.ok(m.width/m.height<=2+1e-6&&m.width/m.height>=1-1e-6);
 ({wm}=desk({link:true,windows:{earth:{x:20,y:40,width:300,height:200},mars:{placement:{x:344,y:40,width:300,height:200},constraints:{widthIncrement:50,baseWidth:0,minWidth:50}}}}));
 assert.equal(wm.resize('earth',{width:410}).ok,true);
 assert.equal(place(wm,'earth').width%50,0,'on the grid');
 assert.equal(place(wm,'earth').width,place(wm,'mars').width);
 assertLinked(wm);
});

test('a placement no link can live with is refused whole, with the reasons, and nothing changes',()=>{
 const {wm}=desk({link:true,windows:{earth:{x:20,y:40,width:300,height:200},mars:{placement:{x:344,y:40,width:300,height:200},constraints:{minWidth:300}}}});
 const before=wm.getState(),log=wm.log.length;
 // earth is moved at a size mars cannot take: a move cannot change size, and mars cannot be narrower than 300
 const out=wm.resize('earth',{width:100});
 assert.equal(out.ok,true,'a resize is repaired: both stay 300 wide');
 assert.equal(place(wm,'earth').width,300);
 // a hand-written command that no link can live with: a size mars cannot take, with bypass naming no link
 const bad=wm.dispatch({type:'window/move',id:'mars',x:900,y:40});
 assert.equal(bad.outcome,'adjusted','moving past the stage edge is repaired to the nearest placement');
 assert.equal(wm.getState().windows.mars.placement.x+300<=1000+1e-6,true);
 assert.ok(before!==wm.getState()&&wm.log.length>log);
 // refused: the stage is too small for two windows of 300 and a gap of 24
 const tight=desk({link:true,windows:{earth:{x:0,y:0,width:300,height:100},mars:{placement:{x:324,y:0,width:300,height:100},constraints:{minWidth:300}}},stage:{width:650,height:600}});
 const state=tight.wm.getState();
 const steps=tight.wm.log.length;
 tight.floating.stage.set({width:600,height:600});
 const refused=tight.wm.move('earth',{x:5});
 assert.equal(refused.ok,false);
 assert.equal(refused.reason,'policy-violation');
 assert.equal(refused.category,'conflict');
 assert.equal(refused.detail.reason,'link-infeasible');
 assert.deepEqual(refused.detail.links,['pair']);
 const kinds=refused.detail.blockedBy.map(b=>b.kind);
 assert.ok(kinds.includes('stage')&&kinds.includes('native-limit')&&kinds.includes('link-gap'),kinds.join());
 assert.match(refused.detail.message,/stage/);
 assert.equal(tight.wm.getState(),state,'the state is the same object: nothing changed');
 assert.equal(tight.wm.log.length,steps);
});
