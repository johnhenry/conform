/** Load planning only when requested. Cancellation terminates the worker.
 * @example await plan(input, abortController.signal)
 */
export const plan = (input, signal) => new Promise((resolve, reject) => {
  if(signal.aborted) { reject(new DOMException('Cancelled','AbortError')); return; }
  const worker = new Worker(new URL('./planner.worker.mjs', import.meta.url), { type: 'module' });
  const finish = (callback, value) => { clearTimeout(timer); signal.removeEventListener('abort', cancel); worker.terminate(); callback(value); };
  const cancel = () => finish(reject, new DOMException('Cancelled','AbortError'));
  const timer = setTimeout(() => finish(resolve, {revision:input.revision,status:'unknown',placements:[],message:'Worker time limit reached.'}), 1500);
  signal.addEventListener('abort', cancel, {once:true});
  worker.onmessage = event => finish(resolve,event.data);
  worker.onerror = event => finish(reject,new Error(event.message));
  worker.postMessage(input);
});
