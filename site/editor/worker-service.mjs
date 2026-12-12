/** Solve a workspace snapshot and find a bounded candidate conflicting group set.
 * @example serve(solve);
 */
export const serve=solve=>{
 self.onmessage=async({data:{id,model,edit,explain=true}})=>{
  const started=performance.now();
  try{const result=await solve(model,edit);self.postMessage({id,status:'accepted',...result,elapsedMs:performance.now()-started});}
  catch(error){
   if(error.code!=='conflict'){self.postMessage({id,status:'invalid',message:error.message,elapsedMs:performance.now()-started});return;}
   let candidates=[...model.rules],complete=false;
   if(explain){const deadline=performance.now()+150;complete=true;let changed=true;while(changed&&complete){changed=false;for(const rule of [...candidates]){if(performance.now()>deadline){complete=false;break;}const reduced=candidates.filter(r=>r.id!==rule.id);try{await solve({...model,rules:reduced},edit);}catch(e){if(e.code==='conflict'){candidates=reduced;changed=true;}else{complete=false;break;}}}}}
   self.postMessage({id,status:'rejected',message:error.message,conflicts:candidates.map(r=>r.id),explanationComplete:complete,elapsedMs:performance.now()-started});
  }
 };
};
