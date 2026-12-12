const text=data=>[String(data.constant),...[...data.terms].map(([name,c])=>`(${c} * ${name})`)].join(' + ');
const parameterize=model=>{
 const {names,entries,source}=model;const declarations=names.map(name=>`var ${name}: number;`).join(' ');
 // Keep original coefficients so Wasm's own normalization is still exercised.
 const inputs={};let prefix='affine_rhs_';while(names.some(n=>n.startsWith(prefix)))prefix+='x';
 let compiledSource=`@layout .affine explicit { ${declarations} ${entries.map((r,i)=>{
  const input=`${prefix}${i}`;inputs[input]=r.b.constant-r.a.constant;
  return `input ${input}: number; ${text({...r.a,constant:0})} - (${text({...r.b,constant:0})}) ${r.operator} ${input}${r.strength==='required'?'':` !${r.strength}(${r.weight})`};`;
 }).join(' ')} }`;
 if(names.length+entries.length>128){compiledSource=source;for(const key of Object.keys(inputs))delete inputs[key];}
 return {...model,compiledSource,inputs};
};
let loading;
const load=()=>loading??=(async()=>{
 const module=await import('../../dist/wasm/gss_layout.js');
 if(typeof process==='object'&&process.versions?.node){const {readFile}=await import('node:fs/promises');await module.default({module_or_path:await readFile(new URL('../../dist/wasm/gss_layout_bg.wasm',import.meta.url))});}
 else await module.default();return module;
})().catch(error=>{loading=undefined;throw error;});
export const createBackend=async()=>{
 const wasm=await load();let engine,source;
 return {solve:input=>{
  const model=parameterize(input);
  const snapshot=JSON.stringify({inputs:model.inputs,root:{inline_start:0,block_start:0,inline_size:1000,block_size:1000},boxes:{},rem:16,em:16,viewport_inline_size:1000,viewport_block_size:1000});
  try{
   let answer;
   if(!engine){engine=new wasm.LayoutEngine(JSON.stringify(JSON.parse(wasm.compile_gss(model.compiledSource)).layouts[0]));answer=engine.solve(snapshot);}
   else if(source===model.compiledSource)answer=engine.solve(snapshot);
   else answer=engine.replace(JSON.stringify(JSON.parse(wasm.compile_gss(model.compiledSource)).layouts[0]),snapshot);
   source=model.compiledSource;return Object.fromEntries(Object.entries(JSON.parse(answer).values).map(([key,v])=>[key,v.value]));
  }catch(error){engine?.free();engine=undefined;source=undefined;let diagnostic;try{diagnostic=JSON.parse(String(error));}catch{}throw Object.assign(new Error(diagnostic?.message??String(error)),{code:diagnostic?.code==='unsatisfiable'?'conflict':'error'});}
 },dispose:()=>{engine?.free();engine=undefined;}};
};
