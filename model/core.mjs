// The pure core: state in, command in, update result and next state out.
// Nothing here is retained between calls. Each call restores a private model from the state,
// applies the command through the same transaction as the instance API, and reads the next state back.
import {restoreSnapshot} from './restore.mjs';
import {copyData,checkNewRules} from './snapshots.mjs';
import {createLayout} from './layout.mjs';
import {createModel} from './scalars.mjs';
import {createPalette} from './colors.mjs';
import {descriptorFromRule,failedCheck} from './expressions.mjs';
import {PORTABLE,RAISE} from './internal.mjs';
import {categoryOf,codeOf} from './outcome.mjs';

const FORMAT='constrain-state',VERSION=1;
const plain=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&Object.getPrototypeOf(value)===Object.prototype;
const idNumber=id=>Number(id.slice(1));
// The solver can return -0. It is the same number, but it does not survive JSON and breaks deep equality, so states and results never contain it.
const unsigned=value=>{
 if(typeof value==='number')return value===0?0:value;
 if(Array.isArray(value))return value.map(unsigned);
 if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,unsigned(item)]));
 return value;
};

// Every failure has the shared shape { ok, outcome, reason, category, message, detail? }. What a failure knows beyond that
// (path, kind, version, index) goes in `detail`; nothing else sits at the top level except the instance's own fields.
const LEVEL=['ok','outcome','reason','category','message','detail','values','state','conflict','draft'];
const shaped=failure=>{
 const top={},extra={};
 for(const [key,value] of Object.entries(failure))(LEVEL.includes(key)?top:extra)[key]=value;
 const {requires,...rest}=extra,detail={...rest,...(requires!==undefined?{requires}:{}),...top.detail};
 return {ok:false,outcome:'rejected',reason:top.reason,category:top.category??categoryOf(top.reason),message:top.message,...(Object.keys(detail).length?{detail}:{}),...Object.fromEntries(Object.entries(top).filter(([key])=>!['ok','outcome','reason','category','message','detail'].includes(key)))};
};
const fail=(reason,message,extra={})=>shaped({reason,message,...extra});
const reject=fail;
const valuesOf=snapshot=>unsigned(snapshot.kind==='layout'||Array.isArray(snapshot.nodes)
 ?Object.fromEntries(snapshot.nodes.map(({id,...box})=>[id,box]))
 :snapshot.values);

const settingsOf=(options,allowed)=>{
 if(options===undefined)return {};
 if(!plain(options)||Object.keys(options).some(key=>!allowed.includes(key)))throw new TypeError('Expected options with only '+allowed.join(', '));
 const {solver,context,diagnose}=options;
 if(solver!==undefined&&(solver?.kind!=='nonlinear'||typeof solver.solve!=='function'))throw new TypeError('Invalid solver');
 if((context!==undefined&&typeof context!=='boolean')||(diagnose!==undefined&&typeof diagnose!=='boolean'))throw new TypeError('context and diagnose must be booleans');
 return options;
};

const construct=(data,solver)=>{
 const {kind,...rest}=data;
 const allowed={layout:['bounds','objects','inset','minSize'],scalars:['values','bounds'],palette:['colors','gamut']}[kind];
 if(!allowed)throw Object.assign(new TypeError('Use kind layout, scalars or palette, or pass a snapshot'),{problem:'unknown-kind'});
 const extra=Object.keys(rest).filter(key=>!allowed.includes(key));
 if(extra.length)throw new TypeError('Unknown field '+extra[0]);
 if(kind==='layout')return createLayout({...rest,history:false});
 if(kind==='palette')return createPalette({...rest,history:false});
 return createModel({...rest,solver,history:false});
};

/** Build a state from a snapshot (any readable version) or from construction options with a `kind`.
 * Bad data is reported, never thrown. A state is plain JSON: `{format,version,sequence,snapshot}`.
 * @example const {state}=createState({kind:'scalars',values:{width:100,height:50}});
 */
export const createState=(input,options)=>{
 const {solver}=settingsOf(options,['solver']);
 try{
  const copied=copyData(input,'input');
  if(!copied.ok)return fail('malformed',copied.message,{path:copied.path});
  const data=copied.value;
  if(!plain(data))return fail('malformed','Expected a snapshot or construction options',{path:'input'});
  let model;
  if(data.version!==undefined){
   const restored=restoreSnapshot(data,{solver,history:false});
   if(!restored.ok)return shaped(restored);
   model=restored.model;
  }else model=construct(data,solver);
  const rules=model.snapshot.rules;
  return {ok:true,state:{format:FORMAT,version:VERSION,sequence:Math.max(0,...rules.map(rule=>idNumber(rule.id))),snapshot:unsigned(model.snapshot)}};
 }catch(error){
  const reason=codeOf(error);
  return fail(reason,String(error?.message??error));
 }
};

// A state is untrusted data: read it without trusting getters, then let restoreSnapshot do the deep validation.
const open=(state,solver)=>{
 let wrapper;
 try{
  if(!plain(state))return fail('malformed','Expected a state created by createState',{path:'state'});
  const keys=Object.keys(state);
  if(keys.length!==4||['format','version','sequence','snapshot'].some(key=>!keys.includes(key))||state.format!==FORMAT)return fail('malformed','Expected a state created by createState',{path:'state'});
  const {version,sequence,snapshot}=state;
  if(!Number.isInteger(version)||version<1)return fail('malformed','Expected a positive integer state version',{path:'state.version'});
  if(version>VERSION)return fail('future-version',`This state is version ${version}; this library reads state version ${VERSION}. It is never downgraded.`,{path:'state.version',version});
  if(!Number.isInteger(sequence)||sequence<0||sequence>1e15)return fail('malformed','Expected a nonnegative integer sequence',{path:'state.sequence'});
  wrapper={sequence,snapshot};
 }catch{return fail('malformed','The state could not be read as plain data',{path:'state'});}
 const restored=restoreSnapshot(wrapper.snapshot,{solver,history:false,sequence:wrapper.sequence});
 if(!restored.ok)return shaped({...restored,path:restored.path?restored.path.replace(/^snapshot/,'state.snapshot'):'state.snapshot'});
 const highest=Math.max(0,...restored.model.rules.map(rule=>idNumber(rule.id)));
 if(highest>wrapper.sequence)return fail('malformed','A rule ID is above the state sequence',{path:'state.sequence'});
 return {ok:true,model:restored.model,sequence:wrapper.sequence};
};

const COMMANDS={
 edit:['target','value','options'],add:['rules','assign'],replace:['ids','rules','assign'],remove:['ids'],enable:['ids'],disable:['ids'],batch:['commands','name']
};
const bad=(message,path)=>({ok:false,message,path});
const leaf=(command,path,snapshot,out,depth)=>{
 if(!plain(command))return bad('Expected a command object',path);
 const allowed=COMMANDS[command.type];
 if(!allowed)return {...bad(`Unknown command type ${typeof command.type==='string'?JSON.stringify(command.type):typeof command.type}`,`${path}.type`),reason:'unknown-kind'};
 const extra=Object.keys(command).find(key=>key!=='type'&&!allowed.includes(key));
 if(extra)return bad(`Unknown field ${extra} for ${command.type}`,`${path}.${extra}`);
 switch(command.type){
  case 'batch':{
   if(depth>=8)return bad('Batches nest at most 8 deep',path);
   if(!Array.isArray(command.commands)||!command.commands.length)return bad('A batch needs at least one command',`${path}.commands`);
   if(command.name!==undefined&&(typeof command.name!=='string'||!command.name.trim()||command.name.length>128))return bad('Invalid batch name',`${path}.name`);
   for(let i=0;i<command.commands.length;i++){
    const inner=leaf(command.commands[i],`${path}.commands[${i}]`,snapshot,out,depth+1);
    if(inner)return inner;
   }
   return null;
  }
  case 'edit':{
   if(typeof command.target!=='string'||!command.target||command.target.length>128)return bad('target must be a path string',`${path}.target`);
   const {value}=command;
   if(!(typeof value==='number'||plain(value)))return bad('value must be a number or a patch object',`${path}.value`);
   if(command.options!==undefined&&!plain(command.options))return bad('options must be an object',`${path}.options`);
   break;
  }
  case 'add':case 'replace':{
   if(command.type==='replace'){const problem=idList(command.ids,path);if(problem)return problem;}
   if(!Array.isArray(command.rules)||!command.rules.length)return bad('Provide at least one rule',`${path}.rules`);
   const problem=checkNewRules(snapshot,command.rules,`${path}.rules`);
   if(problem)return bad(problem.message,problem.path);
   if(command.assign!==undefined){
    const {assign}=command;
    if(!Array.isArray(assign)||assign.length!==command.rules.length||!assign.every(id=>typeof id==='string'&&/^r[1-9]\d{0,14}$/.test(id)))return bad('assign must list one rule ID per rule',`${path}.assign`);
    if(!assign.every((id,i)=>i===0||idNumber(id)===idNumber(assign[i-1])+1))return bad('assign must list consecutive rule IDs in order',`${path}.assign`);
   }
   break;
  }
  default:{const problem=idList(command.ids,path);if(problem)return problem;}
 }
 out.push(command);
 if(out.length>256)return bad('Use at most 256 commands per batch',path);
 return null;
};
const idList=(ids,path)=>Array.isArray(ids)&&ids.length&&ids.length<=64&&ids.every(id=>typeof id==='string'&&id.length>0&&id.length<=32)?null:bad('ids must be a nonempty array of rule ID strings',`${path}.ids`);

const valueOfKey=model=>key=>model.value(key.startsWith('$root.')?'container.'+key.slice(6):key);
// Add-time checks run against the values at the moment the command applies, as the instance does. A rule's checks are data on the command.
const enforce=(model,rules)=>{
 for(const rule of rules){
  if(!rule.checks||rule.strength!=='required')continue;
  const message=failedCheck(rule.checks,valueOfKey(model));
  if(message)throw problemError('infeasible',message);
 }
};
const problemError=(code,message)=>Object.assign(new TypeError(message),{problem:code});
// Raise the model's ID counter so the rules this command adds get exactly the IDs the live model assigned.
const assignIds=(model,command,floor)=>{
 if(command.assign===undefined)return;
 const first=idNumber(command.assign[0]);
 if(first<=floor)throw problemError('invalid-input',`assign starts at ${command.assign[0]}, which is not above the highest rule ID ever issued (r${floor})`);
 model[RAISE](first-1);
};
const apply=(model,command,floor)=>{
 switch(command.type){
  case 'edit':return command.options?model.edit(command.target,command.value,command.options):model.edit(command.target,command.value);
  case 'add':enforce(model,command.rules);assignIds(model,command,floor);return model.add(...command.rules.map(rule=>descriptorFromRule(model,rule)));
  case 'replace':enforce(model,command.rules);assignIds(model,command,floor);return model.replace({ids:command.ids},...command.rules.map(rule=>descriptorFromRule(model,rule)));
  case 'remove':return model.remove({ids:command.ids});
  case 'enable':return model.enable({ids:command.ids});
  default:return model.disable({ids:command.ids});
 }
};

/** Apply one command, or an atomic batch, to a state. Returns the update result of the instance API plus `state`:
 * the next state on success, the very same state object when the outcome is `unchanged` or the command was rejected.
 * It never mutates its inputs, runs no listeners and keeps nothing between calls, so it doubles as a simulation:
 * keep the returned `state` to commit, drop it to discard.
 * @example const next=reduce(state,{type:'edit',target:'width',value:120}).state;
 */
export const reduce=(state,command,options)=>{
 const {solver,context=false,diagnose=false}=settingsOf(options,['solver','context','diagnose']);
 const opened=open(state,solver);
 if(!opened.ok)return {...opened,state};
 const {model,sequence}=opened;
 const accepted=()=>valuesOf(model.snapshot);
 const copied=copyData(command,'command');
 if(!copied.ok)return {...reject('invalid-input',copied.message,{detail:{path:copied.path}}),values:accepted(),state};
 const commands=[],problem=leaf(copied.value,'command',model.snapshot,commands,0);
 if(problem)return {...reject(problem.reason??'invalid-input',problem.message,{detail:{path:problem.path}}),values:accepted(),state};
 const created=[],isBatch=copied.value.type==='batch';
 let at=0,answer;
 const before=accepted();
 try{
  answer=model.transaction(m=>{
   for(let i=0;i<commands.length;i++){
    at=i;
    const step=apply(m,commands[i],Math.max(sequence,...created.map(idNumber)));
    if(step.handle)created.push(...step.handle.ids);
    if(!step.ok)return;
   }
  },{context,diagnose,...(isBatch&&copied.value.name!==undefined?{name:copied.value.name}:{})});
 }catch(error){
  const reason=codeOf(error);
  return {...reject(reason,String(error?.message??error),isBatch?{detail:{index:at}}:undefined),...(diagnose&&reason==='infeasible'?{conflict:null}:{}),values:before,state};
 }
 if(!answer.ok){
  const {draft,...rest}=answer;
  return {...unsigned(rest),...(draft?{draft:unsigned(draft)}:{}),...(isBatch?{detail:{...answer.detail,index:at}}:{}),state};
 }
 const last=Math.max(sequence,...created.map(idNumber));
 const next=answer.outcome==='unchanged'&&last===sequence?state:{format:FORMAT,version:VERSION,sequence:last,snapshot:unsigned(model.snapshot)};
 return {...unsigned(answer),...(created.length?{ids:created}:{}),state:next};
};

/** Turn rules built from live references (recipes included) into portable rules a command can carry.
 * `build` runs once against a scratch model restored from the state, which is discarded; nothing is installed.
 * @example const {rules}=portableRules(state,m=>alignLeft([m.object('a'),m.object('b')]));
 */
export const portableRules=(state,build,options)=>{
 const {solver}=settingsOf(options,['solver']);
 if(typeof build!=='function')throw new TypeError('Provide a function that builds rules from the model');
 const opened=open(state,solver);
 if(!opened.ok)return opened;
 try{return {ok:true,rules:unsigned(opened.model[PORTABLE]([build(opened.model)]))};}
 catch(error){return fail(codeOf(error),String(error?.message??error));}
};

/** Read the accepted values of a state without restoring it. Returns detached copies.
 * @example readValues(state).width
 */
export const readValues=state=>{
 const snapshot=state?.snapshot;
 if(!plain(state)||!plain(snapshot))throw new TypeError('Expected a state created by createState');
 const layout=snapshot.kind==='layout'||Array.isArray(snapshot.nodes);
 if(layout?!(Array.isArray(snapshot.nodes)&&snapshot.nodes.every(node=>plain(node)&&typeof node.id==='string')):!plain(snapshot.values))throw new TypeError('Expected a state created by createState: the state has no readable values (a layout needs snapshot.nodes, scalars and palettes need snapshot.values)');
 return valuesOf(snapshot);
};

const LAYOUT_FIELDS=['x','y','width','height','left','top','right','bottom','centerX','centerY'];
const flatKeys=(value,prefix='',out=[])=>{for(const [key,item] of Object.entries(value))typeof item==='number'?out.push(prefix+key):flatKeys(item,prefix+key+'.',out);return out;};
const targetKnown=(snapshot,target,patch)=>{
 if(snapshot.kind==='layout'||Array.isArray(snapshot.nodes)){
  const names=snapshot.nodes.map(node=>node.id);
  const [id,field,...rest]=target.split('.');
  return !rest.length&&names.includes(id)&&(field===undefined?patch:LAYOUT_FIELDS.includes(field));
 }
 if(snapshot.kind==='palette'){
  const [name,channel,...rest]=target.split('.');
  return !rest.length&&Object.hasOwn(snapshot.values,name)&&(channel===undefined?patch:Object.hasOwn(snapshot.values[name],channel));
 }
 return !patch&&flatKeys(snapshot.values).includes(target);
};
const COMMAND_CAN_BREAK=new Set(['edit','add','replace','enable']);

/** Check a command against a state without applying it: its shape, rule shapes, rule IDs that exist and edit targets that exist.
 * It runs no solver. `needsSimulation` says whether the command can still be refused by the model (a value that conflicts with a rule); reduce is that simulation.
 * @example const check=checkCommand(state,{type:'remove',ids:['r9']});
 */
export const checkCommand=(state,command,options)=>{
 const {solver}=settingsOf(options,['solver']);
 const opened=open(state,solver);
 if(!opened.ok)return opened;
 const {snapshot}=opened.model;
 const copied=copyData(command,'command');
 if(!copied.ok)return reject('invalid-input',copied.message,{detail:{path:copied.path}});
 const commands=[],problem=leaf(copied.value,'command',snapshot,commands,0);
 if(problem)return reject(problem.reason??'invalid-input',problem.message,{detail:{path:problem.path}});
 const adds=commands.some(c=>c.type==='add'||c.type==='replace');
 for(let i=0;i<commands.length;i++){
  const c=commands[i],at=copied.value.type==='batch'?{index:i}:{};
  if(c.type==='edit'&&!targetKnown(snapshot,c.target,typeof c.value==='object'))return reject('unknown-target',`Unknown edit target ${JSON.stringify(c.target)}`,{detail:{...at,path:'command.target'}});
  if(c.ids&&!adds)for(const id of c.ids)if(!snapshot.rules.some(rule=>rule.id===id))return reject('unknown-rule',`Unknown rule ${JSON.stringify(id)}`,{detail:{...at,path:'command.ids'}});
 }
 return {ok:true,needsSimulation:commands.some(c=>COMMAND_CAN_BREAK.has(c.type))};
};
