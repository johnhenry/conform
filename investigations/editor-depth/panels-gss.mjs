import {compile_gss,LayoutEngine} from '../../dist/wasm/gss_layout.js';
const snapshot=inputs=>JSON.stringify({inputs,root:{inline_start:0,block_start:0,inline_size:2000,block_size:1000},boxes:{},rem:16,em:16,viewport_inline_size:2000,viewport_block_size:1000});
export const sourceFor = ({ratio,selected}) => `@layout .panels explicit {
 input total: number; input target: number;
 ${[0,1,2].map(i=>`input min${i}: number; input previous${i}: number; var w${i}: number;
 w${i} >= min${i}; w${i} == previous${i} !weak(${[4,2,1][i]});`).join('\n')}
 w0 + w1 + w2 == total;
 w0 / ${ratio[0]} == w1 / ${ratio[1]} !medium;
 w1 / ${ratio[1]} == w2 / ${ratio[2]} !medium;
 ${selected==null?'':`w${selected} == target !strong;`}
}`;
/** Compile once for a ratio and selected panel; update widths through inputs.
 * @example const solver=createPanels({ratio:[2,1,1],selected:0}); solver.solve(model); solver.dispose();
 */
export const createPanels = model => {
 const source=sourceFor(model),engine=new LayoutEngine(JSON.stringify(JSON.parse(compile_gss(source)).layouts[0]));
 return {source,dispose:()=>engine.free(),solve:({total,min,previous,target=0})=>{
  const inputs={total,target};for(let i=0;i<3;i++){inputs[`min${i}`]=min[i];inputs[`previous${i}`]=previous[i];}
  try{const answer=JSON.parse(engine.solve(snapshot(inputs)));return [0,1,2].map(i=>answer.values[`w${i}`].value);}
  catch(error){let diagnostic;try{diagnostic=JSON.parse(String(error));}catch{}if(diagnostic?.code==='unsatisfiable')throw Object.assign(new Error(diagnostic.message),{code:'infeasible'});throw error;}
 }};
};
