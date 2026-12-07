import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { compileFile } from '../tooling/compiler.mjs';

test('native compiler preserves CSS and emits versioned layout programs', async () => {
  const program = await compileFile(new URL('../examples/composition/composition.gss', import.meta.url).pathname);
  assert.equal(program.version, 1);
  assert.equal(program.layouts.length, 1);
  assert.equal(program.layouts[0].selector, '.composition');
  assert.ok(program.css.includes('@media'));
  assert.ok(!program.css.includes('@layout'));
});

test('native compiler errors include original filename and source position', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'gss-tooling-'));
  const file = path.join(dir, 'invalid.gss');
  try {
    await writeFile(file, '@layout .card { box: one(.box);\n box.width == unknown.width; }');
    await assert.rejects(compileFile(file), (error) => {
      assert.ok(error.message.includes(file));
      assert.equal(error.diagnostic.span.line, 2);
      return true;
    });
  } finally { await rm(dir, { recursive: true }); }
});
