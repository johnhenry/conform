import type {Runner} from '../extensions/index.mjs';
export const awaited=async(factory:()=>Runner,capture:(runner:Runner)=>void)=>{
 using runner=factory();capture(runner);return await runner.run({});
};
export const unawaited=async(factory:()=>Runner)=>{
 using runner=factory();return runner.run({});
};
export const thrown=(factory:()=>Runner,capture:(pending:ReturnType<Runner['run']>)=>void)=>{
 using runner=factory();capture(runner.run({}));throw new Error('body failed');
};
export const returned=(factory:()=>Runner)=>{using runner=factory();return runner;};
