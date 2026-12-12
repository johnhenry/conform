import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createServer, preview } from 'vite';
import { chromium, firefox, webkit } from 'playwright';
const configFile=fileURLToPath(new URL('./fixtures/composition/vite.config.mjs',import.meta.url));
const server=process.env.GSS_TEST_PRODUCTION?await preview({configFile,preview:{host:'127.0.0.1',port:0,strictPort:false}}):await createServer({configFile,server:{host:'127.0.0.1',port:0,strictPort:false}});
if(server.listen)await server.listen();
const url=`http://127.0.0.1:${server.httpServer.address().port}/workbench.html`;
await mkdir(new URL('../test-results/',import.meta.url),{recursive:true});
const settled=page=>page.waitForFunction(()=>globalThis.gssObservatory&&!gssObservatory.busy&&document.querySelector('#status').dataset.state==='active');
try{
  for(const [name,type] of [['chromium',chromium],['firefox',firefox],['webkit',webkit]]){
    const browser=await type.launch();
    try{
      const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
      await page.goto(url);await settled(page);
      assert.equal(await page.locator('.node').count(),4);
      const initial=await page.evaluate(()=>gssObservatory.controller.lastSolution.boxes);
      assert.ok(Math.abs(initial.b.inline_start-initial.a.inline_start-initial.a.inline_size-24)<.1);
      await page.screenshot({path:fileURLToPath(new URL(`../test-results/${name}-observatory.png`,import.meta.url)),fullPage:true});
      const committed=await page.evaluate(()=>gssObservatory.committedSource);
      await page.click('#conflict');await page.waitForFunction(()=>!gssObservatory.busy&&document.querySelector('#status').dataset.state==='error');
      assert.equal(await page.evaluate(()=>gssObservatory.committedSource),committed);
      assert.match(await page.locator('#diagnostic').textContent(),/unsatisfiable/);
      await page.click('#relax');await settled(page);assert.match(await page.locator('#violations').textContent(),/rule-/);
      await page.click('#undo');await page.waitForFunction(()=>!gssObservatory.busy&&document.querySelector('#status').dataset.state==='error');
      await page.click('#redo');await settled(page);
      await page.selectOption('#scenario','free');await page.click('#reset');await settled(page);
      await page.locator('[data-node=a]').focus();await page.keyboard.press('Shift+ArrowRight');await settled(page);
      assert.ok(await page.locator('[data-node=a]').evaluate(el=>document.activeElement===el));
      await page.selectOption('#from','b');await page.selectOption('#to','a');await page.selectOption('#relation','match-inline-size');await page.click('#rule-form button');await settled(page);
      for(const kind of ['beside','below','above','center-inline','center-block','match-inline-size','match-block-size','contain','ratio']) {
        await page.click('#reset');await settled(page);
        await page.selectOption('#from','b');await page.selectOption('#to','a');await page.selectOption('#relation',kind);await page.click('#rule-form button');await settled(page);
        assert.equal(await page.evaluate(()=>gssObservatory.state.rules[0].kind),kind);
      }
      await page.click('#reset');await settled(page);
      const nodeBox=await page.locator('[data-node=a]').boundingBox();
      const oldX=await page.evaluate(()=>gssObservatory.state.nodes[0].x);
      await page.mouse.move(nodeBox.x+30,nodeBox.y+30);await page.mouse.down();await page.mouse.move(nodeBox.x+70,nodeBox.y+50);await page.mouse.up();await settled(page);
      assert.equal(await page.evaluate(()=>gssObservatory.state.nodes[0].x),oldX+40);
      await page.click('#add-node');await settled(page);assert.equal(await page.locator('.node').count(),5);
      await page.click('[data-node=e]');await page.click('#remove-node');await settled(page);assert.equal(await page.locator('.node').count(),4);
      await page.click('#dispose');assert.equal(await page.locator('#status').getAttribute('data-state'),'css');
      assert.ok(await page.locator('.node').evaluateAll(nodes=>nodes.every(n=>!n.style.position&&!n.style.width)));
      await page.click('#resume');await settled(page);
      await page.locator('.editor summary').click();await page.locator('#source').fill('invalid GSS @layout');await page.click('#apply-source');await page.waitForFunction(()=>!gssObservatory.busy&&document.querySelector('#status').dataset.state==='error');
      await page.click('#reset');await settled(page);
      await page.click('#fleet-batch');await page.waitForFunction(()=>document.querySelector('.fleet').children.length===4&&document.querySelector('#fleet-status').textContent.includes('4 members'));
      await page.locator('#generous').uncheck();
      await page.click('#zip-toggle');await page.waitForFunction(()=>document.querySelector('#zip-status').textContent.includes('zip_cardinality'));
      await page.click('#zip-toggle');await page.waitForFunction(()=>document.querySelector('#zip-status').textContent.includes('Two pairs'));
      await page.click('#badge-toggle');assert.equal(await page.locator('.badge').count(),0);await page.click('#badge-toggle');assert.equal(await page.locator('.badge').count(),1);
      await page.click('#activation-toggle');await page.waitForFunction(()=>document.querySelector('#activation-status').textContent.startsWith('Inactive'));
      await page.click('#activation-toggle');await page.waitForFunction(()=>document.querySelector('#activation-status').textContent.startsWith('Active'));
      await page.setViewportSize({width:390,height:844});await page.waitForFunction(()=>document.documentElement.scrollWidth<=innerWidth);
      assert.deepEqual(errors,[]);console.log(`${name}: graph editing, rejected draft, relaxation, undo/redo, keyboard, membership, lifecycle, compiler failure, collections, zip, optional, activation, and mobile overflow passed`);
    }catch(error){console.error(name,error);throw error;}finally{await browser.close();}
  }
}finally{if(server.close)await server.close();else await new Promise(resolve=>server.httpServer.close(resolve));}
