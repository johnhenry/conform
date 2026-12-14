import {categoryOf} from './outcome.mjs';
// Pure snapshot validation and migration. Nothing here builds a model or mutates its input.
const NAME=/^[a-z][a-zA-Z0-9_]{0,31}$/,RULE_ID=/^r[1-9]\d{0,14}$/;
const RESERVED=['container','constructor','prototype'];
const FIELDS=['x','y','width','height'];
const CHANNELS=['lightness','chroma','hue','alpha'];
const STRENGTHS=['required','strong','medium','weak'];
const TYPES=['share','distribute','equal','atLeast','atMost'];
const ARITY={add:2,multiply:2,divide:2,sqrt:1,abs:1,min:0,max:0,hypot:0,clamp:3};
const RULE_KEYS=['id','type','expressions','strength','weight','name','disabled','total','min','max','ratio'];

class Bad extends Error{constructor(path,message){super(message);this.path=path;}}
const bad=(path,message)=>{throw new Bad(path,message);};
const plain=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&[Object.prototype,null].includes(Object.getPrototypeOf(value));
const own=(object,key)=>Object.hasOwn(object,key);
const define=(target,key,value)=>Object.defineProperty(target,key,{value,enumerable:true,writable:true,configurable:true});

// Limits applied while copying, so untrusted input is refused before it is walked in full. Real snapshots stay far below them.
const MAX_WIDTH=1024,MAX_VALUES=200000;
const isIndex=(key,length)=>typeof key==='string'&&/^(0|[1-9]\d*)$/.test(key)&&Number(key)<length;
/** Copy plain data only. Accessors, classes, functions, cycles, sparse arrays and `undefined` are malformed. Reads descriptors, never getters. */
const detach=(value,path='snapshot',depth=0,budget={count:0})=>{
 if(++budget.count>MAX_VALUES)bad(path,'Snapshot is too large');
 if(depth>64)bad(path,'Snapshot is nested too deeply');
 if(value===null||['string','boolean'].includes(typeof value))return value;
 if(typeof value==='number'){if(!Number.isFinite(value))bad(path,'Numbers must be finite');return value;}
 if(Array.isArray(value)){
  const {length}=value;
  if(length>MAX_WIDTH)bad(path,'Array is too long');
  if(!Reflect.ownKeys(value).every(key=>key==='length'||isIndex(key,length)))bad(path,'Arrays must be dense data');
  const result=[];
  for(let i=0;i<length;i++){
   const descriptor=Object.getOwnPropertyDescriptor(value,i);
   if(!descriptor)bad(`${path}[${i}]`,'Arrays must be dense data');
   if(descriptor.get||descriptor.set)bad(`${path}[${i}]`,'Accessors are not data');
   result.push(detach(descriptor.value,`${path}[${i}]`,depth+1,budget));
  }
  return result;
 }
 if(plain(value)){
  const keys=Reflect.ownKeys(value);
  if(keys.length>MAX_WIDTH)bad(path,'Object has too many fields');
  const result={};
  for(const key of keys){
   if(typeof key==='symbol')bad(path,'Symbol keys are not data');
   const descriptor=Object.getOwnPropertyDescriptor(value,key);
   if(!descriptor.enumerable)continue;
   if(descriptor.get||descriptor.set)bad(`${path}.${key}`,'Accessors are not data');
   define(result,key,detach(descriptor.value,`${path}.${key}`,depth+1,budget));
  }
  return result;
 }
 return bad(path,'Snapshots may contain only plain JSON data');
};

const only=(object,allowed,path)=>{
 if(!plain(object))bad(path,'Expected an object');
 for(const key of Object.keys(object))if(!allowed.includes(key))bad(`${path}.${key}`,`Unknown field ${key}`);
};
const number=(value,path,{min=-1e6,max=1e6,exclusiveMin=false}={})=>{
 if(typeof value!=='number'||!Number.isFinite(value)||Math.abs(value)>1e6)bad(path,'Expected a finite number with magnitude of at most 1000000');
 if(value<min||value>max||(exclusiveMin&&value===min))bad(path,`Number is out of range ${exclusiveMin?'(>':'['}${min}, ${max}]`);
 return value;
};
// Layouts reserve `container` for the canvas; palette colors and scalar paths do not.
const validName=name=>typeof name==='string'&&NAME.test(name)&&!RESERVED.includes(name);
const validColor=name=>typeof name==='string'&&NAME.test(name)&&!['constructor','prototype'].includes(name);

const expression=(value,path,pathOk,tree)=>{
 only(value,['constant','terms','tree'],path);
 number(value.constant,`${path}.constant`);
 if(!plain(value.terms))bad(`${path}.terms`,'Expected an object of coefficients');
 for(const [key,n] of Object.entries(value.terms)){
  if(!pathOk(key))bad(`${path}.terms.${key}`,'Rule references an absent variable');
  number(n,`${path}.terms.${key}`);
 }
 if(value.tree!==undefined){tree.used=true;operation(value.tree,`${path}.tree`,pathOk,{count:0});}
};
const operation=(node,path,pathOk,budget,depth=0)=>{
 if(depth>32||++budget.count>256)bad(path,'Expression exceeds nonlinear limits');
 if(!plain(node))bad(path,'Expected an expression node');
 if(node.op===undefined)return expression(node,path,pathOk,{});
 only(node,['op','args'],path);
 if(typeof node.op!=='string'||!own(ARITY,node.op))bad(`${path}.op`,'Unknown operation');
 const {args}=node;
 if(!Array.isArray(args)||!args.length||args.length>256||(ARITY[node.op]&&args.length!==ARITY[node.op]))bad(`${path}.args`,'Invalid operation arguments');
 args.forEach((arg,i)=>operation(arg,`${path}.args[${i}]`,pathOk,budget,depth+1));
};
const rules=(list,path,pathOk,solver)=>{
 if(!Array.isArray(list)||list.length>64)bad(path,'Expected at most 64 rules');
 const seen=new Set(),tree={};
 list.forEach((rule,i)=>{
  const at=`${path}[${i}]`;
  only(rule,RULE_KEYS,at);
  if(typeof rule.id!=='string'||!RULE_ID.test(rule.id))bad(`${at}.id`,'Invalid rule ID');
  if(seen.has(rule.id))bad(`${at}.id`,'Duplicate rule ID');
  seen.add(rule.id);
  if(!TYPES.includes(rule.type))bad(`${at}.type`,'Unknown rule type');
  if(!STRENGTHS.includes(rule.strength))bad(`${at}.strength`,'Unknown strength');
  number(rule.weight,`${at}.weight`,{min:0,exclusiveMin:true});
  if(rule.name!==undefined&&(typeof rule.name!=='string'||!rule.name.trim()||rule.name.length>128))bad(`${at}.name`,'Invalid rule name');
  if(rule.disabled!==undefined&&typeof rule.disabled!=='boolean')bad(`${at}.disabled`,'Expected a boolean');
  const grouped=['share','distribute'].includes(rule.type);
  if(!Array.isArray(rule.expressions)||(grouped?rule.expressions.length<2||rule.expressions.length>16:rule.expressions.length!==2))bad(`${at}.expressions`,'Invalid number of expressions');
  rule.expressions.forEach((e,j)=>expression(e,`${at}.expressions[${j}]`,pathOk,tree));
  if(rule.type==='distribute'){
   if(rule.strength==='required')bad(`${at}.strength`,'Distribution ratios are preferences');
   if(!plain(rule.total))bad(`${at}.total`,'Distribution needs a total');
   expression(rule.total,`${at}.total`,pathOk,tree);
   const count=rule.expressions.length;
   const list=(value,label,check)=>{
    if(!Array.isArray(value)||value.length!==count)bad(`${at}.${label}`,`Expected ${count} values`);
    value.forEach((n,j)=>number(n,`${at}.${label}[${j}]`,check));
   };
   list(rule.min,'min',{min:0});
   if(rule.max!==null&&rule.max!==undefined){list(rule.max,'max',{min:0});rule.max.forEach((n,j)=>{if(n<rule.min[j])bad(`${at}.max[${j}]`,'Maximum must be at least minimum');});}
   list(rule.ratio,'ratio',{min:.01,max:100});
  }else for(const key of ['total','min','max','ratio'])if(rule[key]!==undefined)bad(`${at}.${key}`,'Only distribution rules have this field');
 });
 if(tree.used&&solver!=='nonlinear')bad(path,'Nonlinear expressions need a snapshot saved with a nonlinear solver');
};
const range=(value,path)=>{
 only(value,['min','max'],path);
 for(const key of ['min','max'])if(value[key]!==undefined)number(value[key],`${path}.${key}`);
 if(value.min!==undefined&&value.max!==undefined&&value.min>value.max)bad(path,'Minimum exceeds maximum');
};
const leaves=(value,path,output=[],prefix='')=>{
 if(!plain(value)||!Object.keys(value).length)bad(path,'Expected a nonempty object of numeric values');
 for(const [key,item] of Object.entries(value)){
  if(!NAME.test(key)||['constructor','prototype'].includes(key))bad(`${path}.${key}`,'Invalid variable name');
  const at=prefix?`${prefix}.${key}`:key;
  if(at.split('.').length>8)bad(`${path}.${key}`,'Use at most eight path segments');
  if(typeof item==='number'){number(item,`${path}.${key}`);output.push(at);}
  else leaves(item,`${path}.${key}`,output,at);
  if(output.length>128)bad(path,'Use at most 128 variables');
 }
 return output;
};
const solverOf=(snapshot,path='snapshot')=>{
 if(snapshot.solver!==undefined&&snapshot.solver!=='nonlinear')bad(`${path}.solver`,'Unknown solver');
 return snapshot.solver;
};
const bounds=(snapshot,paths,path)=>{
 if(!plain(snapshot.bounds))bad(`${path}.bounds`,'Expected bounds');
 for(const [key,limits] of Object.entries(snapshot.bounds)){
  if(!paths.includes(key))bad(`${path}.bounds.${key}`,'Bounds reference an absent variable');
  range(limits,`${path}.bounds.${key}`);
 }
};
const validateLayout=snapshot=>{
 only(snapshot,['version','kind','width','height','inset','minSize','nodes','rules'],'snapshot');
 number(snapshot.width,'snapshot.width',{min:0,max:10000,exclusiveMin:true});
 number(snapshot.height,'snapshot.height',{min:0,max:10000,exclusiveMin:true});
 number(snapshot.inset,'snapshot.inset',{min:0});
 number(snapshot.minSize,'snapshot.minSize',{min:0,exclusiveMin:true});
 if(!Array.isArray(snapshot.nodes)||snapshot.nodes.length<1||snapshot.nodes.length>16)bad('snapshot.nodes','Use 1–16 objects');
 const ids=new Set();
 snapshot.nodes.forEach((node,i)=>{
  const at=`snapshot.nodes[${i}]`;
  only(node,['id',...FIELDS],at);
  if(!validName(node.id))bad(`${at}.id`,'Invalid object name');
  if(ids.has(node.id))bad(`${at}.id`,'Duplicate object name');
  ids.add(node.id);
  for(const field of FIELDS)number(node[field],`${at}.${field}`);
 });
 rules(snapshot.rules,'snapshot.rules',key=>{
  const parts=key.split('.');
  return parts.length===2&&FIELDS.includes(parts[1])&&(parts[0]==='$root'||ids.has(parts[0]));
 });
 return {solver:null};
};
const validateScalars=snapshot=>{
 only(snapshot,['version','kind','solver','values','bounds','rules'],'snapshot');
 const solver=solverOf(snapshot),paths=leaves(snapshot.values,'snapshot.values');
 bounds(snapshot,paths,'snapshot');
 rules(snapshot.rules,'snapshot.rules',key=>paths.includes(key),solver);
 return {solver:solver??null};
};
const validatePalette=snapshot=>{
 only(snapshot,['version','kind','gamut','values','bounds','rules'],'snapshot');
 if(!['srgb','css'].includes(snapshot.gamut))bad('snapshot.gamut','Use gamut: srgb or css');
 if(!plain(snapshot.values)||!Object.keys(snapshot.values).length)bad('snapshot.values','Expected named OKLCH colors');
 const paths=[];
 for(const [name,color] of Object.entries(snapshot.values)){
  const at=`snapshot.values.${name}`;
  if(!validColor(name))bad(at,'Invalid color name');
  only(color,CHANNELS,at);
  for(const channel of CHANNELS){
   if(color[channel]===undefined)bad(`${at}.${channel}`,'Missing channel');
   number(color[channel],`${at}.${channel}`);
   paths.push(`${name}.${channel}`);
  }
  number(color.lightness,`${at}.lightness`,{min:0,max:1});number(color.chroma,`${at}.chroma`,{min:0});number(color.alpha,`${at}.alpha`,{min:0,max:1});
 }
 bounds(snapshot,paths,'snapshot');
 rules(snapshot.rules,'snapshot.rules',key=>paths.includes(key));
 return {solver:null};
};

/** Supported snapshot formats. `versions[n]` validates version n; `migrations[kind][n]` upgrades n to n+1.
 * Nothing older than the current version has ever been published, so no migration steps exist yet. */
export const formats=Object.freeze({
 layout:Object.freeze({current:2,versions:{2:validateLayout},migrations:{}}),
 scalars:Object.freeze({current:1,versions:{1:validateScalars},migrations:{}}),
 palette:Object.freeze({current:1,versions:{1:validatePalette},migrations:{}})
});

const kindOf=snapshot=>{
 if(snapshot.kind!==undefined){
  if(typeof snapshot.kind!=='string'||!['layout','scalars','palette'].includes(snapshot.kind))return {reason:'unknown-kind',message:`Unknown snapshot kind ${typeof snapshot.kind==='string'?JSON.stringify(snapshot.kind):typeof snapshot.kind}`};
  return {kind:snapshot.kind};
 }
 // Layouts saved before `kind` existed are recognised by their nodes, whatever version they declare.
 if(own(snapshot,'nodes'))return {kind:'layout'};
 return {reason:'unknown-kind',message:'Cannot tell which model produced this snapshot'};
};

/** Build the check and migrate functions over a format table. Exported for tests that inject steps. */
export const createSnapshotTools=(table=formats)=>{
 const migrate=input=>{
  let data;
  // A hostile object (a throwing Proxy trap, a revoked proxy) is malformed data, never an exception.
  try{data=detach(input);if(!plain(data))return {ok:false,reason:'malformed',message:'Expected a snapshot object',path:'snapshot'};}catch(error){
   return {ok:false,reason:'malformed',message:error instanceof Bad?error.message:'The snapshot could not be read as plain data',path:error instanceof Bad?error.path:'snapshot'};
  }
  const found=kindOf(data);
  if(!found.kind)return {ok:false,reason:found.reason,message:found.message};
  const {kind}=found,format=table[kind],version=data.version;
  if(!Number.isInteger(version)||version<1)return {ok:false,reason:'malformed',message:'Expected a positive integer version',path:'snapshot.version',kind};
  if(version>format.current)return {ok:false,reason:'future-version',message:`This ${kind} snapshot is version ${version}; this library reads up to version ${format.current}. It was saved by a newer release and is never downgraded.`,kind,version};
  if(!format.versions[version])return {ok:false,reason:'unsupported-version',message:`${kind} snapshot version ${version} is no longer supported; versions ${Object.keys(format.versions).join(', ')} are readable.`,kind,version};
  try{
   let info=format.versions[version](data);
   let current=version;
   while(current<format.current){
    const step=format.migrations[current];
    if(!step)return {ok:false,reason:'unsupported-version',message:`No migration from ${kind} version ${current}`,kind,version};
    data=detach(step(structuredClone(data)));
    current+=1;
    if(data.version!==current)bad('snapshot.version','A migration must set the next version');
    info=format.versions[current](data);
   }
   return {ok:true,kind,from:version,to:format.current,migrated:version!==format.current,snapshot:data,requires:{solver:info.solver}};
  }catch(error){
   if(error instanceof Bad)return {ok:false,reason:'malformed',message:error.message,path:error.path,kind,version};
   return {ok:false,reason:'malformed',message:'A migration step failed on this snapshot',path:'snapshot',kind,version};
  }
 };
 const check=(input,options)=>{
  const answer=migrate(input);
  if(!answer.ok)return answer;
  // Options are advice from the caller: null, a primitive or a hostile object means no solver was given.
  let solver,valid=true;
  try{solver=options?.solver;valid=solver===undefined||(solver?.kind==='nonlinear'&&typeof solver.solve==='function');}catch{valid=false;}
  const {snapshot:_,...report}=answer;
  const {kind,requires}=answer;
  if(kind==='scalars'){
   if(!valid)return {ok:false,reason:'solver-mismatch',message:'Invalid solver',kind,version:answer.from,requires};
   if(requires.solver&&!solver)return {ok:false,reason:'missing-solver',message:`This snapshot was saved with the ${requires.solver} solver. Provide it to restore.`,kind,version:answer.from,requires};
   if(!requires.solver&&solver)return {ok:false,reason:'solver-mismatch',message:'This snapshot was saved without a solver. Restore it without one.',kind,version:answer.from,requires};
  }
  return report;
 };
 // Every failure carries the shared coarse category beside its reason.
 const tag=answer=>answer.ok?answer:{...answer,category:categoryOf(answer.reason)};
 return {migrate:input=>tag(migrate(input)),check:(input,options)=>tag(check(input,options))};
};

const tools=createSnapshotTools();
/** Validate a saved model and report whether this library can read it, without building a model.
 * @example checkSnapshot(JSON.parse(text))
 */
export const checkSnapshot=(input,options)=>tools.check(input,options);
/** Upgrade a saved model to the current format without mutating the original.
 * @example const answer=migrateSnapshot(JSON.parse(text));
 */
export const migrateSnapshot=input=>tools.migrate(input);

/** Copy untrusted data into plain JSON-compatible values. Never throws: a hostile or non-data input is reported. */
export const copyData=(input,label='input')=>{
 try{return {ok:true,value:detach(input,label)};}
 catch(error){return {ok:false,message:error instanceof Bad?error.message:'The input could not be read as plain data',path:error instanceof Bad?error.path:label};}
};

/** Check rules that are about to be added to a model with this (already valid) snapshot, as the snapshot would check stored rules. Returns null or `{path,message}`. */
export const checkNewRules=(snapshot,list,label='rules')=>{
 const paths=snapshot.kind==='layout'||own(snapshot,'nodes')
  ?(key=>{const parts=key.split('.');return parts.length===2&&FIELDS.includes(parts[1])&&(parts[0]==='$root'||snapshot.nodes.some(node=>node.id===parts[0]));})
  :(()=>{const known=new Set(snapshot.kind==='palette'||snapshot.kind==='scalars'?leaves(snapshot.values,'values'):[]);return key=>known.has(key);})();
 try{
  if(!Array.isArray(list))bad(label,'Expected an array of rules');
  list.forEach((rule,i)=>{if(plain(rule)&&own(rule,'id'))bad(`${label}[${i}].id`,'Rule IDs are assigned by the core; omit id');});
  // A command's rule may carry add-time checks. They are data for the core and are never stored in the snapshot.
  list.forEach((rule,i)=>{
   if(!plain(rule)||!own(rule,'checks'))return;
   const at=`${label}[${i}].checks`;
   if(!Array.isArray(rule.checks)||!rule.checks.length||rule.checks.length>8)bad(at,'Expected 1-8 checks');
   rule.checks.forEach((item,j)=>{
    only(item,['low','high','message'],`${at}[${j}]`);
    if(typeof item.message!=='string'||!item.message||item.message.length>512)bad(`${at}[${j}].message`,'Expected a message of at most 512 characters');
    for(const side of ['low','high']){
     if(!plain(item[side])||own(item[side],'tree'))bad(`${at}[${j}].${side}`,'Expected an affine expression');
     expression(item[side],`${at}[${j}].${side}`,paths,{});
    }
   });
  });
  rules(list.map((rule,i)=>{if(!plain(rule))return rule;const {checks,...rest}=rule;void checks;return {...rest,id:`r${i+1}`};}),label,paths,snapshot.solver);
  return null;
 }catch(error){
  if(error instanceof Bad)return {path:error.path,message:error.message};
  throw error;
 }
};
