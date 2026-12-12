const expressions=new WeakMap(),constraints=new WeakMap();
const numeric=value=>{if(typeof value!=='number'||!Number.isFinite(value)||Math.abs(value)>1e6)throw new TypeError('Use finite scalars with magnitude at most 1000000');return value;};
const read=value=>typeof value==='number'?{constant:numeric(value),terms:new Map()}:expressions.get(value)??(()=>{throw new TypeError('Expected a number or affine expression');})();
const expression=data=>{
  const api=Object.freeze({
    plus:value=>{const other=read(value),terms=new Map(data.terms);for(const [name,coefficient]of other.terms)terms.set(name,numeric((terms.get(name)??0)+coefficient));return expression({constant:numeric(data.constant+other.constant),terms});},
    times:scalar=>{numeric(scalar);return expression({constant:numeric(data.constant*scalar),terms:new Map([...data.terms].map(([name,c])=>[name,numeric(c*scalar)]))});},
  });expressions.set(api,data);return api;
};
/** Create an affine scalar. JavaScript operators are intentionally not overloaded.
 * @example const a=variable('a'); const budget=equal(a.plus(variable('b')),600);
 */
export const variable=name=>{if(typeof name!=='string'||!/^[a-z][a-z0-9_]{0,31}$/.test(name))throw new TypeError('Use a lowercase identifier up to 32 characters');return expression({constant:0,terms:new Map([[name,1]])});};
const constraint=(operator,a,b,{strength='required',weight=1}={})=>{
  if(!['required','strong','medium','weak'].includes(strength)||!Number.isFinite(weight)||weight<=0||weight>1e6)throw new TypeError('Invalid strength or weight');
  const result=Object.freeze({});constraints.set(result,{operator,a:read(a),b:read(b),strength,weight});return result;
};
export const equal=(a,b,options)=>constraint('==',a,b,options);
export const atLeast=(a,b,options)=>constraint('>=',a,b,options);
export const atMost=(a,b,options)=>constraint('<=',a,b,options);
const text=data=>[String(data.constant),...[...data.terms].map(([name,c])=>`(${c} * ${name})`)].join(' + ');
export const prepare=rules=>{
 if(!Array.isArray(rules)||!rules.length||rules.length>256)throw new TypeError('Provide 1–256 affine constraints');
 const entries=rules.map(rule=>constraints.get(rule)??(()=>{throw new TypeError('Expected an affine constraint');})());
 const names=[...new Set(entries.flatMap(r=>[...r.a.terms.keys(),...r.b.terms.keys()]))].sort();
 if(!names.length||names.length>64)throw new TypeError('Use 1–64 variables');
 const normalized=entries.map(r=>{
  const terms=new Map(r.a.terms);for(const [name,c]of r.b.terms)terms.set(name,(terms.get(name)??0)-c);
  for(const [name,c]of terms)if(c===0)terms.delete(name);
  const scale=Math.max(...[...terms.values()].map(Math.abs),0)||1;
  return {operator:r.operator,strength:r.strength,weight:r.weight,constant:(r.a.constant-r.b.constant)/scale,terms:[...terms].sort(([a],[b])=>a.localeCompare(b)).map(([name,c])=>[name,c/scale])};
 });
 const declarations=names.map(name=>`var ${name}: number;`).join(' ');
 const source=`@layout .affine explicit { ${declarations} ${entries.map(r=>`${text(r.a)} ${r.operator} ${text(r.b)}${r.strength==='required'?'':` !${r.strength}(${r.weight})`};`).join(' ')} }`;
 return {names,normalized,source,entries};
};
export const residual=(rule,values)=>{
 const value=rule.constant+rule.terms.reduce((sum,[name,c])=>sum+c*values[name],0);
 return rule.operator==='=='?Math.abs(value):rule.operator==='>='?Math.max(0,-value):Math.max(0,value);
};
export const validateValues=(model,values)=>{
 if(model.names.some(name=>!Number.isFinite(values[name])||Math.abs(values[name])>1e12))throw new Error('Solved values exceed the supported finite range');
 if(model.normalized.some(rule=>rule.strength==='required'&&residual(rule,values)>1e-7))throw new Error('Solver output violates required constraints');
};
