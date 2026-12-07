import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdir, copyFile, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

const root = fileURLToPath(new URL('../', import.meta.url));
const run = (command, args) => {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} exited with status ${result.status}`);
};
const version = spawnSync('wasm-bindgen', ['--version'], { encoding: 'utf8' });
if (version.error || !version.stdout.includes('0.2.126')) {
  throw new Error('Install the matching generator: cargo install wasm-bindgen-cli --version 0.2.126 --locked');
}
run('cargo', ['build', '--locked', '--release']);
run('cargo', ['build', '--locked', '--release', '--lib', '--target', 'wasm32-unknown-unknown']);
await mkdir(path.join(root, 'dist/wasm'), { recursive: true });
await mkdir(path.join(root, 'dist/bin'), { recursive: true });
run('wasm-bindgen', [
  '--target', 'web', '--out-dir', 'dist/wasm', '--out-name', 'gss_layout',
  'target/wasm32-unknown-unknown/release/gss_layout.wasm',
]);
const executable = process.platform === 'win32' ? 'gss.exe' : 'gss';
await copyFile(path.join(root, 'target/release', executable), path.join(root, 'dist/bin', executable));
process.stdout.write('Built native compiler and browser Wasm in dist/.\n');

const wasm = await readFile(path.join(root, 'dist/wasm/gss_layout_bg.wasm'));
await writeFile(path.join(root, 'dist/metrics.json'), JSON.stringify({ wasmBytes: wasm.length, wasmGzipBytes: gzipSync(wasm).length }, null, 2));
