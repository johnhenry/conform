import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import {demoShell} from './demo-shell.mjs';
export default defineConfig({
  root: fileURLToPath(new URL('../site/', import.meta.url)),
  plugins: [demoShell()],
  optimizeDeps: { include: ["elkjs/lib/elk.bundled.js", "@dimforge/rapier2d-compat"] },
  build: { rollupOptions: { input: { workspace: fileURLToPath(new URL("../site/workspace.html", import.meta.url)), api: fileURLToPath(new URL("../site/api.html", import.meta.url)), studio: fileURLToPath(new URL("../site/studio.html", import.meta.url)), editor: fileURLToPath(new URL("../site/editor.html", import.meta.url)), main: fileURLToPath(new URL("../site/index.html", import.meta.url)), extensions: fileURLToPath(new URL("../site/extensions.html", import.meta.url)), windows: fileURLToPath(new URL("../site/windows.html", import.meta.url)), compare: fileURLToPath(new URL("../site/compare.html", import.meta.url)) } } },
  server: { host: '127.0.0.1', port: 4173, strictPort: true },
});
