// The Windows page in a real browser: real pointer drags and resizes, undo, the bypass, simulation, reflow and narrow screens.
// CONSTRAIN_ENGINES=chromium limits the engines (the default is all three, like the other browser suites).
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {createServer,preview} from 'vite';
import {chromium,firefox,webkit} from 'playwright';
const configFile=fileURLToPath(new URL('../tooling/site.config.mjs',import.meta.url));
const server=process.env.CONSTRAIN_TEST_PRODUCTION?await preview({configFile,preview:{host:'127.0.0.1',port:0,strictPort:false}}):await createServer({configFile,server:{host:'127.0.0.1',port:0,strictPort:false}});if(server.listen)await server.listen();
const url=`http://127.0.0.1:${server.httpServer.address().port}/windows.html`;
const wanted=(process.env.CONSTRAIN_ENGINES??'chromium,firefox,webkit').split(',');
const near=(a,b,message,e=0.6)=>assert.ok(Math.abs(a-b)<=e,`${message??''} ${a} != ${b}`);
const placement=(page,id)=>page.evaluate(id=>({...windowDemo.wm.getState().windows[id].placement}),id);
const box=(page,id,selector)=>page.evaluate(([id,selector])=>{const el=selector?windowDemo.renderer.elementFor(id).querySelector(selector):windowDemo.renderer.elementFor(id);const r=el.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};},[id,selector]);
const settle=page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
const linked=async(page,gap=24)=>{
 await settle(page);
 const [e,m]=[await placement(page,'earth'),await placement(page,'mars')];
 near(m.x,e.x+e.width+gap,'gap');near(e.width,m.width,'equal widths');near(e.y,m.y,'aligned tops');
 // what the browser shows is what the manager accepted
 for(const [id,p] of [['earth',e],['mars',m]]){const root=await box(page,'earth'),stage=await page.locator('#desktop').boundingBox();const b=await box(page,id);near(b.x-stage.x,p.x,`${id} rendered x`);near(b.y-stage.y,p.y,`${id} rendered y`);near(b.width,p.width,`${id} rendered width`);void root;}
 return [e,m];
};
const drag=async(page,from,to,{steps=8}={})=>{await page.mouse.move(from.x,from.y);await page.mouse.down();await page.mouse.move((from.x+to.x)/2,(from.y+to.y)/2,{steps});await page.mouse.move(to.x,to.y,{steps});await page.mouse.up();await page.waitForTimeout(60);};
const center=b=>({x:b.x+b.width/2,y:b.y+b.height/2});
try{for(const [name,type]of Object.entries({chromium,firefox,webkit}).filter(([key])=>wanted.includes(key))){
 const browser=await type.launch();try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  await page.goto(url);await page.waitForLoadState('load');await page.waitForFunction(()=>globalThis.windowDemo&&document.querySelector('#desktop').dataset.ready==='true');await page.waitForLoadState('networkidle');
  await page.waitForFunction(()=>windowDemo.renderer.elementFor('mars'));
  let [earth0,mars0]=await linked(page);
  assert.equal(await page.textContent('#status'),'active');

  // a real drag of the Earth title bar: Mars comes along
  const bar=await box(page,"earth","[data-wa-chrome-title]");
  await drag(page,{x:bar.x+bar.width/2-40,y:bar.y+bar.height/2},{x:bar.x+bar.width/2+60,y:bar.y+bar.height/2+40});
  let [earth1,mars1]=await linked(page);
  near(earth1.x,earth0.x+100,'earth moved with the pointer',3);near(mars1.x-mars0.x,earth1.x-earth0.x,'mars moved by the same amount');near(mars1.y-mars0.y,earth1.y-earth0.y);
  // a real drag of Mars, the other direction
  const marsBar=await box(page,'mars','[data-wa-chrome-title]');
  await drag(page,center(marsBar),{x:center(marsBar).x-80,y:center(marsBar).y-20});
  await linked(page);
  // a real resize from Earth's east grip, then from Mars's west grip
  const grip=await box(page,'earth','[data-wm-handle="resize-e"]');
  const before=await placement(page,'earth');
  await drag(page,center(grip),{x:center(grip).x-60,y:center(grip).y});
  const [earth2,mars2]=await linked(page);
  near(earth2.width,before.width-60,'earth got narrower',3);near(earth2.x,before.x,'its west edge held');
  const west=await box(page,'mars','[data-wm-handle="resize-w"]');
  await drag(page,center(west),{x:center(west).x+30,y:center(west).y});
  const [earth3,mars3]=await linked(page);
  near(mars3.x+mars3.width,mars2.x+mars2.width,'mars kept its east edge',3);near(earth3.width,mars3.width);

  // undo and redo: one gesture, one step, focus is not a step
  const stateBefore=await page.evaluate(()=>JSON.stringify(windowDemo.wm.getState().windows));
  await page.click('#undo');await linked(page);
  assert.notEqual(await page.evaluate(()=>JSON.stringify(windowDemo.wm.getState().windows)),stateBefore);
  const undone=await placement(page,'earth');near(undone.width,earth2.width,'undo took back the Mars resize and its Earth companion together');
  await page.click('#redo');near((await placement(page,'earth')).width,earth3.width);await linked(page);
  const label0=await page.textContent('#undo-label');
  const titleOfMars=await box(page,'mars','[data-wa-chrome-title]');await page.mouse.click(center(titleOfMars).x,center(titleOfMars).y);
  assert.equal(await page.textContent('#undo-label'),label0,'focusing a window is not an undo step');

  // the link is state: unlinking and relinking are steps too
  await page.uncheck('#linked');assert.equal(await page.textContent('#status'),'disabled');
  const solo=await placement(page,'mars');
  await drag(page,center(await box(page,'earth','[data-wa-chrome-title]')),{x:center(await box(page,'earth','[data-wa-chrome-title]')).x+30,y:center(await box(page,'earth','[data-wa-chrome-title]')).y+10});
  assert.deepEqual(await placement(page,'mars'),solo,'independent while unlinked');
  await page.check('#linked');await linked(page);
  assert.equal(await page.textContent('#undo-label'),'Enable link');

  // bypass with the modifier: the whole gesture is unlinked, then the link resumes and repairs the pair
  const marsHome=await placement(page,'mars');
  await page.keyboard.down('Alt');
  const eb=await box(page,'earth','[data-wa-chrome-title]');
  await drag(page,center(eb),{x:center(eb).x+50,y:center(eb).y+30});
  await page.keyboard.up('Alt');
  assert.deepEqual(await placement(page,'mars'),marsHome,'Alt: mars stayed');
  const eb2=await box(page,'earth','[data-wa-chrome-title]');
  await drag(page,center(eb2),{x:center(eb2).x+10,y:center(eb2).y});
  if(process.env.DEBUG_WINDOWS)console.log(await page.evaluate(()=>JSON.stringify(Object.values(windowDemo.wm.getState().windows).map(w=>[w.id,w.status,w.mode,w.placement]))),JSON.stringify(eb2));
  await linked(page);
  // the accessible equivalent
  await page.focus('#bypass-next');await page.keyboard.press('Enter');
  assert.equal(await page.getAttribute('#bypass-next','aria-pressed'),'true');
  const mh=await placement(page,'mars');const eb3=await box(page,'earth','[data-wa-chrome-title]');
  await drag(page,center(eb3),{x:center(eb3).x-40,y:center(eb3).y});
  assert.deepEqual(await placement(page,'mars'),mh);assert.equal(await page.getAttribute('#bypass-next','aria-pressed'),'false');
  const eb4=await box(page,'earth','[data-wa-chrome-title]');
  await drag(page,center(eb4),{x:center(eb4).x+5,y:center(eb4).y});await linked(page);

  // simulation: a preview says what a drag would commit, and changes nothing
  const check=await page.evaluate(()=>{
   const command={type:'window/resize',id:'earth',width:2000};
   const before=JSON.stringify(windowDemo.wm.getState());
   const preview=windowDemo.connection.preview(command);
   const untouched=JSON.stringify(windowDemo.wm.getState())===before;
   const done=windowDemo.wm.dispatch(command);
   return {untouched,same:JSON.stringify(done.state)===JSON.stringify(preview.state),outcome:[preview.outcome,done.outcome]};
  });
  assert.deepEqual(check,{untouched:true,same:true,outcome:['adjusted','adjusted']});
  await linked(page);

  // a native limit is respected from either window
  await page.click('#limit-mars');
  const limited=await placement(page,'mars');assert.ok(limited.width<=360+1e-6);near((await placement(page,'earth')).width,limited.width);
  const gripE=await box(page,'earth','[data-wm-handle="resize-e"]');
  await drag(page,center(gripE),{x:center(gripE).x+200,y:center(gripE).y});
  assert.ok((await placement(page,'earth')).width<=360+1e-6,'earth cannot be wider than mars may be');await linked(page);
  await page.click('#limit-mars');

  // minimize: the link is suspended with its reason, then resumes
  await page.click('#minimize-mars');
  assert.match(await page.textContent('#status'),/suspended: mars minimized/);
  const e5=await placement(page,'earth');const ebm=await box(page,'earth','[data-wa-chrome-title]');
  await drag(page,center(ebm),{x:center(ebm).x+20,y:center(ebm).y+20});
  assert.notDeepEqual(await placement(page,'earth'),e5);
  await page.click('#minimize-mars');assert.equal(await page.textContent('#status'),'active');
  // the link resumes lazily: nothing moved by itself, so the pair is out of line until the next edit or an explicit realign
  const out=await placement(page,'earth');assert.notEqual(out.y,(await placement(page,'mars')).y);
  await page.evaluate(()=>windowDemo.connection.realign('planets'));assert.equal(await page.textContent('#undo-label'),'Realign linked windows');await linked(page);

  // the desktop width: staged bounds, nothing re-created, no new undo step; growing returns the layout
  const surfaceBefore=await page.evaluate(()=>windowDemo.renderer.elementFor('earth')===(globalThis.__earth??=windowDemo.renderer.elementFor('earth')));
  const label=await page.textContent('#undo-label');
  const home=[await placement(page,'earth'),await placement(page,'mars')];
  if(process.env.DEBUG_WINDOWS)console.log('home',JSON.stringify(home),await page.evaluate(()=>JSON.stringify(windowDemo.wm.log.slice(-4).map(c=>[c.type,c.id,c.x,c.y,c.width,c.intent?.phase]))));
  await page.locator('#desktop-width').fill('560');await page.waitForTimeout(120);
  const small=[await placement(page,'earth'),await placement(page,'mars')];
  assert.ok(small[1].x+small[1].width<=560+1e-6,'inside the narrower desktop');await linked(page);
  assert.equal(await page.textContent('#undo-label'),label,'a reflow is not an undo step');
  assert.ok(surfaceBefore);assert.equal(await page.evaluate(()=>windowDemo.renderer.elementFor('earth')===globalThis.__earth),true,'the window element was not re-created');
  await page.locator('#desktop-width').fill('900');await page.waitForTimeout(120);
  if(process.env.DEBUG_WINDOWS)console.log('small',JSON.stringify(small),'after',JSON.stringify([await placement(page,'earth'),await placement(page,'mars')]),await page.evaluate(()=>JSON.stringify(windowDemo.wm.log.slice(-6).map(c=>[c.type,c.id,c.x,c.y,c.width,c.intent?.phase]))));
  assert.deepEqual([await placement(page,'earth'),await placement(page,'mars')],home,'growing the desktop puts the layout back');

  // narrow screens: the page does not scroll sideways, controls stay reachable, the desktop scrolls inside its own box
  await page.setViewportSize({width:390,height:844});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'no page overflow at 390px');
  assert.ok(await page.locator('.lab-controls button').evaluateAll(buttons=>buttons.every(button=>button.getBoundingClientRect().right<=innerWidth+1)));
  await page.locator('#desktop-width').fill('360');await page.waitForTimeout(120);await linked(page);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  const tiny=await placement(page,'mars');assert.ok(tiny.x+tiny.width<=360+1e-6);
  await page.locator('#desktop-width').fill('900');await page.waitForTimeout(120);
  assert.deepEqual(errors,[]);
  console.log(`${name}: linked drags, resizes, undo, bypass, simulation, limits, suspension, reflow and narrow screens`);
 }finally{await browser.close();}
}}finally{await server.close();}
