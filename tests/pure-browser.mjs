import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createServer, preview } from 'vite';
import { chromium, firefox, webkit } from 'playwright';
const configFile = fileURLToPath(new URL('./fixtures/composition/vite.config.mjs', import.meta.url));
const results = fileURLToPath(new URL('../test-results/', import.meta.url));
await mkdir(results, { recursive: true });
const server = process.env.GSS_TEST_PRODUCTION
  ? await preview({ configFile, preview: { host: '127.0.0.1', port: 0, strictPort: false } })
  : await createServer({ configFile, server: { host: '127.0.0.1', port: 0, strictPort: false } });
if (server.listen) await server.listen();
const url = `http://127.0.0.1:${server.httpServer.address().port}/pure.html`;
const match = async (page, name) => {
  await page.waitForFunction(name => {
    const section = document.querySelector(`[data-example="${name}"]`);
    const root = section.querySelector('.gss');
    const controller = globalThis.gssPure?.registration.controllers.find(c => c.root === root);
    if (!controller?.lastSolution || controller.lastDiagnostic) return false;
    const a = gssPure.geometry(section.querySelector('.css')), b = gssPure.geometry(root);
    return a.length === b.length && a.every((rect,i) => rect.every((value,j) => Math.abs(value-b[i][j])<.1));
  },name);
};
const setWidth = async (page, name, width) => {
  await page.locator(`[data-example="${name}"] input[type=range]`).evaluate((input,value)=>{input.value=String(value);input.dispatchEvent(new Event('input'));},width);
  await match(page,name);
};
let cases = 0;
try {
  for (const [name,type] of [['chromium',chromium],['firefox',firefox],['webkit',webkit]]) {
    const browser = await type.launch();
    try {
      const page = await browser.newPage({viewport:{width:1440,height:1000}});
      const errors=[];page.on('pageerror',error=>errors.push(error.message));
      await page.goto(url);
      for(const example of ['image','navigation','panels']) {await match(page,example);cases++;}
      await page.screenshot({path:`${results}${name}-pure.png`,fullPage:true});
      for(const width of [240,360,600]) {
        await setWidth(page,'image',width);cases++;
        await page.click('.copy-toggle');await match(page,'image');cases++;
      }
      for(const count of [1,3,6]) {
        while(await page.locator('.css.navigation > button').count()<count) await page.click('#add-item');
        while(await page.locator('.css.navigation > button').count()>count) await page.click('#remove-item');
        for(const width of [240,360,600]) {await setWidth(page,'navigation',width);cases++;}
      }
      for(const priority of ['nav','inspector']) for(const equal of [true,false]) {
        await page.selectOption('#priority',priority);
        await page.waitForFunction(()=>!document.querySelector('#priority').disabled);
        await page.locator('#equal').setChecked(equal);
        await page.waitForFunction(()=>!document.querySelector('#equal').disabled);
        for(const width of [444,480,560,760]) {await setWidth(page,'panels',width);cases++;}
      }
      assert.ok(await page.locator('.css > *').evaluateAll(elements=>elements.every(el=>!el.getAttribute('style'))));
      const sources = await page.locator('.css-source').allTextContents();
      assert.ok(sources[2].includes('clamp(120px'));
      const glue = await page.locator('#policy-glue').textContent();
      assert.ok(glue.startsWith('const updatePolicy = async'));
      assert.ok(glue.includes('await compile(source)'));
      await page.locator('.gss.navigation button').first().focus();
      await page.evaluate(()=>{const input=document.querySelector('[data-example="navigation"] input[type=range]');input.value='400';input.dispatchEvent(new Event('input'));});
      await match(page,'navigation');
      assert.ok(await page.evaluate(()=>document.querySelector('.gss.navigation').contains(document.activeElement)));
      await page.setViewportSize({width:390,height:844});
      await page.waitForFunction(()=>document.documentElement.scrollWidth<=innerWidth);
      for(const example of ['image','navigation','panels']) await match(page,example);
      assert.deepEqual(errors,[]);
      const withoutJS=await browser.newPage({javaScriptEnabled:false,viewport:{width:1440,height:1000}});
      await withoutJS.goto(url);
      assert.equal(await withoutJS.locator('.css.image > .photo').evaluate(el=>el.getBoundingClientRect().width),240);
      const widths=await withoutJS.locator('.css.navigation > button').evaluateAll(elements=>elements.map(el=>el.getBoundingClientRect().width));
      assert.ok(widths.every(width=>Math.abs(width-119)<.1));
      const panels=await withoutJS.locator('.css.panels').evaluate(el=>[el.querySelector('nav').getBoundingClientRect().width,el.querySelector('aside').getBoundingClientRect().width]);
      assert.ok(Math.abs(panels[0]-116)<.1 && Math.abs(panels[1]-180)<.1);
      await withoutJS.close();
      console.log(`${name}: three layouts, width/content/count changes, all panel policies, focus preservation, mobile overflow, and CSS with JavaScript disabled passed`);
    } finally {await browser.close();}
  }
  console.log(JSON.stringify({geometryCases:cases,status:'passed'}));
} finally {
  if(server.close) await server.close();
  else await new Promise(resolve=>server.httpServer.close(resolve));
}
