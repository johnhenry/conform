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
const ready = async (page) => page.waitForFunction(() => globalThis.gssLab?.registration.controllers[0]?.lastSolution && !globalThis.gssLab.registration.controllers[0].lastDiagnostic && document.querySelector('.studio').hasAttribute('data-gss-ready'));
try {
  for (const [name, type] of [['chromium', chromium], ['firefox', firefox], ['webkit', webkit]]) {
    const browser = await type.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
      const errors = []; page.on('pageerror', error => errors.push(error.message));
      await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/lab.html`);
      await ready(page);
      const residuals = await page.evaluate(() => {
        const rect = name => document.querySelector(`.studio-${name}`).getBoundingClientRect();
        const photo = rect('photo'), notes = rect('notes'), title = rect('title'), caption = rect('caption'), chip = rect('chip');
        const root = document.querySelector('.studio').getBoundingClientRect();
        const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
        const center = box => box.left + box.width / 2;
        return [photo.top - title.bottom - 0.75 * rem, caption.top - photo.bottom - rem,
          notes.left - photo.right - 24, center(title) - center(photo), center(caption) - center(photo),
          notes.top + notes.height / 2 - photo.top - photo.height / 2,
          title.width - photo.width, caption.width - photo.width, notes.height - photo.height,
          ...[photo, notes, caption, chip].flatMap(box => [Math.max(0, root.left + 24 - box.left), Math.max(0, box.right - root.right + 24), Math.max(0, root.top + 24 - box.top), Math.max(0, box.bottom - root.bottom + 24)])];
      });
      assert.ok(residuals.every(value => Math.abs(value) < 0.1), JSON.stringify(residuals));
      assert.deepEqual(await page.evaluate(() => gssLab.runChecks()), { passed: 8, total: 8 });
      await page.screenshot({ path: `${results}${name}.png`, fullPage: true });
      for (const kind of ['bounds', 'binding', 'duplicate', 'rtl', 'transform', 'override']) {
        await page.selectOption('#failure-kind', kind); await page.click('#break-layout');
        await page.locator('.studio[data-gss-error]').waitFor({ timeout: 5000 });
        await page.click('#restore-layout'); await ready(page);
        console.log(`${name}: ${kind} failure and recovery passed`);
      }
      await page.locator('#canvas-width').evaluate(input => { input.value = '480'; input.dispatchEvent(new Event('input')); });
      await page.waitForFunction(() => gssLab.registration.controllers[0].lastSolution.boxes.photo.inline_size < 300);
      await page.click('#change-copy'); await ready(page);
      await page.locator('#source').evaluate(input => { input.value = input.value.replace('0.62', '0.5'); });
      await page.click('#apply-source'); await page.locator('#editor-result[data-state="success"]').waitFor();
      await page.waitForFunction(() => Math.abs(gssLab.registration.controllers[0].lastSolution.boxes.photo.inline_size - 240) < 0.1);
      await page.click('#bad-source'); await page.locator('#editor-result[data-state="error"]').waitFor(); await ready(page);
      await page.click('#reset-source'); await page.locator('#editor-result[data-state="success"]').waitFor(); await ready(page);
      await page.click('#add-flow'); await page.waitForFunction(() => document.querySelectorAll('.flow-room[data-gss-ready]').length === 3);
      await page.click('#remove-flow'); await page.waitForFunction(() => gssLab.flowRegistration.controllers.length === 2);
      await page.click('#edit-inline');
      await page.waitForFunction(() => Math.abs(document.querySelector('.inline-box').getBoundingClientRect().width * 3 - document.querySelector('.inline-stage').getBoundingClientRect().width) < 1);
      await page.click('#toggle-inline'); await page.waitForFunction(() => document.querySelector('.inline-box').getBoundingClientRect().width === 120);
      await page.click('#toggle-inline'); await page.locator('.inline-stage[data-gss-ready]').waitFor();
      await page.click('#toggle-native'); assert.equal(await page.locator('.studio-photo').evaluate(box => box.style.position), '');
      await page.click('#toggle-native'); await ready(page);
      await page.setViewportSize({ width: 390, height: 844 }); await ready(page);
      await page.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth);
      await page.waitForFunction(() => !gssLab.registration.controllers[0].lastDiagnostic && gssLab.registration.controllers[0].lastSolution.boxes.badge.inline_size < 70);
      assert.deepEqual(errors, []);
      console.log(`${name}: lab interactions, 8 Wasm checks, and mobile layout passed`);
    } finally { await browser.close(); }
  }
} finally {
  if (server.close) await server.close();
  else await new Promise(resolve => server.httpServer.close(resolve));
}
