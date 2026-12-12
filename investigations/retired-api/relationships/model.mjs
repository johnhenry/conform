export const TYPES = {
  'align-x': 'Align left edges',
  'align-y': 'Align top edges',
  'equal-width': 'Equal widths',
  'equal-height': 'Equal heights',
  'right-of': 'Place second to the right',
  'pin-x': 'Pin horizontal position',
};
export const MIN_SIZE = 48;
export const PADDING = 16;
export const clone = value => structuredClone(value);
export const initialModel = () => ({
  version: 1, width: 760, height: 420,
  nodes: [
    { id: 'a', x: 32, y: 60, width: 140, height: 90 },
    { id: 'b', x: 196, y: 60, width: 140, height: 90 },
    { id: 'c', x: 420, y: 210, width: 140, height: 90 },
  ],
  rules: [
    { id: 'r1', type: 'right-of', from: 'a', to: 'b', amount: 24 },
    { id: 'r2', type: 'align-y', from: 'a', to: 'b', amount: 0 },
    { id: 'r3', type: 'equal-width', from: 'a', to: 'b', amount: 0 },
  ],
});
export const labelRule = rule => {
  const a=rule.from.toUpperCase(),b=rule.to?.toUpperCase();
  return ({
    'align-x': `${a} and ${b}: same left edge`,
    'align-y': `${a} and ${b}: same top edge`,
    'equal-width': `${a} and ${b}: equal width`,
    'equal-height': `${a} and ${b}: equal height`,
    'right-of': `${b} starts ${rule.amount}px after ${a}`,
    'pin-x': `${a}: left edge pinned at ${rule.amount}px`,
  })[rule.type];
};
export const validate = (model, edit) => {
  const finite=n=>typeof n==='number'&&Number.isFinite(n)&&Math.abs(n)<=10000;
  if(model?.version!==1||!finite(model.width)||!finite(model.height)||model.width<96||model.height<96||model.width>1600||model.height>1000)throw new Error('Invalid canvas dimensions');
  if(!Array.isArray(model.nodes)||!model.nodes.length||model.nodes.length>8||!Array.isArray(model.rules)||model.rules.length>16)throw new Error('Use 1–8 objects and at most 16 relationships');
  const ids=new Set();
  for(const node of model.nodes){
    if(!/^[a-z][a-z0-9]{0,15}$/.test(node.id)||ids.has(node.id)||!['x','y','width','height'].every(p=>finite(node[p])))throw new Error('Invalid object');
    ids.add(node.id);
  }
  const rules=new Set();
  for(const rule of model.rules){
    if(!/^[a-z][a-z0-9]{0,15}$/.test(rule.id)||rules.has(rule.id)||!Object.hasOwn(TYPES,rule.type)||!ids.has(rule.from)||!finite(rule.amount)||rule.amount<0||rule.amount>1600||(rule.type!=='pin-x'&&(!ids.has(rule.to)||rule.from===rule.to)))throw new Error('Invalid relationship');
    rules.add(rule.id);
  }
  if(edit&&(!ids.has(edit.id)||!['move','resize'].includes(edit.kind)))throw new Error('Invalid gesture');
};
/** Independently check the accepted geometry, shared by both implementations.
 * @example verify(model, result.nodes);
 */
export const verify = (model, nodes) => {
  const near=(a,b)=>Math.abs(a-b)<0.02;
  if(nodes.length!==model.nodes.length)throw new Error('Object membership changed');
  const byId=new Map(nodes.map(n=>[n.id,n]));
  if(byId.size!==nodes.length)throw new Error('Duplicate output object');
  for(const input of model.nodes){const n=byId.get(input.id);
    if(!n||!['x','y','width','height'].every(p=>Number.isFinite(n[p]))||n.width<MIN_SIZE-0.02||n.height<MIN_SIZE-0.02||n.x<PADDING-0.02||n.y<PADDING-0.02||n.x+n.width>model.width-PADDING+0.02||n.y+n.height>model.height-PADDING+0.02)throw new Error('Output violates canvas bounds or minimum size');
  }
  for(const r of model.rules){const a=byId.get(r.from),b=byId.get(r.to);let valid;
    if(r.type==='align-x')valid=near(a.x,b.x);
    if(r.type==='align-y')valid=near(a.y,b.y);
    if(r.type==='equal-width')valid=near(a.width,b.width);
    if(r.type==='equal-height')valid=near(a.height,b.height);
    if(r.type==='right-of')valid=near(b.x,a.x+a.width+r.amount);
    if(r.type==='pin-x')valid=near(a.x,r.amount);
    if(!valid)throw new Error(`Output violates ${r.id}`);
  }
};
export const acceptedModel = (model,nodes) => ({...clone(model),nodes:clone(nodes)});
export const sameGeometry = (a,b) => a.length===b.length&&a.every(n=>{
  const other=b.find(o=>o.id===n.id);
  return other&&['x','y','width','height'].every(p=>Math.abs(n[p]-other[p])<0.02);
});
