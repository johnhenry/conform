/** Execute editor-authored JavaScript off the UI thread with a bounded lifetime.
 * @example const task=runCode(source); const result=await task.result;
 */
export const runCode=(source,workerFactory=()=>new Worker(new URL('./code.worker.mjs',import.meta.url),{type:'module'}))=>{
 const worker=workerFactory();
 let finish;
 const result=new Promise(resolve=>{
  const timer=setTimeout(()=>finish({ok:false,message:'Code exceeded the 2 second execution limit.'}),2000);
  finish=value=>{clearTimeout(timer);worker.terminate();resolve(value);};
  worker.onmessage=({data})=>finish(data);
  worker.onerror=event=>{event.preventDefault();finish({ok:false,message:event.message||'Code execution failed.'});};
  worker.onmessageerror=()=>finish({ok:false,message:'Code returned an unreadable result.'});
  worker.postMessage(source);
 });
 return {result,cancel:()=>finish({ok:false,message:'Code execution cancelled.'})};
};
