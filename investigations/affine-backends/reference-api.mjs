// Historical comparison facade, excluded from the published package.
import {prepare,validateValues} from '../retired-api/relationships/affine-model.mjs';
export {variable,equal,atLeast,atMost} from '../retired-api/relationships/affine-model.mjs';
export const DEFAULT_AFFINE_BACKEND='wasm';
/** A serialized, reusable affine session; failed replacements retain accepted values.
 * @example const session=createAffineSession({backend:'javascript'}); await session.replace(rules); session.dispose();
 */
export const createAffineSession=({backend=DEFAULT_AFFINE_BACKEND}={})=>{
 if(!['wasm','javascript'].includes(backend))throw new TypeError('Choose wasm or javascript');
 let engine,last={},closed=false,queue=Promise.resolve();
 const failed=(reason,message)=>({ok:false,reason,message,values:{...last},backend});
 return {get values(){return {...last};},backend,
  replace:rules=>{
   let model,validationError;try{model=prepare(rules);}catch(error){validationError=error;}
   const execute=async()=>{
    if(closed)return failed('error','Session is disposed');
    if(validationError)return failed('invalid',validationError.message);
    try{
     if(!engine){const module=backend==='wasm'?await import('./wasm-reference.mjs'):await import('../retired-api/relationships/affine-javascript.mjs');engine=await module.createBackend();}
     if(closed){engine.dispose();engine=undefined;return failed('error','Session is disposed');}
     const values=engine.solve(model);validateValues(model,values);last=values;return {ok:true,values:{...last},source:model.source,backend};
    }catch(error){engine?.dispose();engine=undefined;return failed(error.code==='conflict'?'conflict':'error',error.message);}
   };
   const pending=queue.then(execute);queue=pending.then(()=>undefined,()=>undefined);return pending;
  },
  dispose:()=>{closed=true;engine?.dispose();engine=undefined;},
 };
};
/** Solve a fresh affine model. Wasm remains the compatibility default until parity is established.
 * @example await solveAffine(rules,{backend:'javascript'});
 */
export const solveAffine=async(rules,options)=>{
 let session;try{session=createAffineSession(options);return await session.replace(rules);}
 catch(error){return {ok:false,reason:'invalid',message:error.message,values:{}};}
 finally{session?.dispose();}
};
