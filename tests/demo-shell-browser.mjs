import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createServer,preview} from 'vite';
import {chromium,firefox,webkit} from 'playwright';
const configFile=fileURLToPath(new URL('../tooling/site.config.mjs',import.meta.url));
const server=process.env.CONSTRAIN_TEST_PRODUCTION?await preview({configFile,preview:{host:'127.0.0.1',port:0,strictPort:false}}):await createServer({configFile,server:{host:'127.0.0.1',port:0,strictPort:false}});if(server.listen)await server.listen();
const base=`http://127.0.0.1:${server.httpServer.address().port}`;
const pages=[['/','Start'],['/workspace.html','Workspace'],['/extensions.html','Solver lab'],['/windows.html','Windows'],['/compare.html','Compare'],['/api.html','API']];
await mkdir(new URL('../test-results/',import.meta.url),{recursive:true});
// A page is ready when its whole module graph has run, not when the first element appears.
// The Workspace entry module renders its cards and then awaits a worker round trip (top-level await) before it assigns
// globalThis.workflow; Start and Solver lab assign apiDemo and solverLabs the same way. The element appears first, so a test
// that navigated away on the element left a module worker and module script mid-load, which WebKit reports as the page error
// "Importing a module script failed". Wait for the page's own final signal, then for the network to go quiet.
const signals={Start:()=>Boolean(globalThis.apiDemo),'Solver lab':()=>Boolean(globalThis.solverLabs),Workspace:()=>Boolean(globalThis.workflow),Windows:()=>Boolean(globalThis.windowDemo),Compare:()=>Boolean(globalThis.compareDemo)};
const ready=async(page,label)=>{
 await page.waitForLoadState('load');
 if(signals[label])await page.waitForFunction(signals[label]);
 await page.waitForLoadState('networkidle');
};
try{for(const [name,type]of Object.entries({chromium,firefox,webkit})){
 const browser=await type.launch();try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];page.on('pageerror',error=>errors.push(page.url()+' '+error.message));let baseline;
  for(const [route,label]of pages){
   await page.goto(base+route);await ready(page,label);assert.equal(await page.locator('.demo-header').count(),1);assert.match(await page.title(),/Constrain/);assert.equal(await page.locator('.demo-brand').textContent(),'constrain');assert.equal(await page.locator('.demo-footer-shell').count(),1);
   assert.doesNotMatch(await page.locator('body').innerText(),/\b(?:Rust|Wasm)\b|two implementations|switch engines/i);
   assert.equal(await page.locator('.demo-header [aria-current="page"]').textContent(),label);
   assert.deepEqual(await page.locator('.demo-header nav a').allTextContents(),pages.map(p=>p[1]));
   assert.ok(await page.locator('.demo-context nav a').evaluateAll(links=>links.every(link=>document.querySelector(link.hash))));
   if(label==='API'){
    assert.equal(await page.locator('main pre, main input, main select').count(),0);
    assert.ok(await page.locator('[data-api-method]').count()>=100);
    assert.equal(await page.locator('[data-api-method]:not(:has(.typed-signature))').count(),0);
    assert.ok(await page.locator('a[href^="#type-"]').evaluateAll(links=>
     links.length>0&&links.every(link=>document.getElementById(link.hash.slice(1)))
    ));
   }else if(label==='Start'){
    await page.waitForSelector('#allocation-code .hljs-keyword',{state:'attached'});
    assert.ok(await page.locator('pre .hljs-string').count());
   }else{
    const editors=page.locator('.js-editor textarea');
    assert.equal(await editors.count(),label==='Workspace'?1:label==='Windows'||label==='Compare'?0:5);
    for(const editor of await editors.all()){
     const layer=editor.locator('..').locator('pre');
     assert.equal(await layer.textContent(),await editor.inputValue());
     assert.ok(await layer.locator('.hljs-keyword').count());
    }
   }
   for(const select of await page.locator('select').all()){
    const style=await select.evaluate(el=>{
     const css=getComputedStyle(el);
     return [css.paddingRight,css.backgroundPositionX,css.appearance];
    });
    assert.equal(style[0],'36px');
    assert.match(style[1],/12px/);
    assert.equal(style[2],'none');
   }
   const theme=await page.evaluate(()=>({background:getComputedStyle(document.documentElement).backgroundColor,font:getComputedStyle(document.documentElement).fontFamily,header:getComputedStyle(document.querySelector('.demo-header')).backgroundColor}));
   if(baseline)assert.deepEqual(theme,baseline);else baseline=theme;
   if(name==='webkit')await page.locator('.demo-skip').focus();else await page.keyboard.press('Tab');assert.equal(await page.evaluate(()=>document.activeElement.className),'demo-skip');await page.keyboard.press('Enter');assert.equal(await page.evaluate(()=>document.activeElement.id),'demo-main');
   await page.evaluate(()=>{document.activeElement.blur();scrollTo(0,0);});await page.screenshot({path:`test-results/unified-${name}-${label.replaceAll(' ','-')}.png`});
   await page.setViewportSize({width:390,height:844});await page.waitForFunction(()=>document.documentElement.scrollWidth<=innerWidth);assert.ok(await page.locator('.demo-header nav').isVisible());
   if(label==='API'){
    await page.setViewportSize({width:360,height:800});
    const overflow=await page.evaluate(()=>{
     const entries=document.querySelectorAll('#reference details');
     for(const entry of entries)entry.open=true;
     const extra=document.documentElement.scrollWidth-innerWidth;
     for(const entry of entries)entry.open=false;
     return extra;
    });
    assert.ok(overflow<=0,'Expanded API overflows the viewport by '+overflow+'px');
   }
   if(label==='Start'){
    const order=await page.locator('main .split').evaluateAll(rows=>rows.map(row=>{
     const panel=row.firstElementChild,code=row.lastElementChild;
     return panel.querySelector('input')!==null&&code.matches('pre')&&panel.getBoundingClientRect().bottom<=code.getBoundingClientRect().top;
    }));
    assert.equal(order.length,7);
    assert.ok(order.every(Boolean));
   }
   await page.screenshot({path:`test-results/unified-${name}-${label.replaceAll(' ','-')}-mobile.png`});await page.setViewportSize({width:1440,height:1000});
  }
  for(const [route,label]of pages){await page.locator('.demo-header nav a').filter({hasText:label}).click();await page.waitForURL(base+route);await ready(page,label);
   assert.equal(await page.locator('.demo-header [aria-current="page"]').textContent(),label);}
  await page.goto(base+'/');await ready(page,'Start');
  await page.locator('#fahrenheit').fill('212');
  await page.locator('#fahrenheit').press('Tab');
  assert.equal(await page.locator('#celsius').inputValue(),'100');
  await page.locator('#celsius').fill('0');
  assert.equal(await page.locator('#fahrenheit').inputValue(),'32');
  assert.ok(await page.isDisabled('#undo'));
  await page.locator('#funds input').first().press('End');
  assert.match(await page.innerText('#funds'),/90%/);
  await page.click('#undo');
  assert.ok(await page.isDisabled('#undo'));
  assert.match(await page.innerText('#funds'),/50%/);
  await page.locator('#contradiction').click();
  assert.match(await page.locator('#decision').innerText(),/retained/);
  assert.equal(await page.locator('#examples article').count(),4);
  const stages=page.locator('#envelope input');
  await stages.first().fill('400');
  const durations=await stages.evaluateAll(inputs=>inputs.map(input=>input.valueAsNumber));
  assert.equal(durations.reduce((a,b)=>a+b),1000);
  assert.equal(await page.locator('#envelope circle').first().getAttribute('cx'),'160');
  await stages.last().press('End');
  assert.equal(await page.locator('#envelope circle').last().getAttribute('cx'),'0');
  await page.locator('#tokens input').last().fill('72');
  assert.deepEqual(await page.locator('#tokens input').evaluateAll(inputs=>inputs.map(input=>input.valueAsNumber)),[12,36,72]);
  assert.deepEqual(await page.locator('.spacing-sample').evaluate(el=>{
   const css=getComputedStyle(el);
   return [css.padding,css.gap,getComputedStyle(el.firstElementChild,'::after').width];
  }),['72px','36px','12px']);
  for(const id of ['tokens','envelope']){
   await page.locator('#'+id+' summary').click();
   assert.ok(await page.locator('#'+id+' pre .hljs-keyword').count());
  }
  await page.goto(base+'/api.html#type-Rule');
  const rule=page.locator('#type-Rule[open]');
  assert.match(await rule.innerText(),/Opaque constraint descriptor/);
  assert.equal(await rule.locator('.type-definition').count(),0);
  await rule.locator('a[href="#method-equal"]').click();
  await page.locator('#method-equal[open] .typed-signature').waitFor();
  await page.goto(base+'/api.html#method-expression-times');
  await page.locator('#method-expression-times .typed-signature a[href="#type-NonlinearExpression"]').first().click();
  await page.locator('#type-NonlinearExpression .type-definition').waitFor({state:'visible'});
  await page.goBack();
  await page.locator('#method-expression-times a[href^="./#example-"]').click();
  await page.locator('#example-expression-times pre').waitFor({state:'visible'});
  await page.goto(base+'/api.html#colors');
  await page.waitForURL(base+'/#colors');await ready(page,'Start');
  assert.ok(await page.locator('#color-hue').isVisible());
  for(const legacy of ['/editor.html','/studio.html']){await page.goto(base+legacy);await page.waitForURL(base+'/workspace.html');await ready(page,'Workspace');await page.waitForSelector('#canvas [data-id]');assert.equal(await page.locator('#canvas').count(),1);}
  assert.deepEqual(errors,[]);
  const native=await browser.newPage({javaScriptEnabled:false});await native.goto(base+'/api.html');assert.ok(await native.locator('[data-api-method]').count()>=40);assert.equal(await native.locator('.demo-header nav a').count(),pages.length);await native.locator('.demo-header a[href="./"]').first().click();await native.waitForURL(base+'/');assert.equal(await native.locator('.demo-header [aria-current="page"]').textContent(),'Start');await native.close();
  console.log(`${name}: shared theme, navigation, anchors, keyboard skip, mobile and no-JS shell passed`);
 }finally{await browser.close();}
}}finally{await server.close();}
