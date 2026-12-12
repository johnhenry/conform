import { fileURLToPath } from 'node:url';
import { compileFile } from './compiler.mjs';

const cssSuffix = '?gss.css';
const runtimeId = 'virtual:gss-runtime';
const runtimePath = fileURLToPath(new URL('../investigations/retired-api/browser/index.mjs', import.meta.url));

/**
 * Compile .gss imports and automatically register their scoped layouts.
 * @example export default { plugins: [gss()] };
 */
const gss = (options = {}) => {
  const stylesheets = new Map();
  const cssId = (file) => `${file}${cssSuffix}`;
  return {
    name: 'gss-rust',
    enforce: 'pre',
    resolveId(id) {
      if (id === runtimeId) return runtimePath;
      if (id.endsWith(cssSuffix)) return id;
    },
    async load(id) {
      if (id.endsWith(cssSuffix)) return stylesheets.get(id) ?? '';
      if (!id.endsWith('.gss')) return null;
      this.addWatchFile(id);
      let program;
      try { program = await compileFile(id, options); }
      catch (error) {
        this.error({ message: error.message, id, loc: error.diagnostic?.span
          ? { file: id, line: error.diagnostic.span.line, column: error.diagnostic.span.column - 1 }
          : undefined });
      }
      stylesheets.set(cssId(id), program.css);
      const runtimeProgram = { ...program, css: '' };
      return {
        code: `import ${JSON.stringify(cssId(id))};\n`
          + `import { register } from ${JSON.stringify(runtimeId)};\n`
          + `const program = JSON.parse(${JSON.stringify(JSON.stringify(runtimeProgram))});\n`
          + 'const state = import.meta.hot ? import.meta.hot.data : {};\n'
          + 'const registration = register(program, { css: false });\n'
          + 'state.registration = registration;\n'
          + 'if (!state.unregister) {\n'
          + '  const dispose = () => state.registration?.();\n'
          + '  dispose.refresh = () => state.registration?.refresh();\n'
          + '  Object.defineProperties(dispose, {\n'
          + '    ready: { get: () => state.registration?.ready ?? Promise.resolve() },\n'
          + '    controllers: { get: () => state.registration?.controllers ?? [] }\n'
          + '  });\n'
          + '  state.unregister = dispose;\n'
          + '}\n'
          + 'const unregister = state.unregister;\n'
          + 'export { program, unregister };\nexport default unregister;\n'
          + 'if (import.meta.hot) { import.meta.hot.accept(); import.meta.hot.dispose(() => { registration(); if (state.registration === registration) state.registration = null; }); }\n',
        map: null,
      };
    },
    async handleHotUpdate(context) {
      if (!context.file.endsWith('.gss')) return;
      const program = await compileFile(context.file, options);
      stylesheets.set(cssId(context.file), program.css);
      const cssModule = context.server.moduleGraph.getModuleById(cssId(context.file));
      if (cssModule) {
        context.server.moduleGraph.invalidateModule(cssModule);
        return [...context.modules, cssModule];
      }
    },
  };
};

export default gss;
