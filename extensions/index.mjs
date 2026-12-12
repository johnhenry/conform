const statuses = new Set(['optimal','feasible','infeasible','unknown','invalid-model','simulated','cancelled','error']);
/** Create a latest-request-wins worker runner. Every run owns and terminates its worker.
 * @example using runner = createRunner(() => new Worker(url, { type: 'module' }));
 * const result = await runner.run(model, { revision: 2, timeoutMs: 2000 });
 */
export const createRunner = (factory) => {
  let cancelCurrent, disposed = false;
  const run = (model, { revision = 0, signal, timeoutMs = 5000 } = {}) => {
    if (!Number.isSafeInteger(revision) || revision < 0 || !Number.isFinite(timeoutMs) || timeoutMs <= 0 || timeoutMs > 60000) throw new TypeError('Invalid revision or time budget');
    cancelCurrent?.();
    return new Promise(resolve => {
      const started = performance.now();
      let worker, timer, settled = false;
      const finish = (result) => {
        if (settled) return;
        settled = true; clearTimeout(timer); worker?.terminate(); signal?.removeEventListener('abort', cancel);
        if (cancelCurrent === cancel) cancelCurrent = undefined;
        resolve({ ...result, revision, elapsedMs: performance.now() - started });
      };
      const cancel = () => finish({ status: 'cancelled', message: 'Cancelled or superseded' });
      if (disposed || signal?.aborted) { cancel(); return; }
      cancelCurrent = cancel;
      signal?.addEventListener('abort', cancel, { once: true });
      timer = setTimeout(() => finish({ status: 'unknown', message: 'Worker time budget exceeded; no infeasibility claim' }), timeoutMs);
      try {
        worker = factory();
        if (settled) { worker.terminate(); return; }
        worker.onmessage = ({ data }) => finish(data && !Array.isArray(data) && statuses.has(data.status) ? data : { status: 'error', message: 'Malformed worker response' });
        worker.onerror = event => { event.preventDefault?.(); finish({ status: 'error', message: event.message || 'Worker failed' }); };
        worker.onmessageerror = () => finish({ status: 'error', message: 'Worker response could not be cloned' });
        worker.postMessage(model);
      } catch (error) { finish({ status: 'error', message: error.message }); }
    });
  };
  const dispose=()=>{disposed=true;cancelCurrent?.();};
  return {run,cancel:()=>cancelCurrent?.(),dispose,[Symbol.dispose??Symbol.for('Symbol.dispose')]:dispose};
};
