import init, { compile_gss, LayoutEngine } from '../../../../dist/wasm/gss_layout.js';
import { MIN_SIZE, PADDING } from '../../../retired-api/relationships/model.mjs';
let initialization;
const cache=new Map();
const getEngine=source=>{
  if(cache.has(source))return cache.get(source);
  const engine=new LayoutEngine(JSON.stringify(JSON.parse(compile_gss(source)).layouts[0]));
  cache.set(source,engine);
  if(cache.size>8){const key=cache.keys().next().value;cache.get(key).free();cache.delete(key);}
  return engine;
};
const snapshot=inputs=>JSON.stringify({inputs,root:{inline_start:0,block_start:0,inline_size:1600,block_size:1000},boxes:{},rem:16,em:16,viewport_inline_size:1600,viewport_block_size:1000});
const phase = (model, edit, sizePhase, sizes) => {
  const properties=sizePhase?['width','height']:['x','y'];
  const inputs={frameWidth:model.width,frameHeight:model.height};
  let source='@layout .editor explicit {\ninput frameWidth: number; input frameHeight: number;\n';
  for(const [index,node] of model.nodes.entries()){
    for(const property of properties){
      const name=`${property}_${node.id}`,target=`target_${name}`;
      inputs[target]=node[property];
      source+=`input ${target}: number; var ${name}: number;\n`;
      const selected=edit?.id===node.id&&(sizePhase?edit.kind==='resize':edit.kind==='move');
      if(selected)source+=`${name} == ${target} !strong;\n`;
      source+=`${name} == ${target} !weak(${2**(model.nodes.length-index)});\n`;
      const extent=property==='width'||property==='x'?'frameWidth':'frameHeight';
      if(sizePhase)source+=`${name} >= ${MIN_SIZE}; ${name} <= ${extent} - ${2*PADDING};\n`;
      else{
        const sizeName=`size_${property}_${node.id}`;
        inputs[sizeName]=sizes.get(node.id)[property==='x'?'width':'height'];
        source+=`input ${sizeName}: number; ${name} >= ${PADDING}; ${name} + ${sizeName} <= ${extent} - ${PADDING};\n`;
      }
    }
  }
  for(const rule of model.rules){
    if(sizePhase&&rule.type==='equal-width')source+=`width_${rule.from} == width_${rule.to};\n`;
    if(sizePhase&&rule.type==='equal-height')source+=`height_${rule.from} == height_${rule.to};\n`;
    if(!sizePhase&&rule.type==='align-x')source+=`x_${rule.from} == x_${rule.to};\n`;
    if(!sizePhase&&rule.type==='align-y')source+=`y_${rule.from} == y_${rule.to};\n`;
    if(!sizePhase&&['right-of','pin-x'].includes(rule.type)){
      const amount=`amount_${rule.id}`;inputs[amount]=rule.amount;source+=`input ${amount}: number;\n`;
      source+=rule.type==='right-of'?`x_${rule.to} == x_${rule.from} + size_x_${rule.from} + ${amount};\n`:`x_${rule.from} == ${amount};\n`;
    }
  }
  source+='}';
  let solution;
  try{solution=JSON.parse(getEngine(source).solve(snapshot(inputs)));}
  catch(error){let diagnostic;try{diagnostic=JSON.parse(String(error));}catch{}
    if(diagnostic?.code==='unsatisfiable')throw Object.assign(new Error(diagnostic.message),{code:'infeasible'});
    throw error;
  }
  return {source,values:solution.values};
};
/** Compile two bounded affine phases; sizes are frozen before positioning.
 * @example await solve(model, { id: 'b', kind: 'resize' });
 */
export const solve = async (model,edit) => {
  await (initialization??=init());
  const dimensions=phase(model,edit,true);
  const sizes=new Map(model.nodes.map(n=>[n.id,{width:dimensions.values[`width_${n.id}`].value,height:dimensions.values[`height_${n.id}`].value}]));
  const positions=phase(model,edit,false,sizes);
  return {
    nodes:model.nodes.map(n=>({...n,...sizes.get(n.id),x:positions.values[`x_${n.id}`].value,y:positions.values[`y_${n.id}`].value})),
    source:`/* Size policy */\n${dimensions.source}\n\n/* Position policy */\n${positions.source}`,
  };
};
