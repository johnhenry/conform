// Pointer-move cost of a group of linked windows (the Window Algebra adapter): one gesture of 40 moves, then one of 40 resizes,
// through a real window manager with the link policies. Run it where Window Algebra is installed: `npm run bench:windows`.
import {cpus} from 'node:os';
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
import {floatingWindows} from '../extensions/window-algebra.mjs';
import {clearSolveCache,solveCount} from '../extensions/window-algebra-solve.mjs';
import {MAX_COMPONENT} from '../extensions/window-algebra-links.mjs';

const WA=await import('@johnhenry/window-algebra').catch(error=>{
 if(!process.env.WINDOW_ALGEBRA)throw error;
 return import(pathToFileURL(join(process.env.WINDOW_ALGEBRA,'src/index.mjs')).href);
});
console.log(process.version,process.platform,process.arch,cpus()[0].model,`cap ${MAX_COMPONENT}`);
const stat=times=>{times.sort((a,b)=>a-b);const at=q=>times[Math.min(times.length-1,Math.ceil(times.length*q)-1)].toFixed(1);return `median ${at(.5)} / p90 ${at(.9)} / max ${at(1)} ms`;};
const sizes=[2,3,4,5,MAX_COMPONENT,8].filter((n,i,all)=>all.indexOf(n)===i&&n>=2);
for(const n of sizes){
 const floating=floatingWindows({stage:{width:4000,height:1000}});
 const wm=WA.createWindowManager({policies:floating.policies,extensionData:floating.extensionData,history:true});
 const ids=Array.from({length:n},(_,i)=>'w'+i);
 ids.forEach((id,i)=>wm.create({id,mode:'floating',placement:{x:i*110,y:50,width:100,height:100}}));
 const connection=floating.connect(wm);
 const added=connection.add({id:'A',members:ids,gap:5});
 if(!added.ok){console.log(`${n} windows: ${added.reason} (${added.message})`);continue;}
 const moves=[],resizes=[];
 const origin={...wm.getState().windows.w0.placement};
 const gesture=(id,type)=>({type,id,gesture:id,intent:{id,kind:type==='window/move'?'move':'resize',...(type==='window/move'?{}:{edge:'se',logical:{inline:'end',block:'end'}}),origin,source:'mouse',direction:'ltr'}});
 for(let i=1;i<=40;i+=1){
  clearSolveCache();
  const start=performance.now();
  wm.dispatch({...gesture('m','window/move'),id:'w0',x:origin.x+i,y:origin.y+i,intent:{...gesture('m','window/move').intent,phase:i===1?'start':'update'}});
  moves.push(performance.now()-start);
 }
 wm.dispatch({...gesture('m','window/move'),id:'w0',x:origin.x,y:origin.y,intent:{...gesture('m','window/move').intent,phase:'commit'}});
 const base={...wm.getState().windows.w0.placement};
 const solves=solveCount();
 for(let i=1;i<=40;i+=1){
  clearSolveCache();
  const start=performance.now();
  wm.dispatch({...gesture('r','window/resize'),id:'w0',x:base.x,y:base.y,width:base.width+i,height:base.height+i,intent:{...gesture('r','window/resize').intent,origin:base,phase:i===1?'start':'update'}});
  resizes.push(performance.now()-start);
 }
 console.log(`${String(n).padStart(2)} windows: move ${stat(moves)} | resize ${stat(resizes)} | ${((solveCount()-solves)/40).toFixed(1)} solves per move`);
}
