import test from 'node:test';
import assert from 'node:assert/strict';
import {createState,reduce,readValues} from '../model/core.mjs';
import {describeCommands} from '../model/commands.mjs';
import {controlSpec,canGenerate,commandFromValues,valuesFromCommand} from '../site/command-controls.mjs';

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
 assert.deepEqual([...ids.values()],['Value','New value']);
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
 assert.equal(collect(group,'legend')[0].text,'Rules to pause');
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
 assert.equal(canGenerate(describe(state,'add')),false);
 assert.throws(()=>controlSpec(describe(state,'batch')),TypeError);
});
