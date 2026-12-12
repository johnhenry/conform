import { mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createServer, preview } from 'vite';
import { chromium, firefox, webkit } from 'playwright';

const results = fileURLToPath(new URL('../test-results/', import.meta.url));
await mkdir(results, { recursive: true });
const configFile = fileURLToPath(new URL('./fixtures/composition/vite.config.mjs', import.meta.url));
const server = process.env.GSS_TEST_PRODUCTION
  ? await preview({ configFile, preview: { host: '127.0.0.1', port: 0, strictPort: false } })
  : await createServer({ configFile, server: { host: '127.0.0.1', port: 0, strictPort: false } });
if (server.listen) await server.listen();
const width = async (page, value) => page.locator('#width').evaluate((input, value) => {
  input.value = String(value); input.dispatchEvent(new Event('input'));
}, value);
const panels = async page => page.evaluate(() => {
  const root = document.querySelector('.workspace');
  const sidebar = root.querySelector('.sidebar');
  const inspector = root.querySelector('.properties');
  return {
    sidebar: sidebar.getBoundingClientRect().width,
    inspector: inspector.getBoundingClientRect().width,
    rootStyle: root.style.cssText,
    childStyles: [sidebar.style.cssText, inspector.style.cssText],
    positions: [getComputedStyle(sidebar).position, getComputedStyle(inspector).position],
    columns: getComputedStyle(root).gridTemplateColumns,
  };
});
const waitWidths = async (page, sidebar, inspector) => page.waitForFunction(([a, b]) => {
  const root = document.querySelector('.workspace');
  const solution = globalThis.gssWorkspace.registration.controllers.find(c => c.root === root)?.lastSolution;
  return solution && Math.abs(solution.boxes.sidebar.inline_size - a) < .1 && Math.abs(solution.boxes.inspector.inline_size - b) < .1 && !root.dataset.gssError && Math.abs(root.querySelector('.sidebar').getBoundingClientRect().width - a) < .1
    && Math.abs(root.querySelector('.properties').getBoundingClientRect().width - b) < .1;
}, [sidebar, inspector]);
try {
  for (const [name, type] of [['chromium', chromium], ['firefox', firefox], ['webkit', webkit]]) {
    const browser = await type.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1440, height: 1080 } });
      const errors = []; page.on('pageerror', error => errors.push(error.message));
      await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/workspace.html`);
      await page.locator('.workspace[data-gss-ready]').waitFor();
      await waitWidths(page, 240, 280);
      assert.equal(await page.evaluate(() => gssWorkspace.program.version), 2);
      const initial = await panels(page);
      assert.deepEqual(initial.childStyles, ['', '']);
      assert.deepEqual(initial.positions, ['static', 'static']);
      assert.match(initial.rootStyle, /--sidebar-width/);
      await page.screenshot({ path: `${results}${name}-workspace.png`, fullPage: true });
      await width(page, 760); await waitWidths(page, 168, 280);
      assert.match(await page.locator('#violations').textContent(), /prefer-sidebar.*72px/);
      await page.selectOption('#priority', 'sidebar'); await waitWidths(page, 240, 208);
      assert.match(await page.locator('#violations').textContent(), /prefer-inspector.*72px/);

      await width(page, 600); await page.locator('.workspace[data-gss-active="false"]').waitFor();
      const inactive = await panels(page);
      assert.equal(inactive.rootStyle, '');
      assert.equal(inactive.columns.split(' ').length, 1);
      assert.equal(await page.evaluate(() => gssWorkspace.registration.controllers.find(c => c.root.matches('.workspace')).lastSolution), null);
      // Missing bindings do not matter while inactive; reactivation resolves them again.
      await page.locator('.sidebar').evaluate(el => el.classList.remove('sidebar'));
      assert.equal(await page.locator('.workspace').getAttribute('data-gss-error'), null);
      await width(page, 760); await page.locator('.workspace[data-gss-error="BINDING_CARDINALITY"]').waitFor();
      await page.locator('.workspace > nav').evaluate(el => el.classList.add('sidebar'));
      await waitWidths(page, 240, 208);

      await page.locator('.measurement[data-gss-ready]').waitFor();
      const before = await page.locator('.measured-label').evaluate(el => el.getBoundingClientRect().width);
      await page.click('#change-label');
      await page.waitForFunction(previous => {
        const label = document.querySelector('.measured-label');
        const button = document.querySelector('.measured-button');
        return Math.abs(label.getBoundingClientRect().width - previous) > .1
          && Math.abs(button.getBoundingClientRect().width - label.getBoundingClientRect().width - 32) < .1;
      }, before);
      assert.equal(await page.locator('.measured-label').getAttribute('style'), null);
      // CSS variables must actually produce the declared geometry.
      await page.locator('.workspace').evaluate(el => el.style.setProperty('grid-template-columns', '100px minmax(0,1fr) 100px'));
      await page.locator('.workspace[data-gss-error="GEOMETRY_OVERRIDE"]').waitFor();
      await page.locator('.workspace').evaluate(el => el.style.removeProperty('grid-template-columns'));
      await waitWidths(page, 240, 208);
      await page.click('#toggle');
      assert.equal((await panels(page)).rootStyle, '');
      assert.equal(await page.locator('.measured-button').evaluate(el => el.style.cssText), '');
      await page.locator('.workspace').evaluate(el => el.style.setProperty('--sidebar-width', '222px', 'important'));
      await page.click('#toggle'); await waitWidths(page, 240, 208);
      await page.click('#toggle');
      assert.deepEqual(await page.locator('.workspace').evaluate(el => [el.style.getPropertyValue('--sidebar-width'), el.style.getPropertyPriority('--sidebar-width')]), ['222px', 'important']);
      await page.locator('.workspace').evaluate(el => el.style.removeProperty('--sidebar-width'));
      await page.click('#toggle'); await waitWidths(page, 240, 208);
      await page.setViewportSize({ width: 390, height: 844 });
      await page.locator('.workspace[data-gss-active="false"]').waitFor();
      await page.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth);
      await page.screenshot({ path: `${results}${name}-workspace-mobile.png`, fullPage: true });
      await page.reload();
      await page.locator('.workspace[data-gss-active="false"]').waitFor();
      await page.evaluate(() => gssWorkspace.registration.ready);
      assert.equal((await panels(page)).rootStyle, '');
      await page.setViewportSize({ width: 1440, height: 1080 });
      await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/collections.html`);
      await page.waitForFunction(() => globalThis.gssCollections?.registration.controllers.length === 5 && gssCollections.registration.controllers.every(c => c.lastSolution && !c.lastDiagnostic));
      const collectionReady = async count => page.waitForFunction(count => {
        const c = gssCollections.controller('.ribbon');
        return !c.lastDiagnostic && Object.keys(c.lastSolution?.boxes ?? {}).filter(k => k.startsWith('@cards/')).length === count;
      }, count);
      await page.screenshot({ path: `${results}${name}-collections.png`, fullPage: true });
      assert.equal(await page.evaluate(() => gssCollections.controller('.ribbon').inspect().groups.generous), true);
      await page.click('#add'); await collectionReady(5);
      await page.click('#remove'); await collectionReady(4);
      await page.locator('.ribbon .card').first().evaluate(el => { globalThis.movedCard = el; });
      await page.click('#reorder');
      await page.waitForFunction(() => document.querySelector('.ribbon').lastElementChild === globalThis.movedCard);
      await collectionReady(4);
      await page.click('#clear'); await collectionReady(0);
      await page.waitForFunction(() => globalThis.movedCard.style.inlineSize === '');
      await page.click('#restore'); await collectionReady(4);
      await page.click('#batch'); await collectionReady(5);
      await page.uncheck('#generous');
      await page.waitForFunction(() => {
        const view = gssCollections.controller('.ribbon').inspect();
        return view.groups.generous === false && !view.constraints.some(c => c.id.startsWith('generous/'));
      });
      await page.locator('#width').evaluate(el => { el.value = '280'; el.dispatchEvent(new Event('input')); });
      await page.locator('.ribbon[data-gss-error="unsatisfiable"]').waitFor();
      assert.ok(await page.evaluate(() => gssCollections.controller('.ribbon').lastDiagnostic.related.length > 0));
      await page.click('#restore'); await collectionReady(4);
      await page.click('#long-label');
      await page.waitForFunction(() => {
        const labels = [...document.querySelectorAll('.measured')];
        return Math.abs(document.querySelector('.ruler').getBoundingClientRect().width - Math.max(...labels.map(e => e.getBoundingClientRect().width))) < .1;
      });
      assert.ok(await page.locator('.measured').evaluateAll(elements => elements.every(el => !el.getAttribute('style'))));
      const zipGeometry = await page.locator('.pair-row').evaluateAll(rows => rows.map(row => row.querySelector('.pair-value').getBoundingClientRect().width - row.querySelector('.pair-label').getBoundingClientRect().width));
      assert.ok(zipGeometry.every(gap => Math.abs(gap - 32) < .1));
      await page.click('#break-zip'); await page.locator('.pair-room[data-gss-error="zip_cardinality"]').waitFor();
      await page.click('#break-zip'); await page.waitForFunction(() => !gssCollections.controller('.pair-room').lastDiagnostic);
      const steps = await page.locator('.step').evaluateAll(elements => elements.map(el => el.getBoundingClientRect().width));
      assert.ok(steps.slice(1).every((value, index) => Math.abs(value - steps[index] - 16) < .1));
      await page.locator('.badge').evaluate(el => { globalThis.oldBadge = el; });
      await page.click('#toggle-badge');
      await page.waitForFunction(() => !Object.keys(gssCollections.controller('.optional-room').lastSolution.owned).length && !globalThis.oldBadge.style.inlineSize);
      await page.click('#toggle-badge'); await page.waitForFunction(() => Math.abs(document.querySelector('.badge').getBoundingClientRect().width - 140) < .1);
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth);
      await page.evaluate(() => gssCollections.registration());
      assert.equal(await page.locator('.ribbon').evaluate(el => el.style.getPropertyValue('--gap')), '');
      assert.ok(await page.locator('.card').evaluateAll(elements => elements.every(el => !el.style.inlineSize)));
      await page.setViewportSize({width:1440,height:1080});
      await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/compare.html`);
      await page.waitForFunction(() => !!globalThis.gssCompare);
      assert.equal(await page.evaluate(() => performance.getEntriesByType('resource').filter(entry => entry.name.endsWith('.wasm')).length), 0);
      const controls = await page.locator('.region').evaluateAll(roots => roots.map(root => [...root.querySelectorAll('button,textarea')].map(el => ({tag:el.tagName,name:el.tagName==='TEXTAREA'?document.querySelector(`label[for="${el.id}"]`).textContent:el.textContent}))));
      assert.deepEqual(controls[0],controls[1]);
      await page.click('#load'); await page.waitForFunction(() => gssCompare.registration?.controllers[0]?.lastSolution && !document.querySelector('#benchmark').disabled);
      await page.locator('.native-region textarea').fill('Shared notes survive resizing.');
      assert.equal(await page.locator('.gss-region textarea').inputValue(),'Shared notes survive resizing.');
      const tabSequence = async selector => {
        await page.locator(`${selector} nav button`).first().focus();
        const sequence = [];
        for (let i=0;i<5;i++) {
          const control = await page.evaluate(selector => {
            const el=document.activeElement;
            if(!document.querySelector(selector).contains(el)) return null;
            return {tag:el.tagName,name:el.tagName==='TEXTAREA'?'Notes':el.textContent};
          },selector);
          if(!control) break;
          sequence.push(control); await page.keyboard.press('Tab');
        }
        return sequence;
      };
      assert.deepEqual(await tabSequence('.native-region'),await tabSequence('.gss-region'));
      await page.locator('.native-region textarea').focus();
      await page.evaluate(()=>gssCompare.setWidth(520));
      await page.waitForFunction(()=>!gssCompare.registration.controllers[0].lastDiagnostic && Math.abs(gssCompare.registration.controllers[0].lastSolution.boxes.nav.inline_size-136)<.1);
      assert.equal(await page.evaluate(()=>document.activeElement.id),'notes-native');
      await page.click('#conflict');
      await page.waitForFunction(()=>gssCompare.nativeError && gssCompare.gssError);
      await page.click('#restore');
      await page.waitForFunction(()=>!gssCompare.nativeError && !gssCompare.gssError && document.querySelector('#parity').textContent.startsWith('Match'));
      for (const requirement of ['default','wide','equal']) {
        await page.selectOption('#requirement', requirement);
        await page.waitForFunction(()=>!document.querySelector('#requirement').disabled);
        for (const priority of ['nav','inspector']) {
          await page.selectOption('#priority',priority);
          await page.waitForFunction(()=>!document.querySelector('#priority').disabled);
          await page.evaluate(()=>gssCompare.setWidth(530));
          await page.waitForFunction(()=> {
            const s=gssCompare.state,p={content:s.requirement==='wide'?260:180,equal:s.requirement==='equal',priority:s.priority};
            const expected=gssCompare.allocate(530,p),actual=gssCompare.registration.controllers[0].lastSolution;
            const nav=document.querySelector('.native-region nav').getBoundingClientRect().width;
            return !gssCompare.gssError && actual && Math.abs(nav-expected.nav)<.1 && Math.abs(actual.boxes.nav.inline_size-expected.nav)<.1 && Math.abs(actual.boxes.inspector.inline_size-expected.inspector)<.1;
          });
        }
      }
      await page.screenshot({path:`${results}${name}-compare.png`,fullPage:true});
      await page.evaluate(()=>gssCompare.runBenchmark());
      assert.match(await page.locator('#benchmark-status').textContent(), /^Passed:/);
      const measured = await page.evaluate(()=>comparisonResults);
      assert.equal(measured.nativeTimes.length,200); assert.equal(measured.gssFrames.length,16);
      console.log(JSON.stringify({browser:name,nativeComputeMedian:measured.nativeTimes.sort((a,b)=>a-b)[100],gssComputeMedian:measured.gssTimes.sort((a,b)=>a-b)[100],nativeResizeMedian:measured.nativeFrames.sort((a,b)=>a-b)[8],gssResizeMedian:measured.gssFrames.sort((a,b)=>a-b)[8]}));
      await page.setViewportSize({width:390,height:844});
      await page.waitForFunction(()=>document.documentElement.scrollWidth<=innerWidth);
      assert.deepEqual(errors, []);
      console.log(`${name}: Grid outputs, named priorities, activation/recovery, read-only inputs, CSS override diagnostics, disposal, mobile, collections, pairing, groups, variables, optional bindings and inspection passed`);
    } finally { await browser.close(); }
  }
} finally {
  if (server.close) await server.close();
  else await new Promise(resolve => server.httpServer.close(resolve));
}
