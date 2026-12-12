import {solvePanels} from './width-solver.mjs';
/** Allocate exactly three widths using required minimums and lexicographic preferences.
 * @example const panels=shareWidth(['left','center','right'],{total:600,min:[80,80,80],preferredRatio:[2,1,1]}); panels.edit('left',400);
 */
export const shareWidth=(objects,options)=>{
  if(!Array.isArray(objects)||objects.length!==3||new Set(objects).size!==3||objects.some(id=>typeof id!=='string'||!id))throw new TypeError('shareWidth requires three unique object names');
  const ids=[...objects];let model,accepted,past=[],future=[];
  const validate=m=>{
    if(!Number.isFinite(m.total)||m.total<=0||m.total>10000||!['min','ratio','previous'].every(k=>Array.isArray(m[k])&&m[k].length===3&&m[k].every(v=>Number.isFinite(v)&&v>=0&&v<=10000))||m.ratio.some(v=>v<.01||v>100)||m.min.some(v=>v<1))throw new TypeError('Use a positive total ≤10000, minimums ≥1 and ratios between .01 and 100');
  };
  const values=()=>Object.fromEntries(ids.map((id,i)=>[id,accepted[i]]));
  const apply=(next,selected=null,target=0,record=true)=>{
    try{validate(next);if(!Number.isFinite(target))throw new TypeError('Width must be finite');const widths=solvePanels({...next,selected,target});if(record){past.push({model:structuredClone(model),accepted:[...accepted]});if(past.length>100)past.shift();future=[];}accepted=widths;model={...next,previous:[...widths]};return {ok:true,values:values()};}
    catch(error){return {ok:false,reason:error.code==='infeasible'?'conflict':'invalid',message:error.message,values:accepted?values():{}};}
  };
  const initial={total:options.total,min:structuredClone(options.min??[48,48,48]),ratio:structuredClone(options.preferredRatio??[1,1,1]),previous:[options.total/3,options.total/3,options.total/3]};
  const start=apply(initial,null,0,false);if(!start.ok)throw new TypeError(start.message);
  return {get configuration(){return structuredClone({total:model.total,min:model.min,preferredRatio:model.ratio});},get values(){return values();},get canUndo(){return past.length>0;},get canRedo(){return future.length>0;},
    edit:(id,width)=>ids.includes(id)?apply(structuredClone(model),ids.indexOf(id),width):{ok:false,reason:'invalid',message:'Unknown panel',values:values()},
    configure:options=>{if(!options||typeof options!=='object'||Object.keys(options).some(k=>!['total','min','preferredRatio'].includes(k)))return {ok:false,reason:'invalid',message:'Unknown allocation option',values:values()};return apply({...structuredClone(model),...(options.total===undefined?{}:{total:options.total}),...(options.min===undefined?{}:{min:structuredClone(options.min)}),...(options.preferredRatio===undefined?{}:{ratio:structuredClone(options.preferredRatio)})});},
    undo:()=>{if(past.length){future.push({model,accepted});({model,accepted}=past.pop());}return {ok:true,values:values()};},
    redo:()=>{if(future.length){past.push({model,accepted});({model,accepted}=future.pop());}return {ok:true,values:values()};},
  };
};
