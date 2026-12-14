// Maps the shared history fixtures onto Constrain's scalar model.
import {createModel,restoreSnapshot} from '../../model/index.mjs';
import {recordEdits,replay} from '../../model/recording.mjs';

export const name='constrain';
export const caps=['gesture','gestureCancel','where','savePoints','replay','restore','disposeGesture'];

const result=r=>({ok:r.ok,outcome:r.outcome,...(r.ok?{}:{reason:r.reason,category:r.category})});
const near=(a,b)=>Object.keys(a).every(key=>Math.abs(a[key]-b[key])<1e-6);
export const create=({cells={a:0,b:0},limit}={})=>{
 const make=()=>createModel({values:cells,history:limit===undefined?true:{limit}});
 let model=make(),recorder=recordEdits(model),open;
 const snapshots=new Map();
 return {
  run:step=>{
   switch(step.op){
    case 'set':{const r=model.edit(step.cell,step.value);return result(r);}
    case 'batch':{const r=model.transaction(m=>{for(const [cell,value] of Object.entries(step.sets))m.edit(cell,value);},step.name?{name:step.name}:undefined);return result(r);}
    case 'failedBatch':{const r=model.transaction(m=>{for(const [cell,value] of Object.entries(step.sets))m.edit(cell,value);m.edit('ghost',1);});return result(r);}
    case 'gesture':{const g=model.beginEdit(step.cell);for(const value of step.values)g.update(value);if(step.end==='cancel')g.cancel();else g.commit();return {};}
    case 'openGesture':{open=model.beginEdit(step.cell);for(const value of step.values)open.update(value);return {};}
    case 'dispose':open?.[Symbol.dispose]();return {};
    case 'undo':for(let n=0;n<(step.count??1);n++)model.undo();return {ok:true};
    case 'redo':for(let n=0;n<(step.count??1);n++)model.redo();return {ok:true};
    case 'undoWhere':model.undo({where:{path:step.cell}});return {ok:true};
    case 'save':model.markSaved();return {};
    case 'replay':{const played=replay(recorder.export());return {replayMatches:played.ok&&near(played.values,model.values)};}
    case 'snapshot':snapshots.set(step.as,model.snapshot);return {};
    case 'restore':{const r=restoreSnapshot(snapshots.get(step.from));if(r.ok){recorder.stop();model=r.model;recorder=recordEdits(model);}return result(r);}
    case 'restoreBad':return result(restoreSnapshot({nope:1}));
    default:throw new Error('Unknown op '+step.op);
   }
  },
  observe:()=>({values:model.values,canUndo:model.canUndo,canRedo:model.canRedo,undoLabel:model.undoLabel,depth:model.history.undo.length,redoDepth:model.history.redo.length,dirty:model.dirty}),
  close:()=>{recorder.stop();}
 };
};
