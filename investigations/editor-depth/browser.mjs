import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {preview} from 'vite';
import {chromium} from 'playwright';
const server=await preview({configFile:fileURLToPath(new URL('../../tooling/site.config.mjs',import.meta.url)),preview:{host:'127.0.0.1',port:0,strictPort:false}});
const url=`http://127.0.0.1:${server.httpServer.address().port}/editor.html`;
const report={runs:[],limits:['Local headless Chromium, fresh browser process per run; localhost, no network throttling.','4x CDP page CPU throttling is a sensitivity probe, not a phone simulation; worker CPU coverage is not established.','Pointerdown/up use browser input; 120 pointermoves are dispatched by the page at animation frames, not physical hardware input.','Long animation-frame intervals are not measured presentation or confirmed dropped frames.','Engine activation starts after the shared default-JavaScript page is ready; JavaScript stays on its default engine.']};
try{for(const rate of [1,4])for(let trial=0;trial<3;trial++)for(const engine of (trial%2?['gss','javascript']:['javascript','gss'])){
 const browser=await chromium.launch();
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1100}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  const cdp=await page.context().newCDPSession(page);await cdp.send('Emulation.setCPUThrottlingRate',{rate});
  const start=performance.now();await page.goto(url);await page.waitForFunction(()=>globalThis.workflow&&!workflow.pending);const pageReadyMs=performance.now()-start;
  let engineActivationMs=0;if(engine==='gss'){const t=performance.now();await page.selectOption('#engine','gss');await page.waitForFunction(()=>workflow.kind==='gss'&&!workflow.pending);engineActivationMs=performance.now()-t;}
  await page.locator('.card[data-id="a"]').scrollIntoViewIfNeeded();
  await page.evaluate(()=>{globalThis.depthPointer=undefined;document.querySelector('#canvas').addEventListener('pointerdown',e=>{globalThis.depthPointer=e.pointerId;},{once:true});});
  const box=await page.locator('.card[data-id="a"]').boundingBox(),x=box.x+20,y=box.y+20;
  await page.mouse.move(x,y);await page.mouse.down();
  const drag=await page.evaluate(async({x,y,engine})=>{
   const canvas=document.querySelector('#canvas'),metricsStart=workflow.metrics[engine].length;
   const frames=[],lags=[];let last=performance.now();const initial=workflow.model.nodes[0].x;
   for(let i=1;i<=120;i++){
    await new Promise(resolve=>requestAnimationFrame(resolve));const now=performance.now();frames.push(now-last);last=now;
    lags.push(initial+i-workflow.model.nodes[0].x);
    canvas.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,pointerId:globalThis.depthPointer,clientX:x+i,clientY:y,buttons:1}));
   }
   return {frames,lags,metricsStart};
  },{x,y,engine});
  await page.mouse.move(x+120,y);await page.mouse.up();await page.waitForFunction(()=>!workflow.pending);
  const final=await page.evaluate(({engine,start})=>({model:workflow.model,samples:workflow.metrics[engine].slice(start)}),{engine,start:drag.metricsStart});
  assert.ok(Math.abs(final.model.nodes[0].x-152)<.01);assert.deepEqual(errors,[]);
  report.runs.push({rate,trial,engine,version:browser.version(),pageReadyMs,engineActivationMs,frames:drag.frames,visualLagPixels:drag.lags,acceptedUpdates:final.samples.length,samples:final.samples});
  console.log(`${engine} ${rate}x trial ${trial}: ready ${pageReadyMs.toFixed(0)}ms, activation ${engineActivationMs.toFixed(0)}ms, accepted ${final.samples.length}`);
 }finally{await browser.close();}
}}finally{await server.close();}
await mkdir(new URL('../../test-results/',import.meta.url),{recursive:true});await writeFile(new URL('../../test-results/editor-depth-browser.json',import.meta.url),JSON.stringify(report,null,2));
