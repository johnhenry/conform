/** Deterministic, fixed-orientation shelf heuristic. Failure is not proof of infeasibility.
 * @example planShelves({width:500,height:300,items:[{id:'a',width:100,height:80}]})
 */
export const planShelves = ({ width, height, items, gap = 16, padding = 16, revision = 0 }) => {
  const started = performance.now();
  const finish = (status, placements = [], message = '') => ({ revision, status, placements, elapsedMs: performance.now() - started, message });
  if (![width,height,gap,padding].every(Number.isFinite) || width<=0 || height<=0 || gap<0 || padding<0 || !Array.isArray(items) || items.length>64) return finish('invalid-model', [], 'Expected finite dimensions and at most 64 items.');
  const ids = new Set();
  for (const item of items) {
    if (!/^[a-z][a-z0-9]*$/.test(item.id) || ids.has(item.id) || !Number.isFinite(item.width) || !Number.isFinite(item.height) || item.width<=0 || item.height<=0) return finish('invalid-model', [], 'Items need unique identifiers and positive finite sizes.');
    ids.add(item.id);
  }
  const sorted = [...items].sort((a,b) => b.height-a.height || a.id.localeCompare(b.id));
  const placements = [];
  let x=padding, y=padding, rowHeight=0;
  for (const item of sorted) {
    if (x+item.width>width-padding && x>padding) { x=padding; y+=rowHeight+gap; rowHeight=0; }
    if (x+item.width>width-padding || y+item.height>height-padding) return finish('unknown', [], 'The shelf heuristic found no fit. Another arrangement may exist.');
    placements.push({ ...item, x, y });
    x+=item.width+gap; rowHeight=Math.max(rowHeight,item.height);
  }
  return finish('feasible', placements, 'Feasible shelf arrangement; optimality is not claimed.');
};

/** Validate candidate geometry before converting it to required linear choices.
 * @example separationRules(candidate.placements, 16)
 */
export const separationRules = (placements, gap = 16) => {
  const rules=[];
  for(let i=0;i<placements.length;i++) for(let j=i+1;j<placements.length;j++) {
    const a=placements[i],b=placements[j];
    if(a.x+a.width+gap<=b.x+.001) rules.push(`${b.id}.left >= ${a.id}.right + ${gap}px;`);
    else if(b.x+b.width+gap<=a.x+.001) rules.push(`${a.id}.left >= ${b.id}.right + ${gap}px;`);
    else if(a.y+a.height+gap<=b.y+.001) rules.push(`${b.id}.top >= ${a.id}.bottom + ${gap}px;`);
    else if(b.y+b.height+gap<=a.y+.001) rules.push(`${a.id}.top >= ${b.id}.bottom + ${gap}px;`);
    else throw new Error('Candidate rectangles overlap or violate the gap.');
  }
  return rules;
};
