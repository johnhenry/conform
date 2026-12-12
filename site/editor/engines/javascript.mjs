import {fromSnapshot} from '../../../model/layout.mjs';
export const solve=async(model,edit)=>{
 const layout=fromSnapshot(model);
 if(edit){const node=model.nodes.find(n=>n.id===edit.id),keys=edit.kind==='resize'?['width','height']:['x','y'];const result=layout.edit(edit.id,Object.fromEntries(keys.map(key=>[key,node[key]])));if(!result.ok)throw Object.assign(new Error(result.message),{code:result.reason});}
 return {nodes:layout.snapshot.nodes};
};
