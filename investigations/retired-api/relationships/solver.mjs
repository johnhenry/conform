import { MIN_SIZE, PADDING } from './model.mjs';

/** Solve offset-equality components inside intervals, with a gesture preference.
 * This is specialized application code, not a general LP solver.
 * @example solve(model, { id: 'a', kind: 'move' });
 */
const infeasible = message => Object.assign(new Error(message),{code:'infeasible'});
const solveAxis = (model, property, edit, sizes) => {
  const nodes=model.nodes;
  const links=new Map(nodes.map(n=>[n.id,[]]));
  const pins=new Map();
  const add=(a,b,delta)=>{
    links.get(a).push({id:b,delta});
    links.get(b).push({id:a,delta:-delta});
  };
  for(const rule of model.rules){
    if((property==='width'&&rule.type==='equal-width')||(property==='height'&&rule.type==='equal-height')||(property==='x'&&rule.type==='align-x')||(property==='y'&&rule.type==='align-y'))add(rule.from,rule.to,0);
    if(property==='x'&&rule.type==='right-of')add(rule.from,rule.to,sizes.get(rule.from).width+rule.amount);
    if(property==='x'&&rule.type==='pin-x'){
      if(pins.has(rule.from)&&Math.abs(pins.get(rule.from)-rule.amount)>1e-7)throw infeasible('Conflicting pins');
      pins.set(rule.from,rule.amount);
    }
  }
  const seen=new Set(),output=new Map();
  for(const first of nodes){
    if(seen.has(first.id))continue;
    const offsets=new Map([[first.id,0]]),queue=[first.id];
    for(let index=0;index<queue.length;index++){
      const id=queue[index];seen.add(id);
      for(const edge of links.get(id)){
        const value=offsets.get(id)+edge.delta;
        if(offsets.has(edge.id)){
          if(Math.abs(offsets.get(edge.id)-value)>1e-7)throw infeasible('Relationship cycle has inconsistent offsets');
        }else{offsets.set(edge.id,value);queue.push(edge.id);}
      }
    }
    let low=-Infinity,high=Infinity;
    for(const id of queue){
      const offset=offsets.get(id);
      const sizeAxis=property==='width'||property==='height';
      const extent=(property==='x'||property==='width')?model.width:model.height;
      const upper=sizeAxis?extent-2*PADDING:extent-PADDING-sizes.get(id)[property==='x'?'width':'height'];
      low=Math.max(low,(sizeAxis?MIN_SIZE:PADDING)-offset);
      high=Math.min(high,upper-offset);
      if(pins.has(id)){low=Math.max(low,pins.get(id)-offset);high=Math.min(high,pins.get(id)-offset);}
    }
    if(low>high+1e-7)throw infeasible('Connected objects cannot satisfy their bounds');
    const editing=edit&&offsets.has(edit.id)&&((edit.kind==='move'&&(property==='x'||property==='y'))||(edit.kind==='resize'&&(property==='width'||property==='height')));
    // The first model member dominates the sum of all later weak weights.
    // This is the unique weighted-L1 median used by the GSS implementation.
    const preferred=editing?nodes.find(n=>n.id===edit.id):nodes.find(n=>offsets.has(n.id));
    const origin=Math.max(low,Math.min(high,preferred[property]-offsets.get(preferred.id)));
    for(const id of queue)output.set(id,origin+offsets.get(id));
  }
  return output;
};
export const solve = (model, edit) => {
  const widths=solveAxis(model,'width',edit),heights=solveAxis(model,'height',edit);
  const sizes=new Map(model.nodes.map(n=>[n.id,{width:widths.get(n.id),height:heights.get(n.id)}]));
  const xs=solveAxis(model,'x',edit,sizes),ys=solveAxis(model,'y',edit,sizes);
  return {nodes:model.nodes.map(n=>({...n,...sizes.get(n.id),x:xs.get(n.id),y:ys.get(n.id)}))};
};
