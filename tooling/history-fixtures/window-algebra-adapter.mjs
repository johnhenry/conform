// Maps the shared history fixtures onto Window Algebra's manager: a cell is the x offset of a floating window.
// Window Algebra is not a dependency of this repository. Point WINDOW_ALGEBRA at a checkout (its `src/index.mjs`) to run this adapter:
//   WINDOW_ALGEBRA=~/Projects/@johnhenry/window-algebra node tooling/history-fixtures/run.mjs --compare
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import path from 'node:path';

export const name='windowAlgebra';
const result=r=>({ok:r.ok,outcome:r.outcome,...(r.ok?{}:{reason:r.reason,category:r.category})});
export const caps=['gesture','where','replay','restore','disposeModel'];

export const load=async(root=process.env.WINDOW_ALGEBRA)=>{
 if(!root)throw new Error('Set WINDOW_ALGEBRA to a checkout of window-algebra');
 return import(pathToFileURL(path.join(root,'src/index.mjs')).href);
};

export const adapterFor=async(root)=>{
 const wa=await load(root);
 const {createWindowManager,createState,replay}=wa;
 return {
  name,caps,
  create:({cells={a:0,b:0},limit}={})=>{
   // Windows are created in a manager whose history is then dropped, so every fixture starts with no steps.
   const seed=createWindowManager({state:createState({layout:{type:'floating'}})});
   for(const id of Object.keys(cells))seed.create({id,mode:'floating',placement:{x:cells[id],y:0,width:100,height:100}});
   const wm=createWindowManager({history:limit===undefined?true:{limit},state:seed.getState()});
   const snapshots=new Map();
   const xs=()=>Object.fromEntries(Object.keys(cells).map(id=>[id,wm.getState().windows[id].placement.x]));
   // Depth is probed by walking history and walking back. A disposed manager cannot be walked, so its last known depth is reported.
   let frozen;
   const walk=(back,forth,can)=>{
    let n=0;
    while(can()&&n<10000){const before=wm.getState();back();if(wm.getState()===before)break;n++;}
    for(let i=0;i<n;i++)forth();
    return n;
   };
   const depth=()=>frozen?.depth??walk(()=>wm.undo(),()=>wm.redo(),()=>wm.canUndo);
   const redoDepth=()=>frozen?.redoDepth??walk(()=>wm.redo(),()=>wm.undo(),()=>wm.canRedo);
   return {
    run:step=>{
     switch(step.op){
      case 'set':{const r=wm.move(step.cell,{x:step.value});return result(r);}
      case 'batch':{const r=wm.transaction(m=>{for(const [cell,value] of Object.entries(step.sets))m.move(cell,{x:value});},step.name?{name:step.name}:undefined);return result(r);}
      case 'failedBatch':{const r=wm.transaction(m=>{for(const [cell,value] of Object.entries(step.sets))m.move(cell,{x:value});m.move('ghost',{x:1});});return result(r);}
      case 'gesture':{const token={};for(const value of step.values)wm.move(step.cell,{x:value,y:0},{gesture:token});return {};}
      case 'undo':for(let n=0;n<(step.count??1);n++)wm.undo();return {ok:true};
      case 'redo':for(let n=0;n<(step.count??1);n++)wm.redo();return {ok:true};
      case 'undoWhere':wm.undo({where:commands=>commands.some(command=>command.id===step.cell)});return {ok:true};
      case 'replay':{let matches=true;try{assert.deepEqual(replay(wm.origin,wm.log),wm.getState());}catch{matches=false;}return {replayMatches:matches};}
      case 'snapshot':snapshots.set(step.as,wm.snapshot());return {};
      case 'restore':{const r=wm.restoreState(snapshots.get(step.from));return result(r);}
      case 'restoreBad':return result(wm.restoreState('{ nope'));
      case 'dispose':frozen={depth:depth(),redoDepth:redoDepth()};wm.dispose();return {};
      default:throw new Error('Unknown op '+step.op);
     }
    },
    observe:()=>({values:xs(),canUndo:wm.canUndo,canRedo:wm.canRedo,undoLabel:wm.undoLabel,depth:depth(),redoDepth:redoDepth()}),
    close:()=>{if(!wm.closed)wm.dispose();}
   };
  }
 };
};
