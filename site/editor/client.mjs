/** Keep one worker operation in flight and coalesce pointer updates to the latest.
 * @example const client=createClient(); await client.run(model);
 */
export const createClient = () => {
  const worker=new Worker(new URL('./javascript.worker.mjs',import.meta.url),{type:'module'});
  let nextId=0,inflight,queued,disposed=false;
  const dispatch=task=>{
    inflight=task;task.timer=setTimeout(()=>fail('Worker deadline exceeded'),5000);
    try{worker.postMessage({id:task.id,model:task.model,edit:task.edit,explain:task.explain});}catch(error){fail(error.message);}
  };
  const fail=message=>{
    disposed=true;worker.terminate();
    for(const task of [inflight,queued])if(task){clearTimeout(task.timer);task.resolve({status:'error',message});}
    inflight=queued=undefined;
  };
  worker.onerror=event=>{event.preventDefault();fail(event.message||'Worker failed');};
  worker.onmessageerror=()=>fail('Worker response could not be read');
  worker.onmessage=({data})=>{
    if(!inflight||data.id!==inflight.id)return;
    const task=inflight;clearTimeout(task.timer);inflight=undefined;
    task.resolve(queued?{status:'cancelled'}:data);
    if(queued){const next=queued;queued=undefined;dispatch(next);}
  };
  return {
    run:(model,edit,{explain=true}={})=>new Promise(resolve=>{
      if(disposed){resolve({status:'error',message:'Worker is disposed'});return;}
      const task={id:++nextId,model,edit,explain,resolve};
      if(inflight){queued?.resolve({status:'cancelled'});queued=task;}else dispatch(task);
    }),
    dispose:()=>fail('Worker disposed'),
  };
};
