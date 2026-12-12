import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer, preview } from 'vite';
import { chromium, firefox, webkit } from 'playwright';

const root = fileURLToPath(new URL('../', import.meta.url));
const configFile = `${root}tests/fixtures/composition/vite.config.mjs`;
const server = process.env.GSS_TEST_PRODUCTION
  ? await preview({ configFile, preview: { host: '127.0.0.1', port: 0, strictPort: false } })
  : await createServer({ configFile, server: { host: '127.0.0.1', port: 0, strictPort: false } });
if (server.listen) await server.listen();
const port = server.httpServer.address().port;
const url = `http://127.0.0.1:${port}`;
const check = (name, browser) => process.stdout.write(`${JSON.stringify({ test: name, browser, status: 'passed' })}\n`);
let assertions = 0;

const geometry = async (page, selector = '.composition') => page.locator(selector).first().evaluate((root) => {
  const photo = root.querySelector('.photo').getBoundingClientRect();
  const caption = root.querySelector('.caption').getBoundingClientRect();
  return {
    photoWidth: photo.width, captionWidth: caption.width,
    centerDifference: (caption.left + caption.width / 2) - (photo.left + photo.width / 2),
    gap: caption.top - photo.bottom,
    captionHeight: caption.height,
    error: root.dataset.gssError ?? null,
    ready: root.hasAttribute('data-gss-ready'),
  };
});
const assertGeometry = (values) => {
  assert.equal(values.error, null);
  assert.equal(values.ready, true);
  assert.ok(Math.abs(values.photoWidth - values.captionWidth) < 0.1, JSON.stringify(values));
  assert.ok(Math.abs(values.centerDifference) < 0.1, JSON.stringify(values));
  assert.ok(Math.abs(values.gap - 16) < 0.1, JSON.stringify(values));
};

try {
  for (const [name, browserType] of [['chromium', chromium], ['firefox', firefox], ['webkit', webkit]]) {
    const browser = await browserType.launch({ headless: true });
    try {
      const page = await browser.newPage({ viewport: { width: 1100, height: 1200 }, deviceScaleFactor: 1 });
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.goto(url);
      await page.locator('.composition[data-gss-ready]').waitFor();
      const original = await geometry(page);
      assertGeometry(original);
      assert.ok(Math.abs(original.photoWidth - 384) < 0.1);
      check('compiled stylesheet loads Rust Wasm and renders constraints', name); assertions++;
      await mkdir(`${root}test-results`, { recursive: true });
      await page.screenshot({ path: `${root}test-results/${name}-composition.png`, fullPage: true });

      await page.locator('#width').evaluate((input) => {
        input.value = '320'; input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await page.waitForFunction(() => document.querySelector('.photo').getBoundingClientRect().width < 320);
      await page.waitForFunction(() => {
        const controller = globalThis.gssDemo.unregister.controllers[0];
        return !controller.lastDiagnostic && controller.lastSolution.boxes.photo.inline_size < 320;
      });
      await page.waitForFunction(() => {
        const photo = document.querySelector('.photo').getBoundingClientRect();
        const caption = document.querySelector('.caption').getBoundingClientRect();
        return Math.abs(caption.top - photo.bottom - 16) < 0.1;
      });
      const resized = await geometry(page);
      assertGeometry(resized);
      assert.ok(resized.photoWidth < original.photoWidth);
      check('root resizing updates constrained widths and intrinsic heights', name); assertions++;

      await page.locator('#long-caption').click();
      await page.waitForFunction((height) => document.querySelector('.caption').getBoundingClientRect().height > height, resized.captionHeight);
      await page.waitForFunction((height) => {
        const controller = globalThis.gssDemo.unregister.controllers[0];
        return !controller.lastDiagnostic && controller.lastSolution.boxes.caption.block_size > height;
      }, resized.captionHeight);
      assertGeometry(await geometry(page));
      check('native text wraps at solved width', name); assertions++;

      await page.locator('#add').click();
      await page.waitForFunction(() => document.querySelectorAll('.composition[data-gss-ready]').length === 2);
      assertGeometry(await geometry(page, '.composition:last-child'));
      await page.locator('.composition:last-child').evaluate((element) => element.remove());
      check('automatic registration scopes repeated instances and observes removal', name); assertions++;

      if (!process.env.GSS_TEST_PRODUCTION) {
        await page.evaluate(async (runtimeUrl) => {
          const runtime = await import(runtimeUrl);
          const element = document.createElement('section');
          element.className = 'test-flow';
          element.style.cssText = 'width:400px;height:100px;';
          element.innerHTML = '<div class="box" style="width:13px;height:20px"></div>';
          document.body.append(element);
          const program = await runtime.compile('@layout .test-flow { box: one(> .box); box.width == root.width / 2; }');
          globalThis.testRegistration = runtime.register(program);
          await globalThis.testRegistration.ready;
        }, `/@fs/${root}investigations/retired-api/browser/index.mjs`);
        await page.locator('.test-flow[data-gss-ready]').waitFor();
        assert.equal(await page.locator('.test-flow .box').evaluate((box) => Math.round(box.getBoundingClientRect().width)), 200);
        await page.evaluate(() => globalThis.testRegistration());
        assert.equal(await page.locator('.test-flow .box').evaluate((box) => box.style.width), '13px');
        assert.equal(await page.locator('.test-flow .box').evaluate((box) => box.style.inlineSize), '');
        check('Wasm source compilation, flow mode and exact inline-style cleanup', name); assertions++;

        await page.evaluate(async (runtimeUrl) => {
          const runtime = await import(runtimeUrl);
          const program = await runtime.compile('@layout .test-flow { box: one(> .missing); box.width == 200px; }');
          globalThis.testRegistration = runtime.register(program);
          await globalThis.testRegistration.ready;
        }, `/@fs/${root}investigations/retired-api/browser/index.mjs`);
        assert.equal(await page.locator('.test-flow').getAttribute('data-gss-error'), 'BINDING_CARDINALITY');
        await page.locator('.test-flow .box').evaluate((box) => box.classList.add('missing'));
        await page.locator('.test-flow[data-gss-ready]').waitFor();
        await page.evaluate(() => globalThis.testRegistration());
        check('missing bindings diagnose and recover after DOM changes', name); assertions++;

        await page.evaluate(async (runtimeUrl) => {
          const runtime = await import(runtimeUrl);
          const program = await runtime.compile('@layout .test-flow { box: one(> .box); box.width == 100px; box.width == 200px; }');
          globalThis.testRegistration = runtime.register(program);
          await globalThis.testRegistration.ready;
        }, `/@fs/${root}investigations/retired-api/browser/index.mjs`);
        assert.ok(await page.locator('.test-flow').getAttribute('data-gss-error'));
        assert.equal(await page.locator('.test-flow .box').evaluate((box) => box.style.width), '13px');
        assert.equal(await page.locator('.test-flow .box').evaluate((box) => box.style.inlineSize), '');
        await page.evaluate(() => globalThis.testRegistration());
        check('required conflicts preserve native fallback', name); assertions++;

        await page.evaluate(async (runtimeUrl) => {
          const runtime = await import(runtimeUrl);
          const root = document.querySelector('.test-flow');
          root.style.width = '100px';
          const style = document.createElement('style');
          style.id = 'recovery-style'; document.head.append(style);
          const program = await runtime.compile('@layout .test-flow { box: one(> .box); box.width == root.width; box.width >= 180px; }');
          globalThis.testRegistration = runtime.register(program);
          await globalThis.testRegistration.ready;
        }, `/@fs/${root}investigations/retired-api/browser/index.mjs`);
        assert.ok(await page.locator('.test-flow').getAttribute('data-gss-error'));
        await page.evaluate(() => document.querySelector('#recovery-style').sheet.insertRule('.test-flow { width: 400px !important; }'));
        await page.locator('.test-flow[data-gss-ready]').waitFor();
        assert.equal(await page.locator('.test-flow .box').evaluate((box) => Math.round(box.getBoundingClientRect().width)), 400);
        await page.evaluate(() => globalThis.testRegistration());
        check('resize observation recovers a failed solve after CSSOM-only changes', name); assertions++;

        const stylesheet = `${root}tests/fixtures/composition/composition.gss`;
        const source = await readFile(stylesheet, 'utf8');
        try {
          await writeFile(stylesheet, source.replace('below(caption, photo, gap: 1rem);', 'below(caption, photo, gap: 2rem);'));
          await page.waitForFunction(() => {
            const controller = globalThis.gssDemo.unregister.controllers[0];
            if (!controller?.lastSolution || controller.lastDiagnostic) return false;
            const { caption, photo } = controller.lastSolution.boxes;
            return Math.abs(caption.block_start - photo.block_start - photo.block_size - 32) < 0.1;
          });
          assert.ok(Math.abs((await geometry(page)).gap - 32) < 0.1);
        } finally { await writeFile(stylesheet, source); }
        await page.waitForFunction(() => {
          const controller = globalThis.gssDemo.unregister.controllers[0];
          if (!controller?.lastSolution || controller.lastDiagnostic) return false;
          const { caption, photo } = controller.lastSolution.boxes;
          return Math.abs(caption.block_start - photo.block_start - photo.block_size - 16) < 0.1;
        });
        assertGeometry(await geometry(page));
        check('hot reload replaces constraints and restores the original stylesheet', name); assertions++;
      }
      await page.evaluate(() => globalThis.gssDemo.unregister());
      assert.equal(await page.locator('.composition[data-gss-ready]').count(), 0);
      assert.equal(await page.locator('.composition .photo').evaluate((box) => box.style.position), '');
      assert.deepEqual(errors, []);
      check('unregistration restores native layout without browser exceptions', name); assertions++;
    } finally { await browser.close(); }
  }
  process.stdout.write(`${JSON.stringify({ assertions, status: 'passed' })}\n`);
} finally {
  if (server.close) await server.close();
  else await new Promise((resolve, reject) => server.httpServer.close((error) => error ? reject(error) : resolve()));
}
