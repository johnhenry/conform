// Generates accessible form controls from command descriptions (describeCommands) and reads them back into commands.
// The description holds no markup; this file is the host that turns it into one. A spec is plain data (`{ tag, attrs, text, children }`),
// so the generator is testable without a DOM; `renderControl` turns a spec into elements.
//
// Fields whose values are single things (a target, a number, text, a choice, rule IDs) are one input each. The two that compose other things
// are fixed sets of labelled rows, so they work without scripting: `rules` is a few rows of (kind of rule, properties, amount, ratios) and
// `commands` is a few rows of (kind of command, target or rule IDs, value). Blank rows are ignored. The model decides whether the result is accepted.
const SUPPORTED=['target','number','text','choice','rule-ids','rules','commands'];
/** How many rows a composing field offers. */
export const ROWS=3;
const RULE_KINDS=[['share','Share equal values'],['equal','Equal, with an offset'],['atLeast','At least'],['atMost','At most'],['distribute','Distribute a total']];
const COMMAND_KINDS=[['edit','Move a value'],['disable','Pause rules'],['enable','Resume rules'],['remove','Remove rules']];

/** Can this description be generated as a control? Every command the library describes can. */
export const canGenerate=description=>description.fields.every(field=>SUPPORTED.includes(field.kind));

const el=(tag,attrs={},children=[],text)=>({tag,attrs,...(text!==undefined?{text}:{}),children:children.filter(Boolean)});
// A field: its label (marked when required), the control, a hint and a place for an error. The control points at the hint and the error, and
// says whether it is invalid; `showProblems` fills the error and flips that state.
const field=(id,text,required,control,hint)=>el('div',{class:'field'},[
 el('label',{for:id},[],required?`${text} (required)`:text),
 control,
 hint?el('p',{id:`${id}-hint`,class:'hint'},[],hint):null,
 el('p',{id:`${id}-error`,class:'error',role:'alert',hidden:''})
]);
const described=(id,hint)=>({'aria-describedby':hint?`${id}-hint ${id}-error`:`${id}-error`,'aria-invalid':'false'});
// Numbers that can be negative keep the default keyboard: the decimal and numeric ones on phones have no minus sign.
const numberAttrs=item=>({type:'number',step:item.integer?'1':'any',...(item.min!==undefined&&item.min>=0?{inputmode:item.integer?'numeric':'decimal'}:{}),...(item.min!==undefined?{min:String(item.min)}:{}),...(item.max!==undefined?{max:String(item.max)}:{})});
const rangeHint=item=>item.min!==undefined&&item.max!==undefined?`From ${item.min} to ${item.max}.`:item.min!==undefined?`At least ${item.min}.`:item.max!==undefined?`At most ${item.max}.`:undefined;
const required=attrs=>({...attrs,required:'','aria-required':'true'});

const rowSet=(prefix,fieldItem,rows)=>{
 const id=`${prefix}-${fieldItem.name}`;
 return el('fieldset',{id,class:'composer','aria-describedby':`${id}-hint ${id}-error`,'aria-invalid':'false'},[
  el('legend',{},[],fieldItem.required?`${fieldItem.label} (required)`:fieldItem.label),
  el('p',{id:`${id}-hint`,class:'hint'},[],fieldItem.kind==='rules'
   ?`Fill in the rows you need and leave the others blank. Properties are written as a.width, b.right or container.height, separated by commas. ${fieldItem.choices.length} properties are available.`
   :'Fill in the rows you need and leave the others blank. The commands run in order, as one step.'),
  el('p',{id:`${id}-error`,class:'error',role:'alert',hidden:''}),
  ...Array.from({length:ROWS},(_,i)=>el('div',{class:'row',role:'group','aria-label':`${fieldItem.kind==='rules'?'Rule':'Command'} ${i+1}`},rows(`${id}-${i}`,i+1)))
 ]);
};
const rulesRows=(rowId,n)=>[
 field(`${rowId}-type`,`Rule ${n}: kind`,false,el('select',{id:`${rowId}-type`,name:`${rowId}-type`},[el('option',{value:''},[],'None'),...RULE_KINDS.map(([value,label])=>el('option',{value},[],label))])),
 field(`${rowId}-refs`,`Rule ${n}: properties`,false,el('input',{id:`${rowId}-refs`,name:`${rowId}-refs`,type:'text',spellcheck:'false',autocomplete:'off',...described(`${rowId}-refs`,true)}),'For example a.width, b.width'),
 field(`${rowId}-amount`,`Rule ${n}: offset, constant or total`,false,el('input',{id:`${rowId}-amount`,name:`${rowId}-amount`,type:'number',step:'any',...described(`${rowId}-amount`,false)})),
 field(`${rowId}-ratio`,`Rule ${n}: ratios (distribute only)`,false,el('input',{id:`${rowId}-ratio`,name:`${rowId}-ratio`,type:'text',spellcheck:'false',autocomplete:'off',...described(`${rowId}-ratio`,true)}),'For example 1, 2')
];
const commandRows=(rowId,n)=>[
 field(`${rowId}-type`,`Command ${n}: kind`,false,el('select',{id:`${rowId}-type`,name:`${rowId}-type`},[el('option',{value:''},[],'None'),...COMMAND_KINDS.map(([value,label])=>el('option',{value},[],label))])),
 field(`${rowId}-target`,`Command ${n}: value to move, or rule IDs`,false,el('input',{id:`${rowId}-target`,name:`${rowId}-target`,type:'text',spellcheck:'false',autocomplete:'off',...described(`${rowId}-target`,true)}),'A value such as a.x to move, or rule IDs such as r1, r2'),
 field(`${rowId}-value`,`Command ${n}: new value (to move)`,false,el('input',{id:`${rowId}-value`,name:`${rowId}-value`,type:'number',step:'any',...described(`${rowId}-value`,false)}))
];

const fieldControl=(prefix,item)=>{
 const id=`${prefix}-${item.name}`,need=item.required;
 if(item.kind==='target'||item.kind==='choice'){
  return field(id,item.label,need,el('select',{id,name:item.name,...(need?required({}):{}),...described(id,false)},
   item.choices.map(choice=>el('option',{value:String(choice.value),...(choice.current!==undefined?{'data-current':String(choice.current)}:{}),...(choice.min!==undefined?{'data-min':String(choice.min)}:{}),...(choice.max!==undefined?{'data-max':String(choice.max)}:{})},[],choice.label))));
 }
 if(item.kind==='number'){
  const hint=rangeHint(item);
  return field(id,item.label,need,el('input',{id,name:item.name,...numberAttrs(item),...(need?required({}):{}),...described(id,hint)}),hint);
 }
 if(item.kind==='text')return field(id,item.label,need,el('input',{id,name:item.name,type:'text',...(need?required({}):{}),...described(id,false)}));
 if(item.kind==='rules'||item.kind==='commands')return rowSet(prefix,item,item.kind==='rules'?rulesRows:commandRows);
 // Rule IDs: a group of checkboxes, so each rule has its own accessible name and the group has one.
 return el('fieldset',{id,class:'choices','aria-describedby':`${id}-error`,'aria-invalid':'false'},[
  el('legend',{},[],need?`${item.label} (required)`:item.label),
  el('p',{id:`${id}-error`,class:'error',role:'alert',hidden:''}),
  ...item.choices.map((choice,index)=>el('div',{class:'check'},[
   el('input',{id:`${id}-${index}`,type:'checkbox',name:item.name,value:String(choice.value)}),
   el('label',{for:`${id}-${index}`},[],choice.label+(choice.paused?' (paused)':''))
  ]))
 ]);
};

/** The spec of a form for one command description. A disabled command renders its reason, linked to the form, and no inputs. */
export const controlSpec=(description,{id='control'}={})=>{
 if(!canGenerate(description))throw new TypeError(`${description.type} needs fields that cannot be generated as a control`);
 const disabled=description.availability==='disabled';
 return el('form',{id,'data-command':description.type,'aria-labelledby':`${id}-title`,'aria-describedby':disabled?`${id}-why`:`${id}-help`,novalidate:''},[
  el('h3',{id:`${id}-title`},[],description.title),
  el('p',{id:`${id}-help`},[],description.description),
  disabled?el('p',{id:`${id}-why`,role:'note'},[],`Unavailable: ${description.disabledReason}`):null,
  ...(disabled?[]:description.fields.map(item=>fieldControl(id,item))),
  el('button',{type:'submit',...(disabled?{disabled:'',}:{})},[],description.title)
 ]);
};

/** Turn a spec into DOM elements in `document`. */
export const renderControl=(document,spec)=>{
 const node=document.createElement(spec.tag);
 for(const [name,value] of Object.entries(spec.attrs))node.setAttribute(name,value);
 if(spec.text!==undefined)node.textContent=spec.text;
 for(const child of spec.children)node.append(renderControl(document,child));
 return node;
};

const ROW_FIELDS={rules:['type','refs','amount','ratio'],commands:['type','target','value']};
/** Read what a user entered as values by field name: a string for a field, an array of strings for rule IDs, an array of rows for a composing field. */
export const readForm=(description,form)=>{
 const data=new FormData(form),values={};
 for(const item of description.fields){
  if(item.kind==='rule-ids')values[item.name]=data.getAll(item.name);
  else if(item.kind==='rules'||item.kind==='commands'){
   const base=`${form.id}-${item.name}`;
   values[item.name]=Array.from({length:ROWS},(_,i)=>Object.fromEntries(ROW_FIELDS[item.kind].map(key=>[key,String(data.get(`${base}-${i}-${key}`)??'')])));
  }else values[item.name]=data.get(item.name)??'';
 }
 return values;
};

const list=text=>text.split(',').map(part=>part.trim()).filter(Boolean);
const empty=row=>Object.values(row).every(value=>String(value).trim()==='');
const KNOWN=new Set(RULE_KINDS.map(([kind])=>kind));
// A rule as the core takes it, from one row. Properties are looked up in the description's own list, so the control knows nothing about geometry.
const ruleFromRow=(row,choices,at)=>{
 const problem=message=>({problem:{field:at,message}});
 if(!KNOWN.has(row.type))return problem(`${at}: choose a kind of rule`);
 const byName=new Map(choices.map(choice=>[choice.value,choice]));
 const refs=list(row.refs),terms=[];
 for(const ref of refs){const known=byName.get(ref);if(!known)return problem(`${at}: ${JSON.stringify(ref)} is not a property of this design`);terms.push(known.terms);}
 const amount=row.amount.trim()===''?undefined:Number(row.amount);
 if(amount!==undefined&&!Number.isFinite(amount))return problem(`${at}: the amount must be a number`);
 const expression=(t,constant=0)=>({constant,terms:{...t}});
 if(row.type==='share'){
  if(terms.length<2)return problem(`${at}: share needs at least two properties`);
  return {rule:{type:'share',strength:'required',weight:1,expressions:terms.map(t=>expression(t))}};
 }
 if(row.type==='distribute'){
  const ratio=row.ratio.trim()===''?terms.map(()=>1):list(row.ratio).map(Number);
  if(terms.length<2)return problem(`${at}: distribute needs at least two properties`);
  if(amount===undefined)return problem(`${at}: distribute needs a total`);
  if(ratio.length!==terms.length||ratio.some(n=>!Number.isFinite(n)||n<=0))return problem(`${at}: give one positive ratio for each property`);
  return {rule:{type:'distribute',min:terms.map(()=>0),max:null,ratio,strength:'medium',weight:1,expressions:terms.map(t=>expression(t)),total:expression({},amount)}};
 }
 // equal, at least, at most: one property against a number, or against a second property plus an offset.
 if(terms.length===1){
  if(amount===undefined)return problem(`${at}: give a number to compare ${refs[0]} with`);
  return {rule:{type:row.type,strength:'required',weight:1,expressions:[expression(terms[0]),expression({},amount)]}};
 }
 if(terms.length===2)return {rule:{type:row.type,strength:'required',weight:1,expressions:[expression(terms[0]),expression(terms[1],amount??0)]}};
 return problem(`${at}: use one property and a number, or two properties and an offset`);
};
const commandFromRow=(row,at)=>{
 const problem=message=>({problem:{field:at,message}});
 const kind=row.type;
 if(!COMMAND_KINDS.some(([value])=>value===kind))return problem(`${at}: choose a kind of command`);
 if(kind==='edit'){
  if(!row.target.trim())return problem(`${at}: name the value to move`);
  if(row.value.trim()===''||!Number.isFinite(Number(row.value)))return problem(`${at}: enter the new value as a number`);
  return {command:{type:'edit',target:row.target.trim(),value:Number(row.value)}};
 }
 const ids=list(row.target);
 return ids.length?{command:{type:kind,ids}}:problem(`${at}: list the rule IDs`);
};

/** Build the command a control's values describe, or say what is wrong with them. The model decides whether a command is accepted; this only checks that something was entered. */
export const commandFromValues=(description,values)=>{
 const problems=[],command={type:description.type};
 for(const item of description.fields){
  const raw=values[item.name];
  if(item.kind==='rule-ids'){
   if(!raw?.length)problems.push({field:item.name,message:`Choose at least one: ${item.label}`});else command[item.name]=[...raw];
  }else if(item.kind==='rules'||item.kind==='commands'){
   const made=[];
   (raw??[]).forEach((row,i)=>{
    if(empty(row))return;
    const label=`${item.kind==='rules'?'Rule':'Command'} ${i+1}`;
    const built=item.kind==='rules'?ruleFromRow(row,item.choices,label):commandFromRow(row,label);
    if(built.problem)problems.push({...built.problem,field:item.name,row:i});else made.push(built.rule??built.command);
   });
   if(!made.length&&!problems.length)problems.push({field:item.name,message:`Fill in at least one row: ${item.label}`});
   else if(made.length)command[item.name]=made;
  }else if(item.kind==='number'){
   if(raw===''||raw===undefined)problems.push({field:item.name,message:`Enter a number: ${item.label}`});
   else if(!Number.isFinite(Number(raw)))problems.push({field:item.name,message:`${item.label} must be a number`});
   else command[item.name]=Number(raw);
  }else if(raw===''||raw===undefined){if(item.required)problems.push({field:item.name,message:`${item.label} is required`});}
  else command[item.name]=raw;
 }
 return problems.length?{ok:false,problems}:{ok:true,command};
};

// The inverse of ruleFromRow for the rules the control makes: the properties whose terms match each expression.
const nameOfTerms=(choices,terms)=>choices.find(choice=>JSON.stringify(choice.terms)===JSON.stringify(terms))?.value;
const rowFromRule=(rule,choices)=>{
 const names=rule.expressions.map(e=>nameOfTerms(choices,e.terms));
 const none={type:'',refs:'',amount:'',ratio:''};
 if(rule.type==='share')return names.every(Boolean)?{...none,type:'share',refs:names.join(', ')}:none;
 if(rule.type==='distribute')return names.every(Boolean)?{...none,type:'distribute',refs:names.join(', '),amount:String(rule.total?.constant??''),ratio:rule.ratio.join(', ')}:none;
 const [a,b]=rule.expressions;
 if(!names[0])return none;
 if(!Object.keys(b.terms).length)return {...none,type:rule.type,refs:names[0],amount:String(b.constant)};
 return names[1]?{...none,type:rule.type,refs:`${names[0]}, ${names[1]}`,amount:b.constant||a.constant?String(b.constant-a.constant):''}:none;
};
const rowFromCommand=command=>command.type==='edit'
 ?{type:'edit',target:command.target,value:String(command.value)}
 :{type:command.type,target:(command.ids??[]).join(', '),value:''};
const blank=kind=>Object.fromEntries(ROW_FIELDS[kind].map(key=>[key,'']));

/** The inverse of commandFromValues: the values to put back into the control for a command. */
export const valuesFromCommand=(description,command)=>Object.fromEntries(description.fields.map(item=>{
 const value=command[item.name];
 if(item.kind==='rule-ids')return [item.name,[...(value??[])]];
 if(item.kind==='rules'||item.kind==='commands'){
  const rows=(value??[]).map(entry=>item.kind==='rules'?rowFromRule(entry,item.choices):rowFromCommand(entry)).slice(0,ROWS);
  while(rows.length<ROWS)rows.push(blank(item.kind));
  return [item.name,rows];
 }
 return [item.name,value===undefined?'':String(value)];
}));

/** Put values into a rendered form. Returns the form. */
export const writeForm=(description,form,values)=>{
 for(const item of description.fields){
  const value=values[item.name];
  if(item.kind==='rule-ids')for(const box of form.querySelectorAll(`input[name="${item.name}"]`))box.checked=value.includes(box.value);
  else if(item.kind==='rules'||item.kind==='commands'){
   value.forEach((row,i)=>{for(const [key,text] of Object.entries(row)){const input=form.elements[`${form.id}-${item.name}-${i}-${key}`];if(input)input.value=text;}});
  }else{const input=form.elements[item.name];if(input)input.value=value;}
 }
 return form;
};

/** Show what is wrong, field by field: each failing control is marked invalid and its error text is filled and shown, and the first is focused.
 * Pass no problems to clear every mark. The error elements are the ones the spec already points at with aria-describedby. */
export const showProblems=(description,form,problems=[])=>{
 for(const node of form.querySelectorAll('[aria-invalid]'))node.setAttribute('aria-invalid','false');
 for(const node of form.querySelectorAll('.error')){node.hidden=true;node.textContent='';}
 let first;
 for(const problem of problems){
  const base=`${form.id}-${problem.field}`;
  const control=form.querySelector(`#${CSS.escape(base)}`)??form.elements[problem.field];
  const id=control?.id??base;
  const error=form.querySelector(`#${CSS.escape(id)}-error`);
  if(control)control.setAttribute('aria-invalid','true');
  if(error){error.hidden=false;error.textContent=error.textContent?`${error.textContent} ${problem.message}`:problem.message;}
  first??=control;
 }
 void description;
 first?.focus?.();
 return form;
};
