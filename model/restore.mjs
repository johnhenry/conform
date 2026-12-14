import {createSnapshotTools} from './snapshots.mjs';
import {categoryOf} from './outcome.mjs';
import {createLayout} from './layout.mjs';
import {createModel} from './scalars.mjs';
import {createPalette} from './colors.mjs';

const tools=createSnapshotTools();
/** Validate, migrate and restore a saved model without throwing on bad data. The live model is never touched.
 * @example const answer=restoreSnapshot(JSON.parse(text));if(answer.ok)use(answer.model);
 */
export const restoreSnapshot=(input,options)=>{
 const checked=tools.check(input,options);
 if(!checked.ok)return checked;
 const {snapshot}=tools.migrate(input);
 try{
  const factory={layout:createLayout,scalars:createModel,palette:createPalette}[checked.kind];
  const model=checked.kind==='scalars'?factory.from(snapshot,{solver:options?.solver,history:options?.history,sequence:options?.sequence}):factory.from(snapshot,{history:options?.history,sequence:options?.sequence});
  const {ok,...report}=checked;
  return {ok:true,...report,model};
 }catch(error){
  return {ok:false,reason:'restore-failed',category:categoryOf('restore-failed'),message:String(error?.message??error),kind:checked.kind,version:checked.from,requires:checked.requires};
 }
};
