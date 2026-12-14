const report=error=>{if(globalThis.reportError)globalThis.reportError(error);else console.error(error);};

/** A scheduler that runs every distinct queued task once, together, on the next animation frame.
 * The same task queued twice in one frame runs once. It is callable (`schedule(task)`), with
 * `cancel()` (drop the queued tasks and the frame) and `flush()` (run them now).
 * Outside a browser it falls back to a 16 ms timer. It reads no DOM.
 * @example model.subscribe(render,{schedule:createFrameScheduler()});
 */
export const createFrameScheduler=(
 requestFrame,
 cancelFrame
)=>{
 // The default cancel belongs to the default request. A custom requestFrame returns handles of its own kind
 // (a number that may be an unrelated timer ID), so without a custom cancelFrame, cancel only drops the tasks.
 if(requestFrame===undefined){
  requestFrame=globalThis.requestAnimationFrame?.bind(globalThis)??(fn=>setTimeout(fn,16));
  cancelFrame??=globalThis.requestAnimationFrame?globalThis.cancelAnimationFrame?.bind(globalThis):clearTimeout;
 }
 if(typeof requestFrame!=='function'||(cancelFrame!==undefined&&typeof cancelFrame!=='function'))throw new TypeError('Expected a frame request function and an optional cancel function');
 let tasks=new Set(),queued=false,handle,generation=0;
 const run=()=>{
  const batch=[...tasks];tasks=new Set();
  for(const task of batch){try{task();}catch(error){report(error);}}
 };
 const schedule=task=>{
  if(typeof task!=='function')throw new TypeError('Provide a task function');
  tasks.add(task);
  if(queued)return;
  queued=true;
  const mine=++generation;
  try{
   handle=requestFrame(()=>{
    if(mine!==generation)return;
    queued=false;handle=undefined;
    run();
   });
  }catch(error){queued=false;generation++;handle=undefined;throw error;}
 };
 schedule.cancel=()=>{
  tasks=new Set();
  if(queued){
   generation++;queued=false;
   if(handle!==undefined&&cancelFrame)cancelFrame(handle);
   handle=undefined;
  }
 };
 schedule.flush=()=>{
  const wait=queued;
  if(wait){generation++;queued=false;if(handle!==undefined&&cancelFrame)cancelFrame(handle);handle=undefined;}
  run();
 };
 return schedule;
};
