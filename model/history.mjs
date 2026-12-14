// Shared history vocabulary: settings, step metadata and the filters that travel over it.
const DEFAULT_LIMIT=100,MAX_LIMIT=1000;

/** Validate the `history` option: omitted or `true` keeps 100 steps, `false` keeps none, `{limit}` keeps 1-1000. */
export const historySettings=history=>{
 if(history===undefined||history===true)return {on:true,limit:DEFAULT_LIMIT};
 if(history===false)return {on:false,limit:0};
 if(history&&Object.getPrototypeOf(history)===Object.prototype&&Object.keys(history).every(key=>key==='limit')&&Number.isInteger(history.limit)&&history.limit>=1&&history.limit<=MAX_LIMIT)return {on:true,limit:history.limit};
 throw new TypeError('history accepts a boolean or { limit } with an integer from 1 to '+MAX_LIMIT);
};

/** Flatten nested numeric values to `a.b.c` paths. */
export const flatPaths=(value,prefix='',output={})=>{
 for(const [key,item] of Object.entries(value))typeof item==='number'?output[prefix+key]=item:flatPaths(item,prefix+key+'.',output);
 return output;
};

const order=(a,b)=>a<b?-1:a>b?1:0;
/** Paths whose number differs, appears or disappears between two flat maps (UTF-16 order). */
export const movedPaths=(before,after,tolerance=1e-9)=>{
 const moved=[];
 for(const key of new Set([...Object.keys(before),...Object.keys(after)])){
  if(!(key in before)||!(key in after)||Math.abs(before[key]-after[key])>tolerance)moved.push(key);
 }
 return moved;
};

const CATEGORY={edit:'edit',add:'rule',remove:'rule',replace:'rule',enable:'rule',disable:'rule',toggle:'rule',clear:'rule',resize:'object',addObject:'object',deleteObject:'object',reset:'reset'};
export const categoryFor=kind=>CATEGORY[kind];
const CATEGORY_ORDER=['edit','rule','object','reset'];

/** Freeze one step: sorted unique paths and rule IDs, categories in a fixed order. */
export const makeStep=({kind,label=null,paths=[],rules=[],categories=[]})=>Object.freeze({
 kind,label,
 paths:Object.freeze([...new Set(paths)].sort(order)),
 rules:Object.freeze([...new Set(rules)].sort((a,b)=>Number(a.slice(1))-Number(b.slice(1)))),
 categories:Object.freeze(CATEGORY_ORDER.filter(c=>categories.includes(c)))
});

const KEYS=['label','kind','path','category','rule'];
/** Turn a `where` filter into a predicate over a frozen step. A function is used as is; an object matches when every key does. */
export const stepFilter=where=>{
 if(typeof where==='function')return where;
 if(where&&Object.getPrototypeOf(where)===Object.prototype&&Object.keys(where).length&&Object.keys(where).every(key=>KEYS.includes(key)&&typeof where[key]==='string')){
  return step=>
   (where.label===undefined||step.label===where.label)&&
   (where.kind===undefined||step.kind===where.kind)&&
   (where.path===undefined||step.paths.includes(where.path))&&
   (where.category===undefined||step.categories.includes(where.category))&&
   (where.rule===undefined||step.rules.includes(where.rule));
 }
 throw new TypeError('where must be a function or an object with only '+KEYS.join(', ')+' (strings)');
};
