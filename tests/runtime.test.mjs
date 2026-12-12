import assert from 'node:assert/strict';
import test from 'node:test';
import { compile, configure, LayoutError, mount, register } from '../investigations/retired-api/browser/index.mjs';

test('register is safe during server rendering and exposes an idempotent lifecycle', async () => {
  const dispose = register({ version: 1, css: '.card { color: red }', layouts: [] });
  await dispose.ready;
  assert.deepEqual(dispose.controllers, []);
  dispose.refresh();
  dispose();
  dispose();
});

test('an unsupported program version does not silently activate', () => {
  assert.throws(() => register({ version: 999, css: '', layouts: [] }), (error) => {
    assert.ok(error instanceof LayoutError);
    assert.equal(error.code, 'PROGRAM_VERSION');
    return true;
  });
});

test('invalid roots fail before loading Wasm', async () => {
  let loaded = false;
  configure({ moduleLoader: async () => { loaded = true; throw new Error('unexpected'); } });
  await assert.rejects(mount(null, {}), { code: 'INVALID_ROOT' });
  assert.equal(loaded, false);
});

test('concurrent compilation shares initialization and passes an explicit Wasm URL', async () => {
  let loads = 0;
  let inits = 0;
  let initOptions;
  configure({
    wasmUrl: '/custom/runtime.wasm',
    moduleLoader: async () => {
      loads++;
      return {
        default: async (options) => { inits++; initOptions = options; },
        compile_gss: (css) => JSON.stringify({ version: 1, css, layouts: [] }),
      };
    },
  });
  const [one, two] = await Promise.all([compile('a {}'), compile('b {}')]);
  assert.equal(loads, 1);
  assert.equal(inits, 1);
  assert.deepEqual(initOptions, { module_or_path: '/custom/runtime.wasm' });
  assert.equal(one.css, 'a {}');
  assert.equal(two.css, 'b {}');
});

test('Rust diagnostics retain code and source location across the Wasm boundary', async () => {
  const diagnostic = { code: 'NONLINEAR', message: 'Cannot multiply two layout variables.', span: { offset: 32, line: 3, column: 4 } };
  configure({ moduleLoader: async () => ({ default: async () => {}, compile_gss: () => { throw JSON.stringify(diagnostic); } }) });
  await assert.rejects(compile('invalid'), (error) => {
    assert.deepEqual(error.diagnostic, diagnostic);
    assert.equal(error.span.line, 3);
    return true;
  });
});

test('failed Wasm loading can be retried', async () => {
  let attempt = 0;
  configure({ moduleLoader: async () => {
    if (++attempt === 1) throw new Error('temporary load failure');
    return { default: async () => {}, compile_gss: () => '{"version":1,"css":"","layouts":[]}' };
  } });
  await assert.rejects(compile(''), /temporary load failure/);
  assert.equal((await compile('')).version, 1);
  assert.equal(attempt, 2);
  configure();
});
