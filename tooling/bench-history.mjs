// node tooling/bench-history.mjs   (set WINDOW_ALGEBRA to a window-algebra checkout to include it)
// Compares the cost of history in Constrain and Window Algebra: bundle size of the history code and of each package's entry, and time per recorded step, undo and redo.
import {gzipSync} from 'node:zlib';
import {build} from 'esbuild';   // ships with vite, a devDependency
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createModel} from '../model/index.mjs';
import {adapterFor,load} from './history-fixtures/window-algebra-adapter.mjs';

const here=path.dirname(fileURLToPath(import.meta.url));
const root=path.join(here,'..');
const bundle=async file=>{
 const out=await build({entryPoints:[file],bundle:true,minify:true,format:'esm',write:false,platform:'neutral',external:['@lume/kiwi'],logLevel:'silent'});
 const code=out.outputFiles[0].contents;
 return {minified:code.length,gzip:gzipSync(code).length};
};
const time=(fn,runs=5)=>{
 const samples=[];
 for(let i=0;i<runs;i++){const start=performance.now();fn();samples.push(performance.now()-start);}
 return samples.sort((a,b)=>a-b)[Math.floor(runs/2)];
};
const STEPS=1000;
const report={};

report.constrain={
 history:await bundle(path.join(root,'model/history.mjs')),
 entry:await bundle(path.join(root,'model/index.mjs')),
 core:await bundle(path.join(root,'model/core.mjs'))
};
const cells=n=>Object.fromEntries(Array.from({length:n},(_,i)=>['c'+i,0]));
for(const n of [4,32]){
 const edit=time(()=>{const m=createModel({values:cells(n),history:{limit:STEPS}});for(let i=1;i<=STEPS;i++)m.edit('c'+(i%n),i);});
 const m=createModel({values:cells(n),history:{limit:STEPS}});
 for(let i=1;i<=STEPS;i++)m.edit('c'+(i%n),i);
 const undo=time(()=>{for(let i=0;i<STEPS;i++)m.undo();},1);
 const redo=time(()=>{for(let i=0;i<STEPS;i++)m.redo();},1);
 const off=time(()=>{const q=createModel({values:cells(n),history:false});for(let i=1;i<=STEPS;i++)q.edit('c'+(i%n),i);});
 report.constrain['cells'+n]={editMsPerStep:+(edit/STEPS).toFixed(4),withoutHistoryMsPerStep:+(off/STEPS).toFixed(4),undoMsPerStep:+(undo/STEPS).toFixed(4),redoMsPerStep:+(redo/STEPS).toFixed(4)};
}

if(process.env.WINDOW_ALGEBRA){
 const waRoot=process.env.WINDOW_ALGEBRA;
 const wa=await load();
 report.windowAlgebra={
  history:await bundle(path.join(waRoot,'src/state/history.mjs')),
  entry:await bundle(path.join(waRoot,'src/index.mjs'))
 };
 const {createHistory,record,undo,redo}=wa;
 const states=Array.from({length:STEPS+1},(_,i)=>({i}));
 const pure=time(()=>{let h=createHistory(states[0],{limit:STEPS});for(let i=1;i<=STEPS;i++)h=record(h,states[i]);for(let i=0;i<STEPS;i++)h=undo(h);for(let i=0;i<STEPS;i++)h=redo(h);});
 report.windowAlgebra.primitives={recordUndoRedoMsPerStep:+(pure/(STEPS*3)).toFixed(5)};
 const adapter=await adapterFor();
 for(const n of [4,32]){
  const make=()=>{
   const seed=wa.createWindowManager({state:wa.createState({layout:{type:'floating'}})});
   for(let i=0;i<n;i++)seed.create({id:'c'+i,mode:'floating',placement:{x:0,y:0,width:100,height:100}});
   return wa.createWindowManager({history:{limit:STEPS},state:seed.getState()});
  };
  const edit=time(()=>{const m=make();for(let i=1;i<=STEPS;i++)m.move('c'+(i%n),{x:i});});
  const m=make();
  for(let i=1;i<=STEPS;i++)m.move('c'+(i%n),{x:i});
  const un=time(()=>{for(let i=0;i<STEPS;i++)m.undo();},1);
  const re=time(()=>{for(let i=0;i<STEPS;i++)m.redo();},1);
  report.windowAlgebra['windows'+n]={moveMsPerStep:+(edit/STEPS).toFixed(4),undoMsPerStep:+(un/STEPS).toFixed(4),redoMsPerStep:+(re/STEPS).toFixed(4)};
 }
 void adapter;
}
console.log(JSON.stringify(report,null,2));
