import {createSnapshotTools} from './snapshots.mjs';
import {categoryOf} from './outcome.mjs';

const tools=createSnapshotTools();
const order=(a,b)=>a<b?-1:a>b?1:0;
const idOrder=(a,b)=>Number(a.slice(1))-Number(b.slice(1));
const clone=value=>structuredClone(value);
const close=(a,b,tolerance)=>{
 if(typeof a==='number'&&typeof b==='number')return Math.abs(a-b)<=tolerance;
 if(Array.isArray(a)||Array.isArray(b))return Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((x,i)=>close(x,b[i],tolerance));
 if(a&&b&&typeof a==='object'&&typeof b==='object'){
  const keys=new Set([...Object.keys(a),...Object.keys(b)]);
  return [...keys].every(key=>key in a&&key in b&&close(a[key],b[key],tolerance));
 }
 return a===b;
};
const flat=(value,prefix='',output=new Map())=>{
 for(const [key,item] of Object.entries(value)){
  const path=prefix?`${prefix}.${key}`:key;
  if(typeof item==='number')output.set(path,item);else flat(item,path,output);
 }
 return output;
};
const valuesOf=snapshot=>{
 if(snapshot.nodes){
  const map=new Map([['container.width',snapshot.width],['container.height',snapshot.height]]);
  for(const {id,...box} of snapshot.nodes)for(const [key,n] of Object.entries(box))map.set(`${id}.${key}`,n);
  return map;
 }
 return flat(snapshot.values);
};
const settingsOf=snapshot=>snapshot.nodes?{inset:snapshot.inset,minSize:snapshot.minSize}:{solver:snapshot.solver??null,...(snapshot.gamut?{gamut:snapshot.gamut}:{})};

/** Compare two snapshots already known to be valid and of the same current version. */
export const diffValid=(before,after,tolerance=1e-9)=>{
 const a=valuesOf(before),b=valuesOf(after),values=[];
 for(const path of new Set([...a.keys(),...b.keys()])){
  const x=a.has(path)?a.get(path):null,y=b.has(path)?b.get(path):null;
  if(x===null||y===null)values.push({path,change:x===null?'added':'removed',before:x,after:y});
  else if(Math.abs(x-y)>tolerance)values.push({path,change:'changed',before:x,after:y});
 }
 values.sort((p,q)=>order(p.path,q.path));
 const boundsOf=snapshot=>new Map(Object.entries(snapshot.bounds??{}));
 const ba=boundsOf(before),bb=boundsOf(after),bounds=[];
 for(const path of new Set([...ba.keys(),...bb.keys()])){
  const x=ba.get(path)??null,y=bb.get(path)??null;
  if(!close(x,y,tolerance))bounds.push({path,before:clone(x),after:clone(y)});
 }
 bounds.sort((p,q)=>order(p.path,q.path));
 const sa=settingsOf(before),sb=settingsOf(after),settings=[];
 for(const key of new Set([...Object.keys(sa),...Object.keys(sb)])){
  const x=sa[key]??null,y=sb[key]??null;
  if(!close(x,y,tolerance))settings.push({key,before:x,after:y});
 }
 settings.sort((p,q)=>order(p.key,q.key));
 const ra=new Map(before.rules.map(r=>[r.id,r])),rb=new Map(after.rules.map(r=>[r.id,r]));
 const rules={added:[],removed:[],changed:[],enabled:[],disabled:[]};
 for(const [id,rule] of rb){
  if(!ra.has(id)){rules.added.push(clone(rule));continue;}
  const old=ra.get(id),fields=[...new Set([...Object.keys(old),...Object.keys(rule)])].filter(key=>!['id','disabled'].includes(key)&&!close(old[key]??null,rule[key]??null,tolerance)).sort(order);
  if(fields.length)rules.changed.push({id,fields,before:clone(old),after:clone(rule)});
  if(!!old.disabled!==!!rule.disabled)(rule.disabled?rules.disabled:rules.enabled).push(id);
 }
 for(const [id,rule] of ra)if(!rb.has(id))rules.removed.push(clone(rule));
 rules.added.sort((p,q)=>idOrder(p.id,q.id));rules.removed.sort((p,q)=>idOrder(p.id,q.id));
 rules.changed.sort((p,q)=>idOrder(p.id,q.id));rules.enabled.sort(idOrder);rules.disabled.sort(idOrder);
 const kind=before.nodes?'layout':before.kind;
 const empty=!values.length&&!bounds.length&&!settings.length&&Object.values(rules).every(list=>!list.length);
 return {kind,empty,paths:values.map(v=>v.path),values,bounds,settings,rules};
};

/** Compare two saved models without building them. The result is detached and ordered.
 * @example diffSnapshots(before,after).values
 */
export const diffSnapshots=(before,after,options={})=>{
 const tolerance=options?.tolerance??1e-9;
 if(typeof tolerance!=='number'||!(tolerance>=0)||!Number.isFinite(tolerance))throw new TypeError('Tolerance must be a nonnegative finite number');
 const left=tools.migrate(before),right=tools.migrate(after);
 for(const [side,answer] of [['before',left],['after',right]])if(!answer.ok)return {ok:false,reason:answer.reason,category:answer.category,message:`The ${side} snapshot cannot be compared: ${answer.message}`,...(answer.path?{path:answer.path}:{})};
 if(left.kind!==right.kind)return {ok:false,reason:'incompatible-kind',category:categoryOf('incompatible-kind'),message:`Cannot compare a ${left.kind} snapshot with a ${right.kind} snapshot`};
 return {ok:true,diff:diffValid(left.snapshot,right.snapshot,tolerance)};
};
