import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {createServer,preview} from 'vite';
import {chromium,firefox,webkit} from 'playwright';
const configFile=fileURLToPath(new URL('../tooling/site.config.mjs',import.meta.url));
const server=process.env.GSS_TEST_PRODUCTION?await preview({configFile,preview:{port:0,strictPort:false}}):await createServer({configFile,server:{port:0,strictPort:false}});if(server.listen)await server.listen();
const url=`http://127.0.0.1:${server.httpServer.address().port}/`;
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-5);
try{for(const [name,type]of Object.entries({chromium,firefox,webkit})){
 const browser=await type.launch();try{
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[],requests=[];page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>requests.push(r.url()));await page.goto(url);await page.waitForFunction(()=>globalThis.apiDemo);
 await page.setViewportSize({width:390,height:844});
 assert.ok(await page.locator('.panel-scroll').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
 await page.setViewportSize({width:1440,height:1000});
 assert.ok(await page.isDisabled('#color-undo'));
 assert.ok(await page.isDisabled('#panel-undo'));
 await page.fill('#total','1000001');
 assert.equal(await page.getAttribute('#panel-status','data-error'),'true');
 await page.fill('#total','600');
 for(const axis of ['width','height']){
  await page.selectOption('#axis',axis);const sizes=()=>page.evaluate(()=>Object.values(apiDemo.layout.values).map(n=>n[apiDemo.axis]));let v=await sizes();near(v[0],300);near(v[1],150);near(v[2],150);
  assert.ok(await page.locator('#panel-code .hljs-keyword').count());
  await page.locator('#requested-width').fill('400');v=await sizes();near(v[0],400);near(v.reduce((a,b)=>a+b),600);
  const accepted=await page.evaluate(()=>apiDemo.layout.snapshot);await page.click('#impossible');assert.equal(await page.locator('#panel-status').getAttribute('data-error'),'true');assert.deepEqual(await page.evaluate(()=>apiDemo.layout.snapshot),accepted);
  await page.click('#panel-undo');near((await sizes())[0],300);
  assert.ok(await page.isDisabled('#panel-undo'));
  assert.equal(await page.inputValue('#requested-width'),'300');
  await page.fill('#total','300');near((await sizes()).reduce((a,b)=>a+b),300);assert.equal(await page.locator('#requested-label').textContent(),'140px');
 }
 await page.fill('#scalar-right','350');assert.equal(await page.inputValue('#scalar-left'),'250');
 await page.fill('#scalar-left','400');assert.equal(await page.inputValue('#scalar-right'),'200');assert.equal(await page.evaluate(()=>apiDemo.scalar.values.right),200);assert.equal(requests.some(url=>url.includes('.wasm')),false);
 await page.fill('#cut-time','8');assert.match(await page.textContent('#cut-status'),/8.0 s .*4.0 s/);
 const beforePalette=await page.evaluate(()=>apiDemo.palette.values);await page.locator('#color-chroma').fill('0.06');await page.fill('#color-hue','70');const edited=await page.evaluate(()=>apiDemo.palette.values);near(edited.brand.hue,70);near(edited.accent.hue,250);near(edited.brand.chroma,.06);near(edited.accent.chroma,.06);
 await page.click('#color-invalid');assert.match(await page.locator('#color-status').textContent(),/domain:/);assert.deepEqual(await page.evaluate(()=>apiDemo.palette.values),edited);
 await page.click('#color-undo');await page.click('#color-undo');assert.deepEqual(await page.evaluate(()=>apiDemo.palette.values),beforePalette);assert.ok(await page.isDisabled('#color-undo'));
 await page.locator('#product-width').evaluate(input=>{
  for(const width of [16,18,20]){
   input.value=width;
   input.dispatchEvent(new Event('input'));
  }
  input.dispatchEvent(new Event('change'));
 });
 assert.match(await page.innerText('#product-result'),/20 × 10/);
 await page.click('#product-undo');
 assert.match(await page.innerText('#product-result'),/12 × 6/);
 assert.ok(await page.isDisabled('#product-undo'));
 await page.fill('#product-area','200');
 assert.match(await page.innerText('#product-result'),/20 × 10/);
 await page.click('#product-toggle');
 assert.equal(await page.getAttribute('#product-toggle','aria-pressed'),'false');
 await page.click('#product-undo');
 assert.equal(await page.getAttribute('#product-toggle','aria-pressed'),'true');
 await page.click('#product-redo');
 assert.equal(await page.getAttribute('#product-toggle','aria-pressed'),'false');
 await page.goto(url+'api.html');
 assert.ok(await page.locator('[data-api-method="share"]').count());assert.ok(await page.locator('[data-api-method="distribute"]').count());
 await page.setViewportSize({width:390,height:844});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert.deepEqual(errors,[]);console.log(`${name}: width/height distribution, atomic replacement, history, affine, reference and mobile passed`);
 }finally{await browser.close();}
}}finally{await server.close();}
