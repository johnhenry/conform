import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {createServer,preview} from 'vite';
import {chromium,firefox,webkit} from 'playwright';
const configFile=fileURLToPath(new URL('../tooling/site.config.mjs',import.meta.url));
const server=process.env.CONSTRAIN_TEST_PRODUCTION?await preview({configFile,preview:{port:0,strictPort:false}}):await createServer({configFile,server:{port:0,strictPort:false}});if(server.listen)await server.listen();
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
 const cropEvents=[];
 await page.exposeFunction('recordCrop',event=>cropEvents.push(event));
 await page.evaluate(()=>{
  for(const type of ['pointerdown','pointerup','pointercancel','lostpointercapture']){
   document.addEventListener(type,e=>window.recordCrop([type,e.target.dataset.corner||e.target.id,e.clientX,e.clientY]),true);
  }
 });
 const drag=async(selector,dx,dy)=>{
  const target=page.locator(selector);
  await target.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  await target.hover();
  const {x,y,width,height}=await target.boundingBox();
  assert.ok(await target.evaluate(el=>el.matches(':hover')),name+' missed '+selector);
  await page.mouse.down();
  await page.mouse.move(x+width/2+dx,y+height/2+dy,{steps:5});
  await page.mouse.up();
 };
 const crop=()=>page.locator('#crop-box').evaluate(el=>['left','top','width','height'].map(key=>parseFloat(el.style[key])));
 await drag('#crop-box',-120,-140);
 const moved=await crop();
 near(moved[0],0);near(moved[1],0);near(moved[2],80);
 await drag('[data-corner="se"]',-40,-15);
 const resized=await crop();
 assert.ok(resized[2]<80,JSON.stringify({name,moved,resized,cropEvents,errors}));near(resized[2]/resized[3],16/9);
 for(const ratio of ['4:3','1:1','free']){
  await page.selectOption('#crop-ratio',ratio);
  const box=await crop();
  if(ratio!=='free')near(box[2]/box[3],ratio==='4:3'?4/3:1);
 }
 await page.locator('#crop-box').press('Shift+ArrowRight');
 const free=await crop();
 assert.ok(free[2]>free[3]);
 await page.fill('#type-size','40');
 assert.equal(await page.inputValue('#type-width'),'960');
 await page.locator('#type-width').press('Home');
 assert.equal(await page.inputValue('#type-size'),'24');
 assert.equal(await page.locator('#type-page strong').evaluate(el=>getComputedStyle(el).fontSize),'24px');
 await page.fill('#cut-time','8');assert.match(await page.textContent('#cut-status'),/8.0 s .*4.0 s/);
 await page.click('#before-cut');
 const preview=page.locator('#frame-preview img:visible');
 assert.match(await preview.getAttribute('src'),/earthrise/i);
 assert.equal(await page.inputValue('#playhead'),'7.9');
 await page.click('#after-cut');
 assert.match(await preview.getAttribute('src'),/mars/i);
 assert.equal(await page.inputValue('#playhead'),'8');
 assert.ok(await preview.evaluate(img=>img.naturalWidth>0));
 await page.uncheck('#lock-length');
 await page.fill('#cut-time','6');
 assert.match(await page.textContent('#cut-status'),/6.0 s .*4.0 s = 10.0 s/);
 await page.fill('#playhead','7');
 assert.match(await page.textContent('#frame-preview span'),/B .*7.0/);
 await page.check('#lock-length');
 await drag('#cut-time',50,0);
 assert.ok(Number(await page.inputValue('#cut-time'))>6);
 assert.match(await page.textContent('#cut-status'),/= 12.0 s/);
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
 await page.setViewportSize({width:390,height:844});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert.deepEqual(errors,[]);console.log(`${name}: width/height distribution, atomic replacement, history, affine, cropping, inverse typography, timeline, reference and mobile passed`);
 }finally{await browser.close();}
}}finally{await server.close();}
