self.onmessage=async({data:source})=>{
 try{
  if(typeof source!=='string'||source.length>100000)throw new Error('Code must be at most 100,000 characters.');
  const execute=Object.getPrototypeOf(async()=>{}).constructor;
  const model=await new execute(source+'\nreturn model;')();
  if(!model||typeof model!=='object'||Array.isArray(model))throw new Error('Create a model object.');
  // JSON is the shared representation used by the form and solver adapters.
  const json=JSON.stringify(model,(_,value)=>{if(typeof value==='number'&&!Number.isFinite(value))throw new Error('Model numbers must be finite.');if(['function','undefined','symbol','bigint'].includes(typeof value))throw new Error('Model must contain JSON-compatible values.');return value;});
  if(json.length>100000)throw new Error('Generated model must be at most 100,000 characters.');
  self.postMessage({ok:true,model:JSON.parse(json)});
 }catch(error){self.postMessage({ok:false,message:error.message});}
};
