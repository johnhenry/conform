// Descriptions of the edits a state supports, and named presets composed from recipes. Pure data in, pure data out:
// nothing here knows about a DOM, a framework or a form. A host generates its controls from these descriptions.
import {createState,portableRules} from './core.mjs';
import {categoryOf,edgeTerms} from './outcome.mjs';
import {PALETTE_RANGES} from './colors.mjs';

const plain=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&Object.getPrototypeOf(value)===Object.prototype;
const failure=(reason,message,detail)=>({ok:false,outcome:'rejected',reason,category:categoryOf(reason),message,...(detail?{detail}:{})});
const NAME=/^[a-z][a-z0-9-]{0,31}$/;
const flat=(value,prefix='',out=[])=>{for(const [key,item] of Object.entries(value))typeof item==='number'?out.push([prefix+key,item]):flat(item,prefix+key+'.',out);return out;};
const words=text=>text.replace(/([a-z0-9])([A-Z])/g,'$1 $2').replaceAll('.',' ').replaceAll('_',' ').toLowerCase();

/** A short, honest label for a stored rule: its name, else its kind and the variables it touches. */
const ruleLabel=rule=>{
 if(rule.name)return rule.name;
 const keys=[...new Set(rule.expressions.flatMap(e=>Object.keys(e.terms)))].map(key=>key.replace('$root','container'));
 return `${rule.type} ${keys.slice(0,3).join(', ')}${keys.length>3?', ...':''}`.trim();
};

const targetsOf=snapshot=>{
 if(snapshot.kind==='layout'||Array.isArray(snapshot.nodes)){
  return snapshot.nodes.flatMap(node=>['x','y','width','height'].map(field=>({
   value:`${node.id}.${field}`,label:`${node.id} ${field}`,current:node[field],
   ...(field==='width'||field==='height'?{min:snapshot.minSize}:{min:snapshot.inset})
  })));
 }
 if(snapshot.kind==='palette'){
  return Object.entries(snapshot.values).flatMap(([name,color])=>Object.entries(color).map(([channel,current])=>({value:`${name}.${channel}`,label:`${name} ${channel}`,current,...PALETTE_RANGES[channel]})));
 }
 return flat(snapshot.values).map(([path,current])=>({value:path,label:words(path),current,...snapshot.bounds?.[path]}));
};

// What a rule can refer to, each with the terms it stands for, so a host can build rules from names without knowing the domain:
// a layout object has edges and centers made of its x, y, width and height, and the container has a width and a height.
const propertiesOf=snapshot=>{
 if(snapshot.kind==='layout'||Array.isArray(snapshot.nodes)){
  const own=(name,label)=>[
   ...['x','y','width','height'].map(field=>[field,{[`${name}.${field}`]:1}]),
   ['left',{[`${name}.x`]:1}],['top',{[`${name}.y`]:1}],
   ...Object.entries(edgeTerms).map(([edge,t])=>[edge,Object.fromEntries(Object.entries(t).map(([field,n])=>[`${name}.${field}`,n]))])
  ].map(([field,terms])=>({value:`${label}.${field}`,label:`${label} ${field}`,terms}));
  return [...snapshot.nodes.flatMap(node=>own(node.id,node.id)),...['width','height'].map(field=>({value:`container.${field}`,label:`container ${field}`,terms:{[`$root.${field}`]:1}}))];
 }
 return targetsOf(snapshot).map(({value,label})=>({value,label,terms:{[value]:1}}));
};
const COMMAND_CHOICES=[{value:'edit',label:'Move a value'},{value:'disable',label:'Pause rules'},{value:'enable',label:'Resume rules'},{value:'remove',label:'Remove rules'}];
const ruleChoices=(rules,pick)=>rules.filter(pick).map(rule=>({value:rule.id,label:ruleLabel(rule),...(rule.disabled?{paused:true}:{})}));
const off=reason=>({availability:'disabled',disabledReason:reason});
const on={availability:'available'};

/** Describe every command a state supports: its title, its fields (with the choices the state offers), whether it is available now and why not.
 * Everything here is read from the state without running a solver (discoverable). Whether a particular value is accepted, adjusted or refused
 * depends on the rules and needs a simulation: `validation: 'simulation'` marks those commands, and `reduce` is the simulation.
 * Pass `presets` (from definePreset) to describe them too.
 * @example const {commands}=describeCommands(state);const edit=commands.find(c=>c.type==='edit');
 */
export const describeCommands=(state,options)=>{
 if(options!==undefined&&(!plain(options)||Object.keys(options).some(key=>!['presets','solver'].includes(key))))throw new TypeError('Expected options with only presets, solver');
 const presets=options?.presets??[];
 if(!Array.isArray(presets)||presets.some(preset=>!isPreset(preset)))throw new TypeError('presets must be presets made by definePreset');
 if(!plain(state)||state.format!=='constrain-state'||!plain(state.snapshot))return failure('malformed','Expected a state created by createState',{path:'state'});
 const made=createState(state.snapshot,{solver:options?.solver});
 if(!made.ok)return {...made,detail:{...made.detail,path:'state.snapshot'}};
 const {snapshot}=state;
 const {rules}=snapshot,paused=rules.filter(rule=>rule.disabled),active=rules.filter(rule=>!rule.disabled);
 const targets=targetsOf(snapshot),properties=propertiesOf(snapshot);
 const ruleField=(name,label,pick)=>({name,label,kind:'rule-ids',required:true,multiple:true,choices:ruleChoices(rules,pick)});
 const commands=[
  {type:'edit',title:'Move a value',description:'Set one value. The rules may adjust it or refuse it.',validation:'simulation',...on,fields:[
   {name:'target',label:'Value',kind:'target',required:true,choices:targets},
   {name:'value',label:'New value',kind:'number',required:true}
  ]},
  {type:'add',title:'Add rules',description:'Install rules, all or none.',validation:'simulation',...on,fields:[{name:'rules',label:'Rules',kind:'rules',required:true,choices:properties}]},
  {type:'replace',title:'Replace rules',description:'Swap existing rules for new ones in one step.',validation:'simulation',
   ...(rules.length?on:off('There are no rules to replace.')),fields:[
    ruleField('ids','Rules to replace',()=>true),{name:'rules',label:'New rules',kind:'rules',required:true,choices:properties}
   ]},
  {type:'remove',title:'Remove rules',description:'Delete rules. Their IDs are never reused.',validation:'static',
   ...(rules.length?on:off('There are no rules to remove.')),fields:[ruleField('ids','Rules to remove',()=>true)]},
  {type:'disable',title:'Pause rules',description:'Stop applying rules without removing them.',validation:'static',
   ...(active.length?on:off(rules.length?'Every rule is already paused.':'There are no rules to pause.')),fields:[ruleField('ids','Rules to pause',rule=>!rule.disabled)]},
  {type:'enable',title:'Resume rules',description:'Apply paused rules again. They can conflict with the current values.',validation:'simulation',
   ...(paused.length?on:off(rules.length?'No rule is paused.':'There are no rules to resume.')),fields:[ruleField('ids','Rules to resume',rule=>rule.disabled)]},
  {type:'batch',title:'Run several commands',description:'Run commands in order as one step. The first failure undoes all of them.',validation:'simulation',...on,
   fields:[{name:'commands',label:'Commands',kind:'commands',required:true,choices:COMMAND_CHOICES},{name:'name',label:'Name',kind:'text',required:false}]}
 ];
 return {ok:true,commands,...(presets.length?{presets:presets.map(preset=>describePreset(snapshot,preset))}:{})};
};

// ---------------------------------------------------------------------------------------------------------------------
// Presets: a named, parameterized set of rules made from the recipes, with a stable identity in the rules it installs.

const PARAMETER_KINDS=['number','choice','target','text'];
const tagOf=(preset,instance)=>`preset:${preset}:${instance}`;
const parse=name=>{const m=typeof name==='string'?/^preset:([a-z][a-z0-9-]{0,31}):([a-z][a-z0-9-]{0,31})$/.exec(name):null;return m?{preset:m[1],instance:m[2]}:null;};
const PRESETS=new WeakSet();
const isPreset=value=>PRESETS.has(value);

/** Define a preset: an id, a title, parameters and a `build(model, params)` that returns rules (recipes included).
 * Parameters have a `name`, a `kind` (`number`, `choice`, `target` or `text`), an optional `default`, and `min`, `max`, `integer` or `choices` where they apply.
 * @example const gap=definePreset({id:'row',title:'Row',parameters:[{name:'gap',kind:'number',default:16,min:0}],build:(m,{gap})=>rightOf(m.object('b'),m.object('a'),{gap})});
 */
export const definePreset=spec=>{
 if(!plain(spec)||Object.keys(spec).some(key=>!['id','title','description','parameters','build'].includes(key)))throw new TypeError('Expected { id, title, description?, parameters?, build }');
 const {id,title,description,parameters=[],build}=spec;
 if(typeof id!=='string'||!NAME.test(id))throw new TypeError('id must be lowercase letters, digits and dashes, starting with a letter, at most 32 characters');
 if(typeof title!=='string'||!title.trim()||title.length>128)throw new TypeError('title must be a short string');
 if(description!==undefined&&(typeof description!=='string'||description.length>1000))throw new TypeError('description must be a string of at most 1000 characters');
 if(typeof build!=='function')throw new TypeError('build must be a function');
 if(!Array.isArray(parameters)||parameters.length>16)throw new TypeError('parameters must be an array of at most 16');
 const seen=new Set();
 const list=parameters.map(item=>{
  if(!plain(item)||Object.keys(item).some(key=>!['name','label','kind','default','min','max','integer','choices','required'].includes(key)))throw new TypeError('A parameter takes name, label, kind, default, min, max, integer, choices and required');
  const {name,kind,label=name}=item;
  if(typeof name!=='string'||!/^[a-z][a-zA-Z0-9]{0,31}$/.test(name)||seen.has(name))throw new TypeError('Parameter names are unique identifiers');
  seen.add(name);
  if(!PARAMETER_KINDS.includes(kind))throw new TypeError(`kind must be one of ${PARAMETER_KINDS.join(', ')}`);
  if(typeof label!=='string'||!label)throw new TypeError('label must be a string');
  if(kind==='choice'&&(!Array.isArray(item.choices)||!item.choices.length||item.choices.some(c=>!(typeof c==='string'||(plain(c)&&typeof c.value==='string')))))throw new TypeError('A choice parameter needs choices: strings or { value, label }');
  if(item.default!==undefined&&((kind==='number')!==(typeof item.default==='number')))throw new TypeError(`default of ${name} must match its kind`);
  const choices=item.choices?.map(c=>typeof c==='string'?{value:c,label:c}:{value:c.value,label:c.label??c.value});
  return Object.freeze({name,label,kind,required:item.required??item.default===undefined,...(item.default!==undefined?{default:item.default}:{}),
   ...(item.min!==undefined?{min:item.min}:{}),...(item.max!==undefined?{max:item.max}:{}),...(item.integer?{integer:true}:{}),...(choices?{choices:Object.freeze(choices)}:{})});
 });
 const preset=Object.freeze({id,title,...(description?{description}:{}),parameters:Object.freeze(list),build});
 PRESETS.add(preset);
 return preset;
};

const instancesOf=(snapshot,presetId)=>{
 const found=new Map();
 for(const rule of snapshot.rules){
  const tag=parse(rule.name);
  if(!tag||(presetId&&tag.preset!==presetId))continue;
  const key=`${tag.preset}:${tag.instance}`;
  if(!found.has(key))found.set(key,{preset:tag.preset,instance:tag.instance,ruleIds:[],paused:true});
  const item=found.get(key);
  item.ruleIds.push(rule.id);
  if(!rule.disabled)item.paused=false;
 }
 return [...found.values()];
};

/** List the preset instances installed in a state, found by the names of their rules: `{ preset, instance, ruleIds, paused }`.
 * @example listPresets(state).map(item=>item.instance)
 */
export const listPresets=state=>{
 const snapshot=state?.snapshot;
 if(!plain(state)||!plain(snapshot)||!Array.isArray(snapshot.rules))throw new TypeError('Expected a state created by createState');
 return instancesOf(snapshot,undefined);
};

const targetValues=(snapshot)=>targetsOf(snapshot).map(t=>t.value);
const objectNames=snapshot=>snapshot.kind==='layout'||Array.isArray(snapshot.nodes)?snapshot.nodes.map(n=>n.id):snapshot.kind==='palette'?Object.keys(snapshot.values):flat(snapshot.values).map(([k])=>k);

const normalize=(preset,params,snapshot)=>{
 if(params!==undefined&&!plain(params))return failure('invalid-input','params must be an object',{path:'params'});
 const given=params??{};
 for(const key of Object.keys(given))if(!preset.parameters.some(p=>p.name===key))return failure('invalid-input',`Unknown parameter ${key}`,{path:`params.${key}`});
 const out={};
 for(const p of preset.parameters){
  const raw=given[p.name]??p.default;
  const at=`params.${p.name}`;
  if(raw===undefined){if(p.required)return failure('invalid-input',`${p.label} is required`,{path:at});continue;}
  if(p.kind==='number'){
   if(typeof raw!=='number'||!Number.isFinite(raw)||Math.abs(raw)>1e6||(p.integer&&!Number.isInteger(raw)))return failure('invalid-input',`${p.label} must be ${p.integer?'an integer':'a finite number'}`,{path:at});
   if((p.min!==undefined&&raw<p.min)||(p.max!==undefined&&raw>p.max))return failure('invalid-input',`${p.label} must be ${p.min!==undefined?`at least ${p.min}`:''}${p.min!==undefined&&p.max!==undefined?' and ':''}${p.max!==undefined?`at most ${p.max}`:''}`,{path:at});
  }else if(p.kind==='choice'){
   if(!p.choices.some(c=>c.value===raw))return failure('invalid-input',`${p.label} must be one of ${p.choices.map(c=>c.value).join(', ')}`,{path:at});
  }else if(typeof raw!=='string'||!raw||raw.length>128)return failure('invalid-input',`${p.label} must be a short string`,{path:at});
  else if(p.kind==='target'&&!objectNames(snapshot).includes(raw)&&!targetValues(snapshot).includes(raw))return failure('unknown-target',`${p.label} names nothing in this state: ${JSON.stringify(raw)}`,{path:at});
  out[p.name]=raw;
 }
 return {ok:true,params:out};
};

const MODES=['apply','replace','remove','reset'];
/** Make the command that applies, replaces, removes or resets one instance of a preset. Run it with `reduce`: it is an ordinary add, replace or remove,
 * so it is atomic (a refusal changes nothing and burns no rule ID), recordable and replayable.
 * `apply` adds the instance and is refused when the instance already exists (`detail.collision`); `replace` swaps an existing instance for new parameters;
 * `reset` replaces it with the preset's defaults; `remove` deletes its rules. The rules carry the name `preset:<id>:<instance>`, which is how an instance is found again.
 * @example const {command}=presetCommand(state,row,{params:{gap:24}});const next=reduce(state,command).state;
 */
export const presetCommand=(state,preset,options={})=>{
 if(!isPreset(preset))throw new TypeError('Provide a preset made by definePreset');
 if(!plain(options)||Object.keys(options).some(key=>!['mode','instance','params','solver'].includes(key)))throw new TypeError('Expected options with only mode, instance, params, solver');
 const {mode='apply',instance=preset.id,params,solver}=options;
 if(!MODES.includes(mode))throw new TypeError(`mode must be one of ${MODES.join(', ')}`);
 if(typeof instance!=='string'||!NAME.test(instance))return failure('invalid-input','instance must be lowercase letters, digits and dashes, starting with a letter',{path:'instance'});
 const made=createState(state?.snapshot??{},{solver});
 if(!plain(state)||state.format!=='constrain-state'||!made.ok)return failure('malformed','Expected a state created by createState',{path:'state'});
 const {snapshot}=state;
 const existing=instancesOf(snapshot,preset.id).find(item=>item.instance===instance);
 if(mode==='apply'&&existing)return failure('duplicate-id',`Instance ${JSON.stringify(instance)} of ${preset.id} is already applied; replace it, reset it or pick another instance name`,{collision:true,instance,ids:existing.ruleIds});
 if(mode!=='apply'&&!existing)return failure('unknown-target',`There is no instance ${JSON.stringify(instance)} of ${preset.id}`,{instance});
 if(mode==='remove')return {ok:true,command:{type:'remove',ids:[...existing.ruleIds]},instance,preset:preset.id,replaces:[...existing.ruleIds]};
 const normalized=normalize(preset,mode==='reset'?{}:params,snapshot);
 if(!normalized.ok)return normalized;
 let built;
 try{built=portableRules(state,m=>preset.build(m,{...normalized.params}),{solver});}
 catch(error){return failure('invalid-input',`The preset could not build its rules: ${error.message}`);}
 if(!built.ok)return built;
 const name=tagOf(preset.id,instance);
 const rules=built.rules.map(rule=>({...rule,name}));
 return {ok:true,instance,preset:preset.id,params:normalized.params,...(existing?{replaces:[...existing.ruleIds]}:{}),
  command:existing?{type:'replace',ids:[...existing.ruleIds],rules}:{type:'add',rules}};
};

const freeInstance=(preset,instances)=>{
 const taken=new Set(instances.map(item=>item.instance));
 if(!taken.has(preset.id))return preset.id;
 for(let n=2;;n++){const name=`${preset.id.slice(0,32-String(n).length-1)}-${n}`;if(!taken.has(name))return name;}
};
const describePreset=(snapshot,preset)=>{
 const names=objectNames(snapshot);
 const fields=preset.parameters.map(p=>({
  name:p.name,label:p.label,kind:p.kind,required:p.required,
  ...(p.default!==undefined?{default:p.default}:{}),...(p.min!==undefined?{min:p.min}:{}),...(p.max!==undefined?{max:p.max}:{}),...(p.integer?{integer:true}:{}),
  ...(p.kind==='target'?{choices:names.map(value=>({value,label:value}))}:p.choices?{choices:p.choices.map(c=>({...c}))}:{})
 }));
 const instances=instancesOf(snapshot,preset.id);
 const none=instances.length===0;
 return {
  id:preset.id,title:preset.title,...(preset.description?{description:preset.description}:{}),fields,instances:instances.map(({instance,ruleIds,paused})=>({instance,ruleIds,paused})),
  actions:{
   // The default instance is named after the preset. When it is taken, `instance` is the next free name to apply under.
   apply:{...on,instance:freeInstance(preset,instances),...(instances.some(item=>item.instance===preset.id)?{collision:true}:{})},
   replace:none?off('Nothing is applied yet.'):on,
   reset:none?off('Nothing is applied yet.'):on,
   remove:none?off('Nothing is applied yet.'):on
  }
 };
};
