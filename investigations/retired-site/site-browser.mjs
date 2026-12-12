import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createServer, preview } from 'vite';
import { chromium, firefox, webkit } from 'playwright';
const configFile=fileURLToPath(new URL('../tooling/site.config.mjs',import.meta.url));
const server=process.env.GSS_TEST_PRODUCTION?await preview({configFile,preview:{host:'127.0.0.1',port:0,strictPort:false}}):await createServer({configFile,server:{host:'127.0.0.1',port:0,strictPort:false}});
if(server.listen)await server.listen();
const url=`http://127.0.0.1:${server.httpServer.address().port}/studio.html`;
const settled=page=>page.waitForFunction(()=>globalThis.gssSite&&!gssSite.busy&&document.querySelector('#status').dataset.state==='active');
await mkdir(new URL('../test-results/',import.meta.url),{recursive:true});
try {
  for(const [name,type] of [['chromium',chromium],['firefox',firefox],['webkit',webkit]]) {
    const browser=await type.launch();
    try {
      const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
      page.on('pageerror',error=>errors.push(error.message));
      await page.goto(url);await settled(page);
      assert.equal(await page.locator('.object').count(),3);
      await page.evaluate(()=>{globalThis.originalStageController=gssSite.controller;});
      await page.locator('#inset').evaluate(el=>{el.value='28';el.dispatchEvent(new Event('change'));});
      await page.waitForFunction(()=>gssSite.controller.lastSolution?.boxes.safeArea.inline_start===28);
      assert.ok(await page.evaluate(()=>gssSite.controller===originalStageController));
      assert.equal(await page.locator('#stage').evaluate(el=>el.style.getPropertyValue('--safe-x')),'28px');
      await page.click('#reset');await settled(page);
      await page.locator('#offset').evaluate(el=>{el.value='-20';el.dispatchEvent(new Event('input'));});
      await page.locator('#intensity').evaluate(el=>{el.value='.8';el.dispatchEvent(new Event('input'));});
      await page.waitForFunction(()=>gssSite.signals.target.lastSolution?.values.glow.value===.8 && gssSite.signals.source.lastSolution?.values.displacement.value===-20);
      assert.equal(await page.locator('.signal-source').evaluate(el=>el.style.getPropertyValue('--intensity')),'0.8');
      await page.click('#connection-cycle');assert.match(await page.locator('#connection-status').textContent(),/CONNECTION_CYCLE/);
      await page.click('#connection-toggle');
      await page.locator('#intensity').evaluate(el=>{el.value='.4';el.dispatchEvent(new Event('input'));});
      await page.waitForFunction(()=>gssSite.signals.source.lastSolution?.values.intensity.value===.4);
      assert.equal(await page.evaluate(()=>gssSite.signals.target.inputs.incoming),.8);
      await page.click('#connection-toggle');await page.waitForFunction(()=>gssSite.signals.target.lastSolution?.values.glow.value===.4);

      // Relationship edits must track actual solver constraints, including lowered helpers.
      await page.selectOption('#from','a');await page.selectOption('#to','b');await page.selectOption('#kind','beside');
      await page.click('#save-rule');await settled(page);
      const ruleId=await page.evaluate(()=>gssSite.state.rules[0].id);
      const row=page.locator(`#rules [data-rule="${ruleId}"]`);
      assert.equal(await row.locator('.rule-feedback').textContent(),'Satisfied');
      assert.equal(await page.locator('#relationship-overlay path').count(),1);
      await row.locator('.rule-select').click();
      assert.equal(await page.locator('#save-rule').textContent(),'Save changes');
      assert.equal(await page.locator('.relationship-member').count(),2);
      await page.fill('#distance','42');await page.click('#save-rule');await settled(page);
      assert.equal(await page.evaluate(()=>gssSite.state.rules.length),1);
      assert.equal(await page.evaluate(()=>gssSite.state.rules[0].distance),42);
      assert.match(await row.textContent(),/gap: 42px/);
      await page.locator('.studio-grid').screenshot({path:fileURLToPath(new URL(`../test-results/${name}-relationships.png`,import.meta.url))});
      await row.getByRole('button',{name:`Disable relationship ${ruleId}`,exact:true}).focus();await page.keyboard.press('Enter');await settled(page);
      assert.equal(await row.locator('.rule-feedback').textContent(),'Disabled');
      assert.equal(await page.evaluate(()=>document.activeElement?.dataset.action),'toggle');
      assert.equal(await page.locator('#relationship-overlay path').count(),0);
      await page.click('#undo');await settled(page);
      assert.equal(await row.locator('.rule-feedback').textContent(),'Satisfied');
      await page.locator(`#relationship-overlay [data-rule="${ruleId}"] text`).click();
      assert.match(await page.locator('#editor-title').textContent(),/EDIT RELATIONSHIP/);
      await page.click('#cancel-edit');
      await page.evaluate(()=>{globalThis.relationshipLayoutCount=0;document.querySelector('#stage').addEventListener('gss:layout',()=>relationshipLayoutCount++);});
      await page.waitForTimeout(150);const layoutCount=await page.evaluate(()=>relationshipLayoutCount);
      await page.waitForTimeout(150);assert.equal(await page.evaluate(()=>relationshipLayoutCount),layoutCount,'Idle relationship rendering must not trigger repeated solves');
      await page.selectOption('#from','a');await page.selectOption('#to','a');await page.click('#save-rule');
      assert.match(await page.locator('#editor-error').textContent(),/different objects/);
      assert.equal(await page.locator('#status').getAttribute('data-state'),'active');
      await page.click('#conflict');await page.waitForFunction(()=>!gssSite.busy&&document.querySelector('#status').dataset.state==='held');
      assert.equal(await row.locator('.rule-feedback').textContent(),'Draft rejected · output held');
      const conflictId=await page.evaluate(()=>gssSite.state.rules.at(-1).id);
      await page.locator(`#rules [data-rule="${conflictId}"] .rule-select`).click();
      await page.selectOption('#strength','weak');await page.click('#save-rule');await settled(page);
      assert.match(await page.locator(`#rules [data-rule="${conflictId}"] .rule-feedback`).textContent(),/Compromised/);
      await page.click('#reset');await settled(page);

      assert.equal(await page.evaluate(()=>performance.getEntriesByType('resource').some(r=>r.name.includes('planner.worker'))),false);
      await page.screenshot({path:fileURLToPath(new URL(`../test-results/${name}-site.png`,import.meta.url)),fullPage:true});
      await page.locator('#planning').check();await settled(page);
      assert.match(await page.locator('#planner-status').textContent(),/feasible/);
      const separated=await page.locator('.object').evaluateAll(nodes=>{
        const boxes=nodes.map(n=>n.getBoundingClientRect());return boxes.every((a,i)=>boxes.every((b,j)=>i===j||a.right+15.8<=b.left||b.right+15.8<=a.left||a.bottom+15.8<=b.top||b.bottom+15.8<=a.top));
      });assert.ok(separated);
      await page.click('#conflict');await page.waitForFunction(()=>!gssSite.busy&&document.querySelector('#status').dataset.state==='held');
      assert.match(await page.locator('#diagnostic').textContent(),/unsatisfiable/);
      await page.selectOption('#recovery','css');await page.waitForFunction(()=>!gssSite.busy&&document.querySelector('#status').dataset.state==='css');
      assert.ok(await page.locator('.object').evaluateAll(nodes=>nodes.every(n=>!n.style.position&&!n.style.inlineSize)));
      await page.click('#relax');await settled(page);assert.match(await page.locator('#residuals').textContent(),/rule-/);
      await page.click('#reset');await settled(page);
      await page.selectOption('#recovery','hold');
      await page.evaluate(()=>{document.querySelector('#stage').addEventListener('gss:layout',()=>document.querySelector('#conflict').click(),{once:true});document.querySelector('#solve').click();});
      await page.waitForFunction(()=>!gssSite.busy&&document.querySelector('#diagnostic').textContent.includes('unsatisfiable'));
      assert.equal(await page.evaluate(()=>gssSite.controller??null),null);
      assert.equal(await page.locator('#status').getAttribute('data-state'),'css');
      await page.click('#reset');await settled(page);
      for(const kind of ['beside','below','above','center-inline','center-block','match-inline-size','match-block-size','contain','ratio']){
        await page.selectOption('#from','b');await page.selectOption('#to','a');await page.selectOption('#kind',kind);await page.click('#relationship button');await settled(page);
        assert.equal(await page.evaluate(()=>gssSite.state.rules.at(-1).kind),kind);
        await page.click('#reset');await settled(page);
      }
      await page.locator('[data-id=a]').focus();await page.keyboard.press('Shift+ArrowRight');await settled(page);
      assert.ok(await page.locator('[data-id=a]').evaluate(el=>document.activeElement===el));
      const box=await page.locator('[data-id=a]').boundingBox(),oldX=await page.evaluate(()=>gssSite.state.nodes[0].x);
      await page.mouse.move(box.x+20,box.y+20);await page.mouse.down();await page.mouse.move(box.x+55,box.y+40);await page.mouse.up();await settled(page);
      assert.equal(await page.evaluate(()=>gssSite.state.nodes[0].x),oldX+35);
      await page.click('#add');await settled(page);assert.equal(await page.locator('.object').count(),4);
      await page.locator('[data-id=d]').click();await page.click('#remove');await settled(page);assert.equal(await page.locator('.object').count(),3);
      await page.click('#undo');await settled(page);assert.equal(await page.locator('.object').count(),4);
      await page.evaluate(()=>{const p=document.querySelector('#planning');p.checked=true;p.dispatchEvent(new Event('change'));const w=document.querySelector('#width');w.value='420';w.dispatchEvent(new Event('change'));w.value='760';w.dispatchEvent(new Event('change'));});await settled(page);
      assert.equal(await page.evaluate(()=>gssSite.state.width),760);assert.equal(await page.locator('#stage').evaluate(el=>el.getBoundingClientRect().width),760);
      await page.click('#collection-batch');await page.waitForFunction(()=>document.querySelector('#collection-status').textContent.startsWith('4 members'));
      await page.locator('#group').uncheck();
      await page.click('#zip');await page.waitForFunction(()=>document.querySelector('#zip-status').textContent.includes('zip_cardinality'));
      await page.click('#zip');await page.waitForFunction(()=>document.querySelector('#zip-status').textContent.startsWith('Two pairs'));
      await page.click('#optional');assert.equal(await page.locator('.badge').count(),0);await page.click('#optional');
      await page.click('#activation');await page.waitForFunction(()=>document.querySelector('#activation-status').textContent.startsWith('Inactive'));
      await page.click('#activation');await page.waitForFunction(()=>document.querySelector('#activation-status').textContent.startsWith('Active'));
      await page.setViewportSize({width:390,height:844});await page.waitForFunction(()=>document.documentElement.scrollWidth<=innerWidth);
      await page.screenshot({path:fileURLToPath(new URL(`../test-results/${name}-site-mobile.png`,import.meta.url)),fullPage:true});
      const native=await browser.newPage({javaScriptEnabled:false});await native.goto(url);
      const widths=await native.locator('.native-nav button').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().width));assert.ok(widths.every(w=>Math.abs(w-widths[0])<.1));await native.close();
      assert.deepEqual(errors,[]);console.log(`${name}: optional worker, nonoverlap validation, recovery, all helpers, pointer/keyboard, membership, revisions, instruments, mobile, no-JS CSS passed`);
    }finally{await browser.close();}
  }
}finally{if(server.close)await server.close();else await new Promise(resolve=>server.httpServer.close(resolve));}
