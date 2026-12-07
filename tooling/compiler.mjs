import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const execute = promisify(execFile);
const defaultBinary = fileURLToPath(new URL(`../dist/bin/gss${process.platform === 'win32' ? '.exe' : ''}`, import.meta.url));

/**
 * Compile a stylesheet with the native Rust compiler, preserving source diagnostics.
 * @example const program = await compileFile('./composition.gss');
 */
export const compileFile = async (filename, options = {}) => {
  try {
    const { stdout } = await execute(options.binary ?? defaultBinary, ['compile', path.resolve(filename)], {
      maxBuffer: 16 * 1024 * 1024,
      timeout: 30_000,
    });
    return JSON.parse(stdout);
  } catch (cause) {
    if (cause.code === 'ENOENT') {
      throw new Error('GSS compiler not found. Run npm run build in the GSS package first.', { cause });
    }
    let diagnostic;
    try { diagnostic = JSON.parse(cause.stderr); } catch { /* Preserve non-compiler failures. */ }
    const error = new Error(diagnostic
      ? `${filename}:${diagnostic.span?.line ?? 1}:${diagnostic.span?.column ?? 1} [${diagnostic.code}] ${diagnostic.message}`
      : cause.message, { cause });
    error.diagnostic = diagnostic;
    throw error;
  }
};
