import test from 'node:test';
import assert from 'node:assert/strict';
import {createState,reduce,checkCommand} from '../model/core.mjs';
import {describeCommands,definePreset,presetCommand,listPresets} from '../model/commands.mjs';
import {recordEdits,replay} from '../model/recording.mjs';
import {createLayout} from '../model/index.mjs';
import {alignBottom,rightOf,inside} from '../model/recipes.mjs';

const options={bounds:{width:700,height:400},objects:{a:{x:40,y:40,width:120,height:80},b:{x:300,y:200,width:100,height:90},c:{x:500,y:100,width:80,height:60}}};
const layoutState=()=>createState({kind:'layout',...options}).state;
const row=definePreset({
 id:'row',title:'Row',description:'Put one object after another.',
 parameters:[
  {name:'item',kind:'target',label:'Object'},{name:'anchor',kind:'target',label:'After'},
  {name:'gap',kind:'number',label:'Gap',default:16,min:0,max:200},
  {name:'align',kind:'choice',choices:['top','bottom'],default:'top'}
 ],
 build:(m,{item,anchor,gap,align})=>[rightOf(m.object(item),m.object(anchor),{gap}),...(align==='bottom'?[alignBottom([m.object(item),m.object(anchor)])]:[])]
});
const by=(list,type)=>list.find(c=>c.type===type);

test('commands are described from the state: titles, fields, choices and availability, with no solver run',()=>{
 const state=layoutState();
 const {ok,commands}=describeCommands(state);
 assert.equal(ok,true);
 assert.deepEqual(commands.map(c=>c.type),['edit','add','replace','remove','disable','enable','batch']);
 const edit=by(commands,'edit');
 assert.equal(edit.validation,'simulation');
 assert.equal(edit.availability,'available');
 const target=edit.fields.find(f=>f.name==='target');
 assert.equal(target.kind,'target');
 assert.equal(target.choices.length,12);
 assert.deepEqual(target.choices[0],{value:'a.x',label:'a x',current:40,min:16});
 assert.equal(target.choices[2].min,48);
 // Nothing to remove, pause or resume yet, and each says why.
 for(const type of ['replace','remove','disable','enable'])assert.deepEqual([by(commands,type).availability,typeof by(commands,type).disabledReason],['disabled','string'],type);
 assert.equal(by(commands,'remove').validation,'static');
 assert.equal(by(commands,'add').availability,'available');
 const rules=reduce(state,{type:'add',rules:[{type:'share',strength:'required',weight:1,name:'Left edges',expressions:[{constant:0,terms:{'a.x':1}},{constant:0,terms:{'b.x':1}}]}]}).state;
 const next=describeCommands(rules).commands;
 assert.equal(by(next,'remove').availability,'available');
 assert.deepEqual(by(next,'remove').fields[0].choices,[{value:'r1',label:'Left edges'}]);
 assert.equal(by(next,'enable').availability,'disabled');
 assert.equal(by(next,'disable').availability,'available');
 const paused=reduce(rules,{type:'disable',ids:['r1']}).state;
 const p=describeCommands(paused).commands;
 assert.equal(by(p,'disable').availability,'disabled');
 assert.equal(by(p,'disable').disabledReason,'Every rule is already paused.');
 assert.deepEqual(by(p,'enable').fields[0].choices,[{value:'r1',label:'Left edges',paused:true}]);
});

test('scalars and palettes describe their own targets, bounds and ranges',()=>{
 const scalars=createState({kind:'scalars',values:{start:0,span:{width:10}},bounds:{start:{min:0,max:5}}}).state;
 const t=by(describeCommands(scalars).commands,'edit').fields[0].choices;
 assert.deepEqual(t,[{value:'start',label:'start',current:0,min:0,max:5},{value:'span.width',label:'span width',current:10}]);
 const palette=createState({kind:'palette',colors:{brand:{lightness:.6,chroma:.1,hue:30}}}).state;
 const c=by(describeCommands(palette).commands,'edit').fields[0].choices;
 assert.deepEqual(c.find(x=>x.value==='brand.lightness'),{value:'brand.lightness',label:'brand lightness',current:.6,min:0,max:1});
});

test('unreadable states and bad options are reported or refused',()=>{
 for(const bad of [null,{},{format:'constrain-state',version:1,sequence:0,snapshot:{}}])assert.equal(describeCommands(bad).ok,false);
 assert.throws(()=>describeCommands(layoutState(),{nope:1}),TypeError);
 assert.throws(()=>describeCommands(layoutState(),{presets:[{}]}),TypeError);
});

test('checkCommand separates what a state can tell from what needs a simulation',()=>{
 const state=layoutState();
 assert.deepEqual(checkCommand(state,{type:'edit',target:'a.width',value:90}),{ok:true,needsSimulation:true});
 assert.deepEqual(checkCommand(state,{type:'edit',target:'a',value:{x:3}}),{ok:true,needsSimulation:true});
 // The value 9999 is plausible on its face: only reduce can say the container refuses or adjusts it.
 assert.equal(checkCommand(state,{type:'edit',target:'a.width',value:9999}).ok,true);
 assert.equal(reduce(state,{type:'edit',target:'a.width',value:9999}).outcome,'adjusted');
 const missing=checkCommand(state,{type:'edit',target:'ghost.x',value:1});
 assert.deepEqual([missing.ok,missing.reason,missing.category],[false,'unknown-target','missing']);
 // The reason is whatever reduce says: checkCommand is reduce run as a simulation.
 assert.equal(checkCommand(state,{type:'edit',target:'a.nope',value:1}).reason,reduce(state,{type:'edit',target:'a.nope',value:1}).reason);
 assert.equal(checkCommand(state,{type:'remove',ids:['r1']}).reason,'unknown-rule');
 assert.equal(checkCommand(state,{type:'bogus'}).reason,'unknown-kind');
 assert.equal(checkCommand(state,{type:'edit',target:'a.x',value:1,extra:1}).reason,'invalid-input');
 assert.equal(checkCommand({...state,version:9},{type:'edit',target:'a.x',value:1}).reason,'future-version');
 const batch=checkCommand(state,{type:'batch',commands:[{type:'edit',target:'a.x',value:1},{type:'edit',target:'zz.x',value:1}]});
 assert.equal(batch.detail.index,1);
 const withRule=reduce(state,{type:'add',rules:[{type:'share',strength:'required',weight:1,expressions:[{constant:0,terms:{'a.x':1}},{constant:0,terms:{'b.x':1}}]}]}).state;
 assert.deepEqual(checkCommand(withRule,{type:'remove',ids:['r1']}),{ok:true,needsSimulation:false});
 assert.deepEqual(checkCommand(withRule,{type:'disable',ids:['r1']}),{ok:true,needsSimulation:false});
 assert.deepEqual(checkCommand(withRule,{type:'enable',ids:['r1']}),{ok:true,needsSimulation:true});
});

test('a preset applies, replaces, resets and removes as ordinary commands, found again by the name of its rules',()=>{
 let state=layoutState();
 const apply=presetCommand(state,row,{instance:'main',params:{item:'b',anchor:'a',gap:30}});
 assert.equal(apply.ok,true);
 assert.equal(apply.command.type,'add');
 assert.equal(apply.command.rules.length,1);
 assert.ok(apply.command.rules.every(r=>r.name==='preset:row:main'));
 assert.deepEqual(apply.params,{item:'b',anchor:'a',gap:30,align:'top'});
 let result=reduce(state,apply.command);
 assert.equal(result.ok,true);
 state=result.state;
 const gap0=()=>{const n=id=>state.snapshot.nodes.find(x=>x.id===id);return n('b').x-(n('a').x+n('a').width);};
 assert.equal(gap0(),30);
 assert.deepEqual(listPresets(state),[{preset:'row',instance:'main',ruleIds:['r1'],paused:false}]);
 // The control description shows the instance and what each action may do.
 const description=describeCommands(state,{presets:[row]}).presets[0];
 assert.deepEqual(description.instances,[{instance:'main',ruleIds:['r1'],paused:false}]);
 assert.equal(description.actions.remove.availability,'available');
 assert.deepEqual(description.fields.find(f=>f.name==='item').choices.map(c=>c.value),['a','b','c']);
 assert.deepEqual(description.fields.find(f=>f.name==='gap'),{name:'gap',label:'Gap',kind:'number',required:false,default:16,min:0,max:200});
 // Applying the same instance again is a collision, reported and harmless.
 const clash=presetCommand(state,row,{instance:'main',params:{item:'c',anchor:'b'}});
 assert.deepEqual([clash.ok,clash.reason,clash.category,clash.detail.collision],[false,'duplicate-id','conflict',true]);
 assert.deepEqual(clash.detail.ids,['r1']);
 // Another instance of the same preset, and another preset's instance with the same name, do not collide.
 const other=presetCommand(state,row,{instance:'second',params:{item:'c',anchor:'b'}});
 state=reduce(state,other.command).state;
 assert.deepEqual(listPresets(state).map(i=>i.instance),['main','second']);
 // Replace swaps one instance for new parameters in one step; IDs are new, never reused.
 const swap=presetCommand(state,row,{mode:'replace',instance:'main',params:{item:'b',anchor:'a',gap:50}});
 assert.deepEqual([swap.command.type,swap.command.ids,swap.replaces],['replace',['r1'],['r1']]);
 state=reduce(state,swap.command).state;
 const gap=()=>{const n=id=>state.snapshot.nodes.find(x=>x.id===id);return n('b').x-(n('a').x+n('a').width);};
 assert.equal(gap(),50);
 assert.deepEqual(listPresets(state).find(i=>i.instance==='main').ruleIds,['r3']);
 // Reset returns an instance to the defaults.
 const reset=presetCommand(state,row,{mode:'reset',instance:'main'});
 assert.equal(reset.ok,false);                                         // item and anchor have no defaults
 assert.equal(reset.reason,'invalid-input');
 // Remove deletes exactly that instance.
 const gone=presetCommand(state,row,{mode:'remove',instance:'main'});
 state=reduce(state,gone.command).state;
 assert.deepEqual(listPresets(state).map(i=>i.instance),['second']);
 assert.equal(presetCommand(state,row,{mode:'remove',instance:'main'}).reason,'unknown-target');
 assert.equal(presetCommand(state,row,{mode:'replace',instance:'main'}).reason,'unknown-target');
});

test('reset applies the defaults of every parameter',()=>{
 const fixed=definePreset({id:'fixed',title:'Fixed',parameters:[{name:'gap',kind:'number',default:10}],build:(m,{gap})=>rightOf(m.object('b'),m.object('a'),{gap})});
 let state=layoutState();
 state=reduce(state,presetCommand(state,fixed,{params:{gap:90}}).command).state;
 const apart=()=>{const n=id=>state.snapshot.nodes.find(x=>x.id===id);return n('b').x-(n('a').x+n('a').width);};
 assert.equal(apart(),90);
 const reset=presetCommand(state,fixed,{mode:'reset'});
 assert.equal(reset.ok,true);
 assert.deepEqual(reset.params,{gap:10});
 state=reduce(state,reset.command).state;
 assert.equal(apart(),10);
});

test('a preset that cannot hold rolls back: nothing changes and no rule ID is burned',()=>{
 let state=layoutState();
 const wide=definePreset({id:'wide',title:'Wide',parameters:[{name:'gap',kind:'number',default:10}],build:(m,{gap})=>rightOf(m.object('b'),m.object('a'),{gap})});
 state=reduce(state,presetCommand(state,wide,{params:{gap:20}}).command).state;
 const before=JSON.stringify(state);
 // A gap that pushes b out of the container conflicts with the container.
 const bad=reduce(state,presetCommand(state,wide,{mode:'replace',params:{gap:5000}}).command);
 assert.equal(bad.ok,false);
 assert.equal(bad.category,'conflict');
 assert.equal(JSON.stringify(state),before);
 assert.equal(bad.state,state);
 // The old instance is intact and the next rule still gets the next ID.
 assert.deepEqual(listPresets(state)[0].ruleIds,['r1']);
 const again=reduce(state,presetCommand(state,wide,{mode:'replace',params:{gap:40}}).command);
 assert.deepEqual(again.ids,['r2']);
 // An add refused by the model burns nothing either.
 const refused=reduce(layoutState(),presetCommand(layoutState(),wide,{params:{gap:5000}}).command);
 assert.equal(refused.ok,false);
 assert.equal(refused.state.sequence,0);
});

test('preset parameters are validated before anything is built',()=>{
 const state=layoutState();
 const reasons=params=>{const r=presetCommand(state,row,{params});return [r.ok,r.reason,r.detail?.path];};
 assert.deepEqual(reasons({item:'b',anchor:'a',gap:-1}),[false,'invalid-input','params.gap']);
 assert.deepEqual(reasons({item:'b',anchor:'a',gap:'x'}),[false,'invalid-input','params.gap']);
 assert.deepEqual(reasons({item:'b',anchor:'a',align:'middle'}),[false,'invalid-input','params.align']);
 assert.deepEqual(reasons({item:'b',anchor:'zz'}),[false,'unknown-target','params.anchor']);
 assert.deepEqual(reasons({item:'b'}),[false,'invalid-input','params.anchor']);
 assert.deepEqual(reasons({item:'b',anchor:'a',bogus:1}),[false,'invalid-input','params.bogus']);
 assert.equal(presetCommand(state,row,{instance:'Bad Name',params:{item:'b',anchor:'a'}}).reason,'invalid-input');
 assert.equal(presetCommand({},row).reason,'malformed');
 assert.throws(()=>presetCommand(state,{}),TypeError);
 assert.throws(()=>presetCommand(state,row,{mode:'nope'}),TypeError);
 const exploding=definePreset({id:'boom',title:'Boom',build:()=>{throw new Error('no');}});
 assert.equal(presetCommand(state,exploding).reason,'invalid-input');
});

test('definePreset validates its definition and returns a frozen preset',()=>{
 assert.ok(Object.isFrozen(row)&&Object.isFrozen(row.parameters));
 for(const bad of [null,{},{id:'X',title:'t',build(){}},{id:'ok',title:'',build(){}},{id:'ok',title:'t'},{id:'ok',title:'t',build(){},parameters:[{name:'a',kind:'nope'}]},{id:'ok',title:'t',build(){},parameters:[{name:'a',kind:'number'},{name:'a',kind:'number'}]},{id:'ok',title:'t',build(){},parameters:[{name:'a',kind:'choice'}]},{id:'ok',title:'t',build(){},extra:1}])
  assert.throws(()=>definePreset(bad),TypeError);
});

test('a preset command is an ordinary command: recording it replays exactly',()=>{
 const live=createLayout({...options});
 const recorder=recordEdits(live);
 const state=layoutState();
 const {command}=presetCommand(state,row,{instance:'main',params:{item:'b',anchor:'a',gap:30}});
 // The live model installs the same rules; the recording keeps them as data.
 live.add(rightOf(live.object('b'),live.object('a'),{gap:30,name:'preset:row:main'}));
 const played=replay(recorder.export());
 assert.equal(played.ok,true);
 assert.deepEqual(listPresets(played.state),[{preset:'row',instance:'main',ruleIds:['r1'],paused:false}]);
 assert.equal(command.rules.length,1);
});

test('presets built from recipes that carry checks refuse in the core as on the instance',()=>{
 const snug=definePreset({id:'snug',title:'Snug',parameters:[{name:'inset',kind:'number',default:8}],build:(m,{inset})=>inside(m.object('a'),m.container,{inset:{top:0,left:0,bottom:0,right:inset}})});
 const state=layoutState();
 assert.equal(reduce(state,presetCommand(state,snug).command).ok,true);
 const tight=reduce(state,presetCommand(state,snug,{params:{inset:600}}).command);
 assert.equal(tight.ok,false);
 assert.equal(tight.reason,'infeasible');
});
