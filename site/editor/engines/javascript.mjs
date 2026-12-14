import {fromSnapshot} from '../../../model/layout.mjs';
export const solve=async(model,edit)=>{
 // A saved edit can deliberately override a soft preference. Only reflow
 // a non-gesture draft when its required constraints need repair.
 if(!edit){
  try{return {nodes:fromSnapshot(model,true).snapshot.nodes};}
  catch(error){if(error.code!=='conflict')throw error;}
 }
 const layout=fromSnapshot(model);
 if(edit){const node=model.nodes.find(n=>n.id===edit.id),keys=edit.kind==='resize'?['width','height']:['x','y'];const result=layout.edit(edit.id,Object.fromEntries(keys.map(key=>[key,node[key]])));if(!result.ok)throw Object.assign(new Error(result.message),{code:result.category});}
 return {nodes:layout.snapshot.nodes};
};
