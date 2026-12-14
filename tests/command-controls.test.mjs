import test from 'node:test';
import assert from 'node:assert/strict';
import {createState,reduce,readValues} from '../model/core.mjs';
import {describeCommands} from '../model/commands.mjs';
import {controlSpec,canGenerate,commandFromValues,valuesFromCommand,ROWS} from '../site/command-controls.mjs';

const state=createState({kind:'layout',bounds:{width:700,height:400},objects:{a:{x:40,y:40,width:120,height:80},b:{x:300,y:200,width:100,height:90}}}).state;
const walk=(spec,visit)=>{visit(spec);for(const child of spec.children)walk(child,visit);};
const collect=(spec,tag)=>{const found=[];walk(spec,node=>{if(node.tag===tag)found.push(node);});return found;};
const describe=(s,type)=>describeCommands(s).commands.find(c=>c.type===type);

test('the edit control is a labelled form: every input has a label pointing at it, a select lists the choices and it is described by its help',()=>{
 const spec=controlSpec(describe(state,'edit'),{id:'edit'});
 assert.equal(spec.tag,'form');
 assert.equal(spec.attrs['aria-labelledby'],'edit-title');
 assert.equal(spec.attrs['aria-describedby'],'edit-help');
 const ids=new Map(collect(spec,'label').map(l=>[l.attrs.for,l.text]));
 for(const control of [...collect(spec,'input'),...collect(spec,'select')])assert.ok(ids.has(control.attrs.id),`${control.attrs.id} has a label`);
 assert.deepEqual([...ids.values()],['Value (required)','New value (required)']);
 const select=collect(spec,'select')[0];
 assert.equal(select.children.length,8);
 assert.deepEqual(select.children[0].attrs,{value:'a.x','data-current':'40','data-min':'16'});
 assert.equal(collect(spec,'input')[0].attrs.type,'number');
 assert.equal(collect(spec,'button')[0].attrs.type,'submit');
});

test('a disabled command shows why instead of inputs, and the form points at the reason',()=>{
 const spec=controlSpec(describe(state,'remove'),{id:'remove'});
 assert.equal(spec.attrs['aria-describedby'],'remove-why');
 assert.equal(collect(spec,'input').length+collect(spec,'select').length,0);
 const why=collect(spec,'p').find(p=>p.attrs.id==='remove-why');
 assert.equal(why.text,'Unavailable: There are no rules to remove.');
 assert.equal(collect(spec,'button')[0].attrs.disabled,'');
});

test('rule choices become a fieldset of checkboxes, each with its own name',()=>{
 const withRule=reduce(state,{type:'add',rules:[{type:'share',strength:'required',weight:1,name:'Left edges',expressions:[{constant:0,terms:{'a.x':1}},{constant:0,terms:{'b.x':1}}]}]}).state;
 const spec=controlSpec(describe(withRule,'disable'),{id:'pause'});
 const [group]=collect(spec,'fieldset');
 assert.equal(collect(group,'legend')[0].text,'Rules to pause (required)');
 const [box]=collect(group,'input');
 assert.deepEqual([box.attrs.type,box.attrs.value],['checkbox','r1']);
 assert.equal(collect(group,'label')[0].attrs.for,box.attrs.id);
 assert.equal(collect(group,'label')[0].text,'Left edges');
});

test('values round-trip: the control\'s data becomes a command, the command the same data, and the state shows the result',()=>{
 const edit=describe(state,'edit');
 const values={target:'a.x',value:'120'};
 const made=commandFromValues(edit,values);
 assert.deepEqual(made,{ok:true,command:{type:'edit',target:'a.x',value:120}});
 assert.deepEqual(valuesFromCommand(edit,made.command),values);
 const answer=reduce(state,made.command);
 assert.equal(answer.ok,true);
 assert.equal(readValues(answer.state).a.x,120);
 // After the edit the control would show the accepted value as the target's current one.
 const after=describeCommands(answer.state).commands.find(c=>c.type==='edit').fields[0].choices.find(c=>c.value==='a.x');
 assert.equal(after.current,120);
 // The same for a rule selection.
 const withRule=reduce(state,{type:'add',rules:[{type:'share',strength:'required',weight:1,expressions:[{constant:0,terms:{'a.x':1}},{constant:0,terms:{'b.x':1}}]}]}).state;
 const pause=describe(withRule,'disable');
 const picked=commandFromValues(pause,{ids:['r1']});
 assert.deepEqual(picked.command,{type:'disable',ids:['r1']});
 assert.deepEqual(valuesFromCommand(pause,picked.command),{ids:['r1']});
 assert.equal(reduce(withRule,picked.command).state.snapshot.rules[0].disabled,true);
});

test('missing or malformed input is reported by field, and an out-of-range number is left for the model to adjust',()=>{
 const edit=describe(state,'edit');
 const bad=commandFromValues(edit,{target:'a.x',value:''});
 assert.deepEqual(bad,{ok:false,problems:[{field:'value',message:'Enter a number: New value'}]});
 assert.equal(commandFromValues(edit,{target:'a.x',value:'abc'}).ok,false);
 
 const wide=commandFromValues(edit,{target:'a.width',value:'99999'});
 assert.equal(wide.ok,true);
 assert.equal(reduce(state,wide.command).outcome,'adjusted');
 assert.equal(canGenerate(describe(state,'edit')),true);
 for(const command of describeCommands(state).commands)assert.equal(canGenerate(command),true,command.type);
 assert.throws(()=>controlSpec({type:'x',title:'x',description:'x',availability:'available',fields:[{name:'n',label:'n',kind:'mystery'}]}),TypeError);
});

const row=(type,refs='',amount='',ratio='')=>({type,refs,amount,ratio});
const blankRows=(...rows)=>[...rows,...Array.from({length:ROWS},()=>row('')).slice(rows.length)];

test('the add control composes rules from named properties, and the core takes them',()=>{
 const add=describe(state,'add');
 const field=add.fields[0];
 assert.equal(field.kind,'rules');
 assert.deepEqual(field.choices.find(c=>c.value==='a.right').terms,{'a.x':1,'a.width':1});
 assert.deepEqual(field.choices.find(c=>c.value==='container.width').terms,{'$root.width':1});
 const values={rules:blankRows(row('share','a.y, b.y'),row('equal','b.x, a.right','24'),row('atMost','a.width','300'))};
 const made=commandFromValues(add,values);
 assert.equal(made.ok,true,JSON.stringify(made));
 assert.equal(made.command.rules.length,3);
 const answer=reduce(state,made.command);
 assert.equal(answer.ok,true,answer.message);
 const result=readValues(answer.state);
 assert.equal(result.a.y,result.b.y);
 assert.ok(Math.abs(result.b.x-(result.a.x+result.a.width+24))<1e-6);
 // left and top name the same terms as x and y, so the way back shows the first name.
 assert.deepEqual(valuesFromCommand(add,made.command),values);
 const dist=commandFromValues(add,{rules:blankRows(row('distribute','a.width, b.width','300','1, 2'))});
 assert.equal(reduce(state,dist.command).ok,true);
 assert.deepEqual(valuesFromCommand(add,dist.command).rules[0],row('distribute','a.width, b.width','300','1, 2'));
});
test('the replace and batch controls compose too',()=>{
 const withRule=reduce(state,{type:'add',rules:[{type:'share',strength:'required',weight:1,expressions:[{constant:0,terms:{'a.x':1}},{constant:0,terms:{'b.x':1}}]}]}).state;
 const replace=describe(withRule,'replace');
 const swapped=commandFromValues(replace,{ids:['r1'],rules:blankRows(row('share','a.y, b.y'))});
 assert.equal(swapped.ok,true);
 const after=reduce(withRule,swapped.command);
 assert.equal(after.ok,true,after.message);
 assert.deepEqual(after.state.snapshot.rules.map(r=>r.id),['r2']);
 const batch=describe(withRule,'batch');
 const values={commands:[{type:'edit',target:'a.x',value:'60'},{type:'disable',target:'r1',value:''},{type:'',target:'',value:''}],name:'Move and pause'};
 const made=commandFromValues(batch,values);
 assert.deepEqual(made.command,{type:'batch',commands:[{type:'edit',target:'a.x',value:60},{type:'disable',ids:['r1']}],name:'Move and pause'});
 const run=reduce(withRule,made.command);
 assert.equal(run.ok,true,run.message);
 assert.equal(readValues(run.state).a.x,60);
 assert.deepEqual(valuesFromCommand(batch,made.command),values);
 assert.equal(canGenerate(batch),true);
});
test('a composing control reports what is wrong with a row instead of guessing',()=>{
 const add=describe(state,'add');
 const unknown=commandFromValues(add,{rules:blankRows(row('share','a.top, ghost.top'))});
 assert.equal(unknown.ok,false);
 assert.match(unknown.problems[0].message,/"ghost.top" is not a property/);
 assert.equal(commandFromValues(add,{rules:blankRows()}).problems[0].message,'Fill in at least one row: Rules');
 assert.match(commandFromValues(add,{rules:blankRows(row('equal','a.width'))}).problems[0].message,/give a number/);
 assert.match(commandFromValues(add,{rules:blankRows(row('','a.width'))}).problems[0].message,/choose a kind/);
 assert.match(commandFromValues(describe(state,'batch'),{commands:[{type:'edit',target:'a.x',value:''},{type:'',target:'',value:''},{type:'',target:'',value:''}]}).problems[0].message,/new value as a number/);
});
test('every control is labelled, required fields say so, each input points at an error element that exists, and negatives are allowed a full keyboard',()=>{
 for(const command of describeCommands(state).commands){
  const spec=controlSpec(describe(state,command.type),{id:command.type});
  const ids=new Set();walk(spec,node=>{if(node.attrs?.id)ids.add(node.attrs.id);});
  const labels=new Map(collect(spec,'label').map(l=>[l.attrs.for,l.text]));
  for(const control of [...collect(spec,'input'),...collect(spec,'select')]){
   if(control.attrs.type==='checkbox')assert.ok(labels.has(control.attrs.id));
   else assert.ok(labels.has(control.attrs.id),`${command.type}: ${control.attrs.id} has a label`);
   for(const target of (control.attrs['aria-describedby']??'').split(' ').filter(Boolean))assert.ok(ids.has(target),`${command.type}: ${control.attrs.id} describes ${target}`);
   if(control.attrs['aria-invalid']!==undefined)assert.equal(control.attrs['aria-invalid'],'false');
   if(control.attrs.required!==undefined)assert.equal(control.attrs['aria-required'],'true');
  }
  for(const group of collect(spec,'fieldset'))for(const target of (group.attrs['aria-describedby']??'').split(' ').filter(Boolean))assert.ok(ids.has(target),`${command.type}: ${group.attrs.id} describes ${target}`);
 }
 const edit=controlSpec(describe(state,'edit'),{id:'edit'});
 assert.ok(collect(edit,'label').every(l=>/\(required\)$/.test(l.text)));
 const value=collect(edit,'input')[0];
 assert.equal(value.attrs.inputmode,undefined,'a value that can be negative keeps the default keyboard');
 assert.equal(value.attrs.required,'');
 const sc=createState({kind:'scalars',values:{n:1},bounds:{n:{min:0,max:5}}}).state;
 const bounded=collect(controlSpec({type:'edit',title:'x',description:'x',availability:'available',fields:[{name:'v',label:'V',kind:'number',required:true,min:0,max:5}]},{id:'b'}),'input')[0];
 assert.equal(bounded.attrs.inputmode,'decimal');
 assert.equal(bounded.attrs['aria-describedby'],'b-v-hint b-v-error');
 void sc;
});
