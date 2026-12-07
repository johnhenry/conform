import { readFile } from 'node:fs/promises';
import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import gss from '../../../tooling/vite.mjs';

export default defineConfig({
  root: fileURLToPath(new URL('./', import.meta.url)),
  plugins: [gss(), {
    name: 'comparison-policy-source',
    resolveId(id) { if (id === 'virtual:comparison-policy') return '\0comparison-policy'; },
    async load(id) {
      if (id !== '\0comparison-policy') return;
      const source = await readFile(new URL('./compare.html', import.meta.url), 'utf8');
      const start = source.indexOf('const allocate = ');
      const end = source.indexOf('\nconst source = ', start);
      if (start < 0 || end < 0) throw new Error('Comparison allocator source markers are missing.');
      return `export default ${JSON.stringify(source.slice(start, end))};`;
    },
  }],
  build: { rollupOptions: { input: { typed: fileURLToPath(new URL('./typed.html', import.meta.url)), workbench: fileURLToPath(new URL('./workbench.html', import.meta.url)), pure: fileURLToPath(new URL('./pure.html', import.meta.url)), compare: fileURLToPath(new URL('./compare.html', import.meta.url)), collections: fileURLToPath(new URL('./collections.html', import.meta.url)), workspace: fileURLToPath(new URL('./workspace.html', import.meta.url)), main: fileURLToPath(new URL('./index.html', import.meta.url)), lab: fileURLToPath(new URL('./lab.html', import.meta.url)) } } },
  server: { host: '127.0.0.1', port: 4173, strictPort: true },
});
