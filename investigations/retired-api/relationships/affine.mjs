import {prepare,validateValues} from './affine-model.mjs';
export {variable,equal,atLeast,atMost} from './affine-model.mjs';
export const DEFAULT_AFFINE_BACKEND='javascript';
/** A serialized, reusable affine session; failed replacements retain accepted values.
 * @example const session=createAffineSession(); await session.replace(rules); session.dispose();
 */
export const createAffineSession=({backend=DEFAULT_AFFINE_BACKEND}={})=>{
 if(backend!=='javascript')throw new TypeError('The affine API is JavaScript-only; remove the backend option');
 let engine,last={},closed=false,queue=Promise.resolve();
 const failed=(reason,message)=>({ok:false,reason,message,values:{...last},backend});
 return {get values(){return {...last};},backend,
  replace:rules=>{
   let model,validationError;try{model=prepare(rules);}catch(error){validationError=error;}
   const execute=async()=>{
    if(closed)return failed('error','Session is disposed');
    if(validationError)return failed('invalid',validationError.message);
    try{
     if(!engine){const module=await import('./affine-javascript.mjs');engine=await module.createBackend();}
     if(closed){engine.dispose();engine=undefined;return failed('error','Session is disposed');}
     const values=engine.solve(model);validateValues(model,values);last=values;return {ok:true,values:{...last},source:model.source,backend};
    }catch(error){engine?.dispose();engine=undefined;return failed(error.code==='conflict'?'conflict':'error',error.message);}
   };
   const pending=queue.then(execute);queue=pending.then(()=>undefined,()=>undefined);return pending;
  },
  dispose:()=>{closed=true;engine?.dispose();engine=undefined;},
 };
};
/** Solve a fresh affine model. JavaScript is the only runtime backend.
 * @example await solveAffine(rules);
 */
export const solveAffine=async(rules,options)=>{
 let session;try{session=createAffineSession(options);return await session.replace(rules);}
 catch(error){return {ok:false,reason:'invalid',message:error.message,values:{}};}
 finally{session?.dispose();}
};
