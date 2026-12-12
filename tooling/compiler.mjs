import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const execute = promisify(execFile);
let compiler;
const loadCompiler = () => compiler ??= (async () => {
  const module = await import('../dist/wasm/gss_layout.js');
  const bytes = await readFile(new URL('../dist/wasm/gss_layout_bg.wasm', import.meta.url));
  await module.default({module_or_path:bytes});
  return module;
})().catch(error => {compiler=undefined;throw error;});

/** Compile with the portable packaged Wasm compiler, or an explicitly supplied native binary.
 * @example const program = await compileFile('./composition.gss');
 */
export const compileFile = async (filename, options = {}) => {
  try {
    if(options.binary){
      const {stdout}=await execute(options.binary,['compile',path.resolve(filename)],{maxBuffer:16*1024*1024,timeout:30_000});
      return JSON.parse(stdout);
    }
    const module=await loadCompiler();
    return JSON.parse(module.compile_gss(await readFile(filename,'utf8')));
  } catch (cause) {
    let diagnostic;
    try {diagnostic=JSON.parse(cause.stderr??(typeof cause==='string'?cause:cause.message));} catch { /* Preserve filesystem and loader failures. */ }
    const error=new Error(diagnostic
      ? `${filename}:${diagnostic.span?.line??1}:${diagnostic.span?.column??1} [${diagnostic.code}] ${diagnostic.message}`
      : String(cause.message??cause),{cause});
    error.diagnostic=diagnostic;
    throw error;
  }
};
