// The Compare page in a real browser (constrain#10, with #8, #9, #26, #27): both modes with the same controls and content, real
// pointer gestures, persistent snapping with a previewed Shift release, the inspector by keyboard, an impossible configuration with
// guided recovery, automatic groups and conditions, reduced motion, narrow screens and cleanup.
// CONSTRAIN_ENGINES=chromium limits the engines (the default is all three, like the other browser suites).
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {createServer,preview} from 'vite';
import {chromium,firefox,webkit} from 'playwright';
const configFile=fileURLToPath(new URL('../tooling/site.config.mjs',import.meta.url));
const server=process.env.CONSTRAIN_TEST_PRODUCTION?await preview({configFile,preview:{host:'127.0.0.1',port:0,strictPort:false}}):await createServer({configFile,server:{host:'127.0.0.1',port:0,strictPort:false}});
if(server.listen)await server.listen();
const url=`http://127.0.0.1:${server.httpServer.address().port}/compare.html`;
const wanted=(process.env.CONSTRAIN_ENGINES??'chromium,firefox,webkit').split(',');
const near=(a,b,message,e=0.8)=>assert.ok(Math.abs(a-b)<=e,`${message??''} ${a} != ${b}`);
const place=(page,id)=>page.evaluate(id=>({...compareDemo.wm.getState().windows[id].placement}),id);
const box=(page,id,selector)=>page.evaluate(([id,selector])=>{const el=selector?compareDemo.renderer.elementFor(id).querySelector(selector):compareDemo.renderer.elementFor(id);const r=el.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};},[id,selector]);
// two frames, then until the page has stopped scrolling (the demo CSS may scroll smoothly after a focus)
const settle=page=>page.evaluate(()=>new Promise(done=>{let last=-1,still=0;const tick=()=>{const y=scrollY;still=y===last?still+1:0;last=y;if(still>=3)done();else requestAnimationFrame(tick);};requestAnimationFrame(()=>requestAnimationFrame(tick));}));
const center=b=>({x:b.x+b.width/2,y:b.y+b.height/2});
const drag=async(page,from,to,{steps=8,release=true,key}={})=>{
 await page.mouse.move(from.x,from.y);await page.mouse.down();
 await page.mouse.move((from.x+to.x)/2,(from.y+to.y)/2,{steps});await page.mouse.move(to.x,to.y,{steps});
 if(key)await page.keyboard.down(key);
 await settle(page);
 if(release)await page.mouse.up();
 if(key)await page.keyboard.up(key);
 await settle(page);
};
// A grab point is trusted only once the title really is under it (a scroll after a focus may still be moving the page).
const titleOf=async(page,id)=>{
 for(let i=0;i<20;i+=1){
  await settle(page);
  const b=await box(page,id,'[data-wa-chrome-title]');
  const ok=await page.evaluate(([id,x,y])=>{const el=document.elementFromPoint(x,y);return Boolean(el&&compareDemo.renderer.elementFor(id).contains(el));},[id,b.x+b.width/2,b.y+b.height/2]);
  if(ok&&b.y>0&&b.y+b.height<1100)return b;
  await page.locator(`[data-wm-id="${id}"], #desk`).first().scrollIntoViewIfNeeded().catch(()=>{});
  await page.waitForTimeout(50);
 }
 throw new Error(`could not find the ${id} title bar under the pointer`);
};
const marks=(page,selector='')=>page.locator(`[data-wm-overlay-layer] ${selector}`);
const links=page=>page.evaluate(()=>compareDemo.connection.links.map(l=>({id:l.id,members:l.members.map(m=>m.id),axis:l.axis,gap:l.gap,size:l.size,enabled:l.enabled,state:l.status.state,span:l.span})));
const mode=async(page,value)=>{await page.check(`input[name=mode][value=${value}]`);await settle(page);};
const reset=async page=>{await page.click('#reset');await settle(page);};
try{for(const [name,type]of Object.entries({chromium,firefox,webkit}).filter(([key])=>wanted.includes(key))){
 const browser=await type.launch();try{
  const page=await browser.newPage({viewport:{width:1440,height:1100}}),errors=[];
  const sandboxProbe=/Blocked a frame.*sandboxed/;page.on('pageerror',e=>{if(!sandboxProbe.test(e.message))errors.push(e.message);});page.on('console',m=>{if(m.type()==='error'&&!/Blocked a frame.*sandboxed/.test(m.text()))errors.push(m.text());});
  await page.goto(url);await page.addStyleTag({content:'html{scroll-behavior:auto!important}'});await page.waitForLoadState('load');
  await page.waitForFunction(()=>globalThis.compareDemo&&document.querySelector('#desk').dataset.ready==='true');await page.waitForLoadState('networkidle');
  await page.waitForFunction(()=>compareDemo.renderer.elementFor('editor')&&compareDemo.renderer.elementFor('preview')&&compareDemo.renderer.elementFor('console'));
  await page.waitForTimeout(400);await settle(page);

  // ---- the surfaces: editable source, a sandboxed live preview, a working console
  assert.equal(await page.getAttribute('#preview-frame','sandbox'),'allow-scripts','the preview is sandboxed without same-origin');
  const isolated=await page.evaluate(()=>{try{return document.querySelector('#preview-frame').contentDocument===null;}catch{return true;}});
  assert.equal(isolated,true,'the page cannot read the preview');
  await page.waitForFunction(()=>compareDemo.panes.logLines().includes('ready'));
  await page.fill('#source','<h1 id="t">Edited</h1><script>console.log("v2")</script>');
  await page.waitForFunction(()=>compareDemo.panes.logLines().includes('v2'));
  await page.fill('#console-input','document.getElementById("t").textContent');await page.press('#console-input','Enter');
  await page.waitForFunction(()=>compareDemo.panes.logLines().includes('< Edited'));
  await page.fill('#console-input','parent.document.title');await page.press('#console-input','Enter');
  await page.waitForFunction(()=>compareDemo.panes.logLines().some(l=>/SecurityError|Blocked|cross-origin|denied/i.test(l)),null,{timeout:5000});

  // ---- alone: the controls arrange once, and nothing keeps the arrangement
  assert.equal(await page.textContent('#mode-out'),'Window Algebra alone');
  await page.fill('#gap','40');
  await settle(page);
  let e=await place(page,'editor'),p=await place(page,'preview');
  near(p.x,e.x+e.width+40,'arranged once: gap');near(p.width,e.width,'arranged once: equal widths');near(p.y,e.y,'arranged once: tops');
  const bar=await titleOf(page,'editor');
  await drag(page,center(bar),{x:center(bar).x+90,y:center(bar).y+30});
  const e1=await place(page,'editor'),p1=await place(page,'preview');
  assert.notDeepEqual(e1,e);assert.deepEqual(p1,p,'alone, the preview is left behind');
  // typed content and focus survive a switch of mode
  await page.click('#source');await page.keyboard.type(' typed');
  const source=await page.inputValue('#source');
  await page.focus('#source');
  await page.evaluate(()=>document.querySelector('input[name=mode][value=constrain]').click());await settle(page);
  assert.equal(await page.inputValue('#source'),source,'content is not reset');
  assert.equal(await page.evaluate(()=>document.activeElement?.id),'source','focus stays where it was');
  assert.equal(await page.evaluate(()=>document.activeElement.selectionStart===document.activeElement.value.length),true,'and so does the caret');
  e=await place(page,'editor');p=await place(page,'preview');
  near(p.x,e.x+e.width+40,'with Constrain: gap');near(p.width,e.width,'equal widths');near(p.y,e.y,'aligned tops');
  assert.equal(await page.textContent('#mode-out'),'With Constrain');
  const undoAfterSwitch=await page.textContent('#undo-label');
  assert.equal(undoAfterSwitch,'Switch to With Constrain','switching modes is a step of its own, named for what it does');
  await page.click('#undo');await settle(page);
  assert.equal(await page.isChecked('input[name=mode][value=alone]'),true,'undo moved the radios with the state');
  assert.equal(await page.textContent('#mode-out'),'Window Algebra alone');
  assert.equal((await links(page)).find(l=>l.id==='pair').enabled,false);
  await page.click('#redo');await settle(page);
  assert.equal(await page.isChecked('input[name=mode][value=constrain]'),true,'and so does redo');
  assert.equal(await page.textContent('#mode-out'),'With Constrain');
  assert.equal(await page.textContent('#undo-label'),'Switch to With Constrain');

  // ---- with Constrain: real gestures keep the pair
  const bar2=await titleOf(page,'editor');
  await drag(page,center(bar2),{x:center(bar2).x-40,y:center(bar2).y+50});
  let [ea,pa]=[await place(page,'editor'),await place(page,'preview')];
  near(pa.x,ea.x+ea.width+40,'drag: gap');near(pa.y,ea.y,'drag: tops');
  const grip=await box(page,'editor','[data-wm-handle="resize-e"]');
  await drag(page,center(grip),{x:center(grip).x+50,y:center(grip).y});
  [ea,pa]=[await place(page,'editor'),await place(page,'preview')];
  near(pa.width,ea.width,'resize: equal widths');near(pa.x,ea.x+ea.width+40,'resize: gap');
  // the gap control and equal heights
  await page.fill('#gap','12');await settle(page);
  [ea,pa]=[await place(page,'editor'),await place(page,'preview')];near(pa.x,ea.x+ea.width+12,'gap control');
  await page.check('#equal-heights');await settle(page);
  [ea,pa]=[await place(page,'editor'),await place(page,'preview')];near(pa.height,ea.height,'equal heights');
  // the console spans the pair
  await page.check('#spans');await settle(page);
  let c=await place(page,'console');[ea,pa]=[await place(page,'editor'),await place(page,'preview')];
  near(c.x,ea.x,'console starts with the editor');near(c.x+c.width,pa.x+pa.width,'console ends with the preview');assert.ok(c.y>=ea.y+ea.height,'below the pair');
  const eg=await titleOf(page,'preview');
  await drag(page,center(eg),{x:center(eg).x-30,y:center(eg).y-10});
  [ea,pa]=[await place(page,'editor'),await place(page,'preview')];c=await place(page,'console');
  near(c.x+c.width,pa.x+pa.width,'still spans after dragging the preview');near(c.x,ea.x,'still starts with the editor');
  // steps: close a member, resize the stage
  await page.click('[data-step=close-preview]');await settle(page);
  assert.match(await page.textContent('#link-out'),/suspended: preview unknown-window/);
  await page.click('[data-step=close-preview]');await settle(page);
  await page.click('[data-step=narrow-stage]');await page.waitForTimeout(150);
  [ea,pa]=[await place(page,'editor'),await place(page,'preview')];
  assert.ok(pa.x+pa.width<=600+1e-6,'inside the narrow desktop');
  await page.click('[data-step=narrow-stage]');await page.waitForTimeout(150);
  // undo / redo take a link edit and its placements together
  await page.fill('#gap','30');await settle(page);
  const gapped=await place(page,'preview');
  await page.click('#undo');await settle(page);
  assert.notDeepEqual(await place(page,'preview'),gapped);
  await page.click('#redo');await settle(page);assert.deepEqual(await place(page,'preview'),gapped);
  // save, change, restore (links and content)
  await page.click('#save');
  const savedSource=await page.inputValue('#source');
  await page.fill('#source','changed');await page.fill('#gap','50');await settle(page);
  await page.click('#restore');await settle(page);
  assert.equal(await page.inputValue('#source'),savedSource);assert.deepEqual(await place(page,'preview'),gapped);
  assert.match(await page.textContent('#saved-out'),/restored/);

  // ---- reset is separate from the mode
  await reset(page);
  assert.equal(await page.textContent('#mode-out'),'With Constrain','reset keeps the mode');
  assert.equal(await page.inputValue('#source').then(v=>v.includes('Hello, linked windows')),true,'and restores the source');
  e=await place(page,'editor');p=await place(page,'preview');near(p.x,e.x+e.width+24,'reset arrangement under Constrain');
  await mode(page,'alone');
  assert.equal((await links(page)).find(l=>l.id==='pair').enabled,false,'alone: links are off');

  // ---- persistent snapping with real gestures
  await mode(page,'constrain');await reset(page);
  await page.evaluate(()=>{compareDemo.connection.disable('pair',{history:false});compareDemo.wm.move('console',{x:40,y:340});compareDemo.wm.move('editor',{x:40,y:20});});
  await settle(page);
  const undoBefore=await page.textContent('#undo-label');
  const cbar=await titleOf(page,'console'),ed=await place(page,'editor');
  // drag the console to sit 10 px under the editor, holding Shift at the end: the preview shows before release, a cancel leaves nothing
  const target={x:center(cbar).x+(ed.x-(await place(page,'console')).x),y:center(cbar).y+(ed.y+ed.height+10-(await place(page,'console')).y)};
  await page.keyboard.down('Shift');
  await drag(page,center(cbar),target,{release:false});
  assert.ok(await marks(page,'[data-kind=preview]').count()>=1,'a candidate rectangle is shown before release');
  assert.match(await marks(page,'[data-kind=preview]').first().getAttribute('aria-label')??await marks(page,'[data-kind=preview]').first().textContent(),/.+/);
  assert.equal(await page.textContent('#undo-label'),undoBefore,'the preview did not touch history');
  assert.equal((await links(page)).filter(l=>l.id.startsWith('snap:')).length,0,'and created no link');
  await page.keyboard.press('Escape');await page.mouse.up();await page.keyboard.up('Shift');await settle(page);
  assert.equal((await links(page)).filter(l=>l.id.startsWith('snap:')).length,0,'a cancelled gesture leaves no hidden link');
  assert.equal(await marks(page,'[data-kind=preview]').count(),0,'and no preview');
  // the same drag, released with Shift: the link and the drop are one undo step
  const cbar2=await titleOf(page,'console');const cur=await place(page,'console');
  const target2={x:center(cbar2).x+(ed.x-cur.x),y:center(cbar2).y+(ed.y+ed.height+10-cur.y)};
  await page.keyboard.down('Shift');await drag(page,center(cbar2),target2,{key:undefined});await page.keyboard.up('Shift');
  // (Shift was down for the whole gesture, including the release)
  const snapLinks=(await links(page)).filter(l=>l.id.startsWith('snap:'));
  assert.equal(snapLinks.length,1,JSON.stringify(await links(page)));
  assert.deepEqual(snapLinks[0].members.sort(),['console','editor']);
  const ce=await place(page,'editor'),cc=await place(page,'console');near(cc.y,ce.y+ce.height+snapLinks[0].gap,'snapped under the editor');
  const edBar=await titleOf(page,'editor');await drag(page,center(edBar),{x:center(edBar).x+60,y:center(edBar).y+20});
  const ce2=await place(page,'editor'),cc2=await place(page,'console');near(cc2.y,ce2.y+ce2.height+snapLinks[0].gap,'the snapped link keeps holding from the other side');
  await page.click('#undo');await page.click('#undo');await settle(page);
  assert.equal((await links(page)).filter(l=>l.id.startsWith('snap:')).length,0,'one undo took the link and the drop together');
  // keyboard and touch alternatives
  await page.evaluate(()=>compareDemo.wm.move('console',{x:40,y:compareDemo.wm.getState().windows.editor.placement.y+compareDemo.wm.getState().windows.editor.placement.height+14}));
  await page.selectOption('#snap-window','console');await page.focus('#snap-link');await page.keyboard.press('Enter');await settle(page);
  assert.equal((await links(page)).filter(l=>l.id.startsWith('snap:')).length,1,'the button links it');
  await page.focus('#snap-unlink');await page.keyboard.press('Enter');await settle(page);
  assert.equal((await links(page)).filter(l=>l.id.startsWith('snap:')).length,0,'unlink removes it');
  await page.click('#snap-arm');assert.equal(await page.getAttribute('#snap-arm','aria-pressed'),'true');await page.click('#snap-arm');

  // ---- the inspector, by keyboard
  await reset(page);await page.evaluate(()=>compareDemo.connection.enable('pair',{history:false}));await settle(page);
  await page.focus('#insp-links');
  assert.equal(await page.inputValue('#insp-links').then(v=>v===''),true,'nothing selected yet');
  await page.keyboard.press('ArrowDown');
  assert.equal(await page.inputValue('#insp-links'),'pair');
  assert.equal(await page.evaluate(()=>compareDemo.view.selected),'pair');
  assert.ok(await marks(page,'[data-kind=guide]').count()>=1,'the alignment guide is shown for the selected link');
  assert.ok(await marks(page,'[data-kind=distance]').count()>=1,'and the distance');
  assert.equal(await marks(page,'[role=button]').count(),1,'one interactive handle, with a label');
  assert.match(await marks(page,'[role=button]').getAttribute('aria-label'),/Adjust the gap of pair/);
  // decoration never takes a click
  const deco=await marks(page,'[data-kind=distance]').first().evaluate(el=>getComputedStyle(el).pointerEvents);assert.equal(deco,'none');
  // a change from the inspector shows its preview first; the second press keeps it
  const labelBefore=await page.textContent('#undo-label'),gapBefore=(await links(page))[0].gap;
  await page.fill('#insp-gap','60');await page.click('#insp-apply');await settle(page);
  assert.ok(await marks(page,'[data-kind=preview]').count()>=1,'Apply previews before it commits');
  assert.match(await page.textContent('#insp-note'),/Preview: .*again to keep it/);
  assert.equal((await links(page))[0].gap,gapBefore,'nothing changed yet');assert.equal(await page.textContent('#undo-label'),labelBefore,'and no history entry');
  await page.click('#insp-apply');await settle(page);
  assert.equal(await marks(page,'[data-kind=preview]').count(),0,'the preview is gone once kept');
  e=await place(page,'editor');p=await place(page,'preview');near(p.x,e.x+e.width+60,'the inspector edited the gap');
  await page.click('#insp-toggle');await settle(page);assert.equal((await links(page))[0].enabled,true,'Turn off previews first');await page.click('#insp-toggle');await settle(page);
  assert.equal((await links(page))[0].enabled,false);assert.match(await page.textContent('#insp-links option:checked'),/disabled/);
  await page.click('#insp-toggle');await page.click('#insp-toggle');await settle(page);assert.equal((await links(page))[0].enabled,true);
  // a preview is cancelled by Escape, and by changing the field
  await page.fill('#insp-gap','70');await page.click('#insp-apply');assert.ok(await marks(page,'[data-kind=preview]').count()>=1);
  await page.keyboard.press('Escape');assert.equal(await marks(page,'[data-kind=preview]').count(),0,'Escape cancels the preview');
  assert.equal(await page.evaluate(()=>compareDemo.view.selected),'pair','and keeps the selection');
  // the inspector is not rebuilt under the person: a half-typed value and the focused control survive changes elsewhere
  await page.fill('#insp-gap','77');await page.focus('#insp-gap');
  await page.evaluate(()=>{compareDemo.wm.move('console',{x:61,y:355});compareDemo.wm.move('console',{x:62,y:356});});await settle(page);
  assert.equal(await page.inputValue('#insp-gap'),'77','a typed value is not overwritten');
  assert.equal(await page.evaluate(()=>document.activeElement?.id),'insp-gap','and focus stays');
  const kept=await page.evaluate(()=>{const o=document.querySelector('#insp-links option');o.dataset.mark='same';return true;});
  await page.evaluate(()=>compareDemo.wm.move('console',{x:63,y:357}));await settle(page);
  assert.equal(await page.evaluate(()=>document.querySelector('#insp-links option').dataset.mark),'same',`the list keeps its nodes (${kept})`);
  await page.fill('#insp-gap','60');await page.evaluate(()=>document.querySelector('#insp-gap').blur());
  // the gap handle by keyboard: arrows preview (no history), Enter keeps, Escape cancels
  const handle=marks(page,'[role=button]');await handle.focus();
  const label0=await page.textContent('#undo-label');
  await page.keyboard.press('ArrowRight');await page.keyboard.press('ArrowRight');
  assert.ok(await marks(page,'[data-kind=preview]').count()>=1,'the handle previews the new gap');
  assert.equal(await page.textContent('#undo-label'),label0,'without touching history');
  await page.keyboard.press('Escape');await settle(page);
  assert.equal(await marks(page,'[data-kind=preview]').count(),0,'cancel clears it');
  assert.equal((await links(page))[0].gap,60);
  await page.locator('[data-wm-overlay-layer] [role=button]').focus();await page.keyboard.press('ArrowRight');await page.keyboard.press('Enter');await settle(page);
  assert.ok((await links(page))[0].gap>60,'Enter keeps the previewed gap');
  assert.equal(await page.textContent('#undo-label'),'Adjust gap');
  // why did it move: drag and read the explanation
  const eb=await titleOf(page,'editor');await drag(page,center(eb),{x:center(eb).x+30,y:center(eb).y+20});
  const text=await page.textContent('#insp-explain');assert.match(text,/requested editor/);assert.match(text,/moved indirectly preview/);
  await page.locator('#insp-explain button:not([hidden]):has-text("Trace")').first().click();
  assert.ok(await marks(page,'[data-kind=outline]').count()>=1);
  // keyboard navigation in both directions, and Escape clears every highlight
  await page.evaluate(()=>compareDemo.connection.add({id:'second',members:['preview','console'],axis:'y',gap:10,size:'none'}));await settle(page);
  await page.focus('#insp-links');await page.keyboard.press('ArrowDown');assert.equal(await page.inputValue('#insp-links'),'second');
  await page.keyboard.press('ArrowUp');assert.equal(await page.inputValue('#insp-links'),'pair');
  await page.keyboard.press('Escape');await settle(page);
  assert.equal(await page.evaluate(()=>compareDemo.view.selected),null,'deselecting');
  assert.equal(await marks(page,'[data-kind=guide]').count(),0);assert.equal(await marks(page,'[role=button]').count(),0);
  assert.equal(await page.locator('[data-wm-overlay-layer] [id^="trace:"],[data-wm-overlay-layer] [data-id^="trace:"]').count(),0,'and clears the trace');
  await page.evaluate(()=>compareDemo.connection.remove('second'));
  // add and delete from the inspector
  await page.selectOption('#add-first','editor');await page.selectOption('#add-second','console');await page.fill('#add-gap','8');await page.selectOption('#add-axis','y');
  await page.click('#add-link');await settle(page);
  assert.ok(!(await links(page)).some(l=>l.members.join()==='editor,console'),'Add link previews first');
  assert.ok(await marks(page,'[data-kind=preview]').count()>=0);
  await page.click('#add-link');await settle(page);
  assert.ok((await links(page)).some(l=>l.members.join()==='editor,console'));
  await page.click('#insp-delete');await settle(page);
  assert.ok(!(await links(page)).some(l=>l.members.join()==='editor,console'));

  // ---- an impossible configuration, with guided recovery
  await reset(page);await page.evaluate(()=>compareDemo.connection.enable('pair',{history:false}));await settle(page);
  const before=await place(page,'preview');
  await page.click('#impossible');await settle(page);
  assert.match(await page.textContent('#refusal'),/cannot take that place|Linked windows/i);
  const buttons=await page.locator('#insp-recovery button').allTextContents();
  assert.ok(buttons.some(t=>/Cancel/.test(t))&&buttons.some(t=>/Undo/.test(t))&&buttons.some(t=>/Close the gap/.test(t))&&buttons.some(t=>/Turn pair off/.test(t)),buttons.join('|'));
  assert.equal(await page.locator('#insp-recovery [role=alert]').count(),1,'the refusal is announced as text, not only color');
  await page.locator('#insp-recovery button:has-text("Close the gap")').click();await settle(page);
  assert.equal((await links(page))[0].gap,0,'recovery closed the gap');
  await page.click('#undo');await settle(page);
  assert.equal(await page.textContent('#undo-label'),'Make the windows at least 450 px wide','the impossible configuration is one step, with its limits');
  await page.click('#undo');await settle(page);
  assert.deepEqual(await page.evaluate(()=>['editor','preview'].map(id=>compareDemo.wm.getState().windows[id].constraints.minWidth)),[160,160],'one undo took both limits back');
  // a recovery that removes its own button leaves focus somewhere sensible
  await page.click('#impossible');await settle(page);
  await page.locator('#insp-recovery button:has-text("Undo")').focus();
  await page.locator('#insp-recovery button:has-text("Undo")').press('Enter');await settle(page);
  assert.equal(await page.evaluate(()=>document.activeElement?.id),'insp-links','after Undo, focus goes to the list of links');
  assert.equal(await page.locator('#insp-recovery [role=alert]').count(),0);

  // ---- groups and conditions
  await reset(page);await page.evaluate(()=>compareDemo.connection.enable('pair',{history:false}));
  await page.check('#groups-on');await settle(page);
  assert.match(await page.textContent('#groups-out'),/terminals: (active|inactive)/);
  await page.click('#term-open');await page.click('#term-open');await settle(page);
  let gl=(await links(page)).find(l=>l.id.startsWith('group:terminals'));
  assert.deepEqual(gl.members,['term-1','term-2']);
  await page.click('#term-open');await settle(page);
  gl=(await links(page)).find(l=>l.id.startsWith('group:terminals'));assert.equal(gl.members.length,3,'a new terminal joins');
  const w=await Promise.all(['term-1','term-2','term-3'].map(id=>place(page,id)));near(w[0].width,w[1].width,'equal widths');near(w[1].width,w[2].width,'equal widths');
  await page.click('#term-rename');await settle(page);
  assert.equal((await links(page)).find(l=>l.id.startsWith('group:terminals')).members.length,2,'renamed out of the group');
  await page.click('#term-rename');await settle(page);
  assert.equal((await links(page)).find(l=>l.id.startsWith('group:terminals')).members.length,3,'and back in');
  await page.fill('#stage-width','600');await page.waitForTimeout(200);await settle(page);
  assert.equal((await links(page)).find(l=>l.id.startsWith('group:terminals')).axis,'y','the breakpoint stacks the group');
  await page.fill('#stage-width','900');await page.waitForTimeout(200);await settle(page);
  assert.equal((await links(page)).find(l=>l.id.startsWith('group:terminals')).axis,'x');
  // floating <-> tiled
  await page.click('#preview-mode');await settle(page);
  assert.equal(await page.evaluate(()=>compareDemo.wm.getState().windows.preview.mode),'tiled');
  assert.match(await page.textContent('#groups-out'),/follow: inactive/);
  await page.click('#preview-mode');await settle(page);assert.equal(await page.evaluate(()=>compareDemo.wm.getState().windows.preview.mode),'floating');
  // the groups follow the mode, and an undo of the switch brings them back
  await mode(page,'alone');
  assert.ok(!(await links(page)).some(l=>l.id.startsWith('group:')),'alone: no group acts');
  await page.click('#undo');await settle(page);await page.waitForTimeout(100);await settle(page);
  assert.equal(await page.isChecked('input[name=mode][value=constrain]'),true,'undoing the switch turns Constrain back on');
  assert.ok((await links(page)).some(l=>l.id.startsWith('group:terminals')),'and the groups act again');
  // both features off: the independent comparison is intact
  await page.uncheck('#groups-on');await settle(page);
  assert.equal(await page.textContent('#groups-out'),'off');assert.ok(!(await links(page)).some(l=>l.id.startsWith('group:')));

  // ---- cleanup
  const cleaned=await page.evaluate(()=>{compareDemo.inspector.select('pair');compareDemo.view.dispose();compareDemo.snap.dispose();compareDemo.groups.dispose();return document.querySelectorAll('[data-wm-overlay-layer] *').length;});
  assert.equal(cleaned,0,'disposing the overlay removes every mark');
  assert.deepEqual(errors,[]);
  console.log(`${name}: both modes, real gestures, snapping, inspector, recovery, groups and cleanup`);

  // ---- reduced motion and narrow screens (a fresh page)
  const calm=await browser.newPage({viewport:{width:390,height:844},reducedMotion:'reduce'});
  const calmErrors=[];calm.on('pageerror',e=>calmErrors.push(e.message));
  await calm.goto(url);await calm.waitForFunction(()=>globalThis.compareDemo&&document.querySelector('#desk').dataset.ready==='true');await calm.waitForLoadState('networkidle');
  assert.equal(await calm.evaluate(()=>compareDemo.reduced),true,'reduced motion is read');
  assert.equal(await calm.evaluate(()=>[...document.querySelectorAll('button,select,input,[data-wm-overlay-layer] *')].every(el=>{const s=getComputedStyle(el);return s.transitionDuration.split(',').every(d=>parseFloat(d)===0)&&s.animationName==='none';})),true,'nothing animates under reduced motion');
  assert.ok(await calm.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'no page overflow at 390 px');
  assert.ok(await calm.locator('.lab-controls button').evaluateAll(bs=>bs.every(b=>b.getBoundingClientRect().right<=innerWidth+1)),'controls stay reachable');
  await calm.check('input[name=mode][value=constrain]');await calm.fill('#stage-width','480');await calm.waitForTimeout(200);
  const [ce3,cp3]=await Promise.all([calm.evaluate(()=>compareDemo.wm.getState().windows.editor.placement),calm.evaluate(()=>compareDemo.wm.getState().windows.preview.placement)]);
  assert.ok(cp3.x+cp3.width<=480+1e-6&&ce3.x>=0,'the pair fits the narrow desktop');
  assert.deepEqual(calmErrors,[]);
  await calm.close();
 }finally{await browser.close();}
}}finally{await server.close();}
