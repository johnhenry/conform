// Generates accessible form controls from command descriptions (describeCommands) and reads them back into commands.
// The description holds no markup; this file is the host that turns it into one. A spec is plain data (`{ tag, attrs, text, children }`),
// so the generator is testable without a DOM; `renderControl` turns a spec into elements.
const SUPPORTED=['target','number','text','choice','rule-ids'];

/** Can this description be generated as a control? Commands that compose rules or other commands need a richer editor. */
export const canGenerate=description=>description.fields.every(field=>SUPPORTED.includes(field.kind));

const el=(tag,attrs={},children=[],text)=>({tag,attrs,...(text!==undefined?{text}:{}),children:children.filter(Boolean)});
const label=(id,text,control)=>el('div',{class:'field'},[el('label',{for:id},[],text),control]);

const fieldControl=(prefix,field,{required=field.required}={})=>{
 const id=`${prefix}-${field.name}`;
 if(field.kind==='target'||field.kind==='choice'){
  return label(id,field.label,el('select',{id,name:field.name,...(required?{required:''}:{})},
   field.choices.map(choice=>el('option',{value:String(choice.value),...(choice.current!==undefined?{'data-current':String(choice.current)}:{}),...(choice.min!==undefined?{'data-min':String(choice.min)}:{}),...(choice.max!==undefined?{'data-max':String(choice.max)}:{})},[],choice.label))));
 }
 if(field.kind==='number')return label(id,field.label,el('input',{id,name:field.name,type:'number',step:field.integer?'1':'any',inputmode:'decimal',...(field.min!==undefined?{min:String(field.min)}:{}),...(field.max!==undefined?{max:String(field.max)}:{}),...(required?{required:''}:{})}));
 if(field.kind==='text')return label(id,field.label,el('input',{id,name:field.name,type:'text',...(required?{required:''}:{})}));
 // Rule IDs: a group of checkboxes, so each rule has its own accessible name and the group has one.
 return el('fieldset',{id,class:'choices'},[
  el('legend',{},[],field.label),
  ...field.choices.map((choice,index)=>el('div',{class:'check'},[
   el('input',{id:`${id}-${index}`,type:'checkbox',name:field.name,value:String(choice.value)}),
   el('label',{for:`${id}-${index}`},[],choice.label+(choice.paused?' (paused)':''))
  ]))
 ]);
};

/** The spec of a form for one command description. A disabled command renders its reason, linked to the form, and no inputs. */
export const controlSpec=(description,{id='control'}={})=>{
 if(!canGenerate(description))throw new TypeError(`${description.type} needs fields that cannot be generated as a simple control`);
 const disabled=description.availability==='disabled';
 return el('form',{id,'data-command':description.type,'aria-labelledby':`${id}-title`,'aria-describedby':disabled?`${id}-why`:`${id}-help`,novalidate:''},[
  el('h3',{id:`${id}-title`},[],description.title),
  el('p',{id:`${id}-help`},[],description.description),
  disabled?el('p',{id:`${id}-why`,role:'note'},[],`Unavailable: ${description.disabledReason}`):null,
  ...(disabled?[]:description.fields.map(field=>fieldControl(id,field))),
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

/** Read what a user entered as values by field name: a string for a field, an array of strings for rule IDs. */
export const readForm=(description,form)=>{
 const data=new FormData(form),values={};
 for(const field of description.fields)values[field.name]=field.kind==='rule-ids'?data.getAll(field.name):data.get(field.name)??'';
 return values;
};

/** Build the command a control's values describe, or say what is wrong with them. The model decides whether a command is accepted; this only checks that something was entered. */
export const commandFromValues=(description,values)=>{
 const problems=[],command={type:description.type};
 for(const field of description.fields){
  const raw=values[field.name];
  if(field.kind==='rule-ids'){
   if(!raw?.length)problems.push({field:field.name,message:`Choose at least one: ${field.label}`});else command[field.name]=[...raw];
  }else if(field.kind==='number'){
   if(raw===''||raw===undefined)problems.push({field:field.name,message:`Enter a number: ${field.label}`});
   else if(!Number.isFinite(Number(raw)))problems.push({field:field.name,message:`${field.label} must be a number`});
   else command[field.name]=Number(raw);
  }else if(raw===''||raw===undefined){if(field.required)problems.push({field:field.name,message:`${field.label} is required`});}
  else command[field.name]=raw;
 }
 return problems.length?{ok:false,problems}:{ok:true,command};
};

/** The inverse of commandFromValues: the values to put back into the control for a command. */
export const valuesFromCommand=(description,command)=>Object.fromEntries(description.fields.map(field=>{
 const value=command[field.name];
 return [field.name,field.kind==='rule-ids'?[...(value??[])]:value===undefined?'':String(value)];
}));

/** Put values into a rendered form. Returns the form. */
export const writeForm=(description,form,values)=>{
 for(const field of description.fields){
  const value=values[field.name];
  if(field.kind==='rule-ids')for(const box of form.querySelectorAll(`input[name="${field.name}"]`))box.checked=value.includes(box.value);
  else{const input=form.elements[field.name];if(input)input.value=value;}
 }
 return form;
};
