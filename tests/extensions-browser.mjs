import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {mkdir,writeFile} from 'node:fs/promises';
import {createServer,preview} from 'vite';
import {chromium,firefox,webkit} from 'playwright';
const configFile=fileURLToPath(new URL('../tooling/site.config.mjs',import.meta.url));
const server=process.env.CONSTRAIN_TEST_PRODUCTION?await preview({configFile,preview:{host:'127.0.0.1',port:0,strictPort:false}}):await createServer({configFile,server:{host:'127.0.0.1',port:0,strictPort:false}});if(server.listen)await server.listen();
const url=`http://127.0.0.1:${server.httpServer.address().port}/extensions.html`,timings={};
await mkdir(new URL('../test-results/',import.meta.url),{recursive:true});
try{for(const [name,type]of Object.entries({chromium,firefox,webkit})){
 const browser=await type.launch();try{
 const page=await browser.newPage({viewport:{width:1400,height:1000}}),errors=[],requests=[];page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>requests.push(r.url()));await page.goto(url);await page.waitForFunction(()=>globalThis.solverLabs);
 assert.equal(await page.locator('.solver-family[data-family]').count(),5);assert.equal(await page.locator('#family').count(),0);
 assert.equal(await page.evaluate(()=>{const ids=[...document.querySelectorAll('[id]')].map(e=>e.id);return new Set(ids).size===ids.length;}),true);
 for(const section of await page.locator('.solver-family[data-family]').all())assert.ok(await section.isVisible());
 assert.equal(requests.some(r=>/geometry.*wasm|diagram.worker|physics.worker|elk.bundled|rapier/.test(r)),false);
 const control=(family,id)=>page.locator(`#${family}-${id}`);
 const settled=family=>page.waitForFunction(f=>!['running',undefined].includes(document.querySelector(`#${f}-status`).dataset.status),family,{timeout:40000});
 timings[name]={};
 for(const [family,status]of Object.entries({packing:'feasible',diagram:'feasible',quadratic:'optimal',nonlinear:'feasible',physics:'simulated'})){
  const $=id=>control(family,id);await $('solver-source-details').evaluate(el=>el.open=true);await page.waitForFunction(f=>document.querySelector(`#${f}-solver-implementation`).textContent.includes('self.onmessage'),family);
  assert.ok(await $('solver-call').locator('.hljs-keyword').count());
  assert.ok(await $('solver-implementation').locator('.hljs-keyword').count());
  assert.match(await $('solver-call').textContent(),new RegExp(`#${family}-model`));assert.match(await $('solver-call').textContent(),/using runner/);assert.match(await $('solver-implementation').textContent(),new RegExp(family==='physics'?'world.step':family==='diagram'?'ELK':'solve_geometry'));
  await $('timeout').fill('30000');await $('solver-code-panel').evaluate(el=>el.open=true);await $('refresh-solver-code').click();await $('solver-code').fill((await $('solver-code').inputValue())+'\n// Authored in JavaScript');await $('run-code').click();await page.waitForFunction(f=>!document.querySelector(`#${f}-run-code`).disabled,family);await settled(family);
  if(family==='packing'){
   await $('live').uncheck();
   await $('timeout').fill('25000');
   assert.match(await $('solver-code').inputValue(),/Authored in JavaScript/);
   await $('solver-code').fill('while(true){}');await $('run-code').click();await $('refresh-solver-code').click();
   assert.match(await $('solver-code-status').innerText(),/matches/);
   await $('live').check();await $('run').click();await settled(family);
  }
  const result=await page.evaluate(f=>solverLabs[f].result,family);assert.equal(result.status,status,`${name}/${family}: ${JSON.stringify(result)}`);timings[name][family]=result.elapsedMs;
  const scene=await page.evaluate(f=>solverLabs[f].scene,family);assert.equal(scene.family,family);assert.equal(await $('view').locator('rect').count(),scene.nodes.length);
  for(let i=0;i<scene.nodes.length;i++)for(const key of ['x','y','width','height'])assert.ok(Math.abs(Number(await $('view').locator('rect').nth(i).getAttribute(key))-scene.nodes[i][key])<1e-6);
  if(family==='packing')for(const a of result.placements){assert.ok(a.x>=0&&a.y>=0&&a.x+a.width<=480&&a.y+a.height<=300);for(const b of result.placements)if(a.id!==b.id)assert.ok(a.x+a.width+8<=b.x||b.x+b.width+8<=a.x||a.y+a.height+8<=b.y||b.y+b.height+8<=a.y);}
  if(family==='diagram')assert.ok(result.graph.edges.every(e=>e.sections?.length));
  if(family==='quadratic')assert.ok(Math.abs(result.values.reduce((a,b)=>a+b)-360)<1e-5);
  if(family==='physics'){
   assert.equal(result.frames.length,181);assert.deepEqual(result.frames.at(-1).bodies,result.bodies);const final=await $('view').innerHTML();await $('physics-restart').click();assert.notEqual(await $('view').innerHTML(),final);
   await $('physics-play').click();await page.waitForFunction(()=>Number(document.querySelector('#physics-physics-time').value)>.15);await $('physics-play').click();const paused=await $('physics-time').inputValue();await page.waitForTimeout(120);assert.equal(await $('physics-time').inputValue(),paused);await $('physics-time').fill('3');assert.equal(await $('view').innerHTML(),final);
  }
  const accepted=await $('view').innerHTML();await $('failure').click();await $('run').click();await settled(family);assert.equal(await $('status').getAttribute('data-status'),{packing:'infeasible',diagram:'invalid-model',quadratic:'infeasible',nonlinear:'unknown',physics:'invalid-model'}[family]);assert.equal(await $('view').innerHTML(),accepted);
 }
 // Independent editors and results survive interaction in another section.
 const diagram=await control('diagram','view').innerHTML();await control('physics','reset').click();await control('physics','physics-play').click();await page.waitForFunction(()=>document.querySelector('#physics-physics-play').getAttribute('aria-pressed')==='true');await control('packing','reset').click();assert.equal(await control('physics','physics-play').getAttribute('aria-pressed'),'true');assert.equal(await control('diagram','view').innerHTML(),diagram);
 await control('physics','model').fill('{');assert.equal(await control('physics','physics-time').isDisabled(),true);
 const $=id=>control('packing',id);await $('run').click();await settled('packing');const before=await $('view').innerHTML(),json=await $('model').inputValue();
 for(const source of ['const model = ;','while(true){}','const model = {value:Infinity};']){await $('solver-code').fill(source);await $('run-code').click();await page.waitForFunction(()=>!document.querySelector('#packing-run-code').disabled);assert.equal(await $('model').inputValue(),json);assert.equal(await $('view').innerHTML(),before);}
 await $('model').fill('{');await $('run').click();assert.equal(await $('status').getAttribute('data-status'),'invalid-model');assert.equal(await $('view').innerHTML(),before);
 await control('quadratic','model').fill(JSON.stringify({kind:'quadratic',variables:1,targets:[{coefficients:[1],target:-30,weight:1}],constraints:[]}));await page.waitForFunction(()=>document.querySelector('#quadratic-status').dataset.status==='optimal');assert.equal(await control('quadratic','status').getAttribute('data-status'),'optimal');assert.equal(await control('quadratic','view').locator('rect').count(),1);
 await $('live').uncheck();await $('reset').click();await $('timeout').fill('1');await $('run').click();await settled('packing');assert.equal(await $('status').getAttribute('data-status'),'unknown');
 await $('timeout').fill('30000');await $('run').click();await $('cancel').click();await settled('packing');
 await page.setViewportSize({width:390,height:844});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert.deepEqual(errors,[]);await page.screenshot({path:`test-results/extensions-${name}.png`,fullPage:true});console.log(`${name}: five independent sections, solving, source, failures, playback, code, cancellation and mobile passed`);
 }finally{await browser.close();}
}}finally{await server.close();await writeFile(new URL('../test-results/extension-integration-timings.json',import.meta.url),JSON.stringify(timings,null,2));}
