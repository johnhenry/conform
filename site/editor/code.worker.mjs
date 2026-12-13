import * as api from '../../model/index.mjs';
import * as recipes from '../../model/recipes.mjs';
import {validate,verify} from './model.mjs';
self.onmessage=async({data:source})=>{
 try{
  if(typeof source!=='string'||source.length>100000)throw new Error('Code must be at most 100,000 characters.');
  const checked=model=>new Proxy(model,{
   get:(layout,key)=>{const value=layout[key];if(typeof value!=='function')return value;return (...args)=>{const result=value(...args);if(result?.ok===false)throw new Error(result.message);return result;};},
  });
  const createLayout=options=>checked(api.createLayout(options));
  createLayout.from=saved=>checked(api.createLayout.from(saved));
  const bindings={...api,createLayout};
  const body=source.replace(/import\s*\{([^}]+)\}\s*from\s*(['"])@johnhenry\/constrain(\/(?:model|recipes))?\2\s*;?/g,(_,names,quote,entry)=>{
   const namespace=entry==='/recipes'?recipes:bindings;
   const entries=names.split(',').map(name=>name.trim()).filter(Boolean).map(name=>{
    const match=name.match(/^([A-Za-z_$][\w$]*)(?:\s+as\s+([A-Za-z_$][\w$]*))?$/);
    if(!match||!Object.hasOwn(namespace,match[1]))throw new Error('Import only named exports from the selected model or recipes entry point.');
    return match[1]+(match[2]?': '+match[2]:'');
   });return `const {${entries.join(',')}} = ${entry==='/recipes'?'__constrainRecipes':'api'};`;
  });
  const execute=Object.getPrototypeOf(async()=>{}).constructor;
  const model=await new execute('api','__constrainRecipes',body+'\nreturn layout.snapshot;')(bindings,recipes);
  validate(model);verify(model,model.nodes);
  self.postMessage({ok:true,model});
 }catch(error){self.postMessage({ok:false,message:error.message});}
};
