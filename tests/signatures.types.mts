import {createLayout,createPalette,createModel,equal,checkSnapshot,migrateSnapshot,restoreSnapshot,diffSnapshots,type RuleGroup,type FailureCode,type EditOutcome,type Result,type ScalarResult} from '../model/index.mjs';
import {equalWidth,centerOn,rightOf} from '../model/recipes.mjs';
const layout=createLayout({bounds:{width:600,height:400},objects:{photo:{x:20,y:20,width:100,height:100}}});
const photo=layout.object('photo');
const group:RuleGroup=[centerOn(photo,layout.container),[equalWidth([photo,layout.container],{strength:'weak'})]];
layout.add(group);rightOf(photo,layout.container,{gap:20,strength:'weak'});
// @ts-expect-error Collection recipes take an array.
equalWidth(photo,layout.container);
// @ts-expect-error Gap belongs in the options object.
rightOf(photo,layout.container,20);
const scalar=layout.beginEdit('photo.width');scalar.update(120);
// @ts-expect-error Scalar gestures reject object patches.
scalar.update({width:120});
const object=layout.beginEdit('photo');object.update({width:120});
// @ts-expect-error Object gestures reject scalar updates.
object.update(120);
layout.beginEdit(photo).update({x:30});layout.beginEdit(photo.width).update(120);
const palette=createPalette({colors:{brand:{lightness:.65,chroma:.08,hue:30}}});
palette.edit('brand',{hue:70,chroma:.06});palette.edit(palette.color('brand'),{alpha:.5});
palette.beginEdit('brand').update({hue:90});palette.beginEdit(palette.color('brand')).update({hue:90});palette.beginEdit('brand.hue').update(90);
// @ts-expect-error A channel gesture rejects a color patch.
palette.beginEdit('brand.hue').update({hue:90});
// @ts-expect-error A color gesture rejects a scalar.
palette.beginEdit('brand').update(90);
// @ts-expect-error A color patch cannot target a scalar expression.
palette.edit(palette.color('brand').hue,{hue:40});
const model=createModel({values:{a:1,b:2}});model.add([[equal(model.variable('a'),model.variable('b'))]]);model.beginEdit('a').update(3);

import {createGeometryRunner} from '../extensions/geometry.mjs';
const solveScoped=async()=>{
 using runner=createGeometryRunner();
 return await runner.run({kind:'packing',width:100,height:100,gap:0,budget:100,items:[]});
};

layout.edit(layout.refs.photo.width,120);
palette.edit(palette.refs.brand,{hue:60});
model.edit(model.refs.a,3);

const restored=createLayout.from(layout.snapshot);
restored.transaction(m=>m.add(equal(m.refs.photo.width,90,{name:'Portrait'})));
using watch=restored.observe(values=>values.photo.width);
using move=restored.beginEdit(restored.refs.photo.x);
move.update(12);
const cloned=createModel.from(createModel({values:{count:3}}).snapshot).clone();
cloned.subscribe(v=>v.count.toFixed());
createPalette.from(createPalette({colors:{ink:{lightness:0,chroma:0,hue:0}}}).snapshot).clone().css('ink');

import {nonlinear} from '../model/nonlinear.mjs';
import {select,prefer,proportional,product,ordered,average} from '../model/index.mjs';
const areas=createModel({values:{width:2,height:3,area:6},solver:nonlinear()});
const dims=areas.variables(['width','height']);
areas.transaction(m=>m.add(equal(m.refs.area,product(dims)),prefer(proportional(dims,[2,3]))),{name:'Aspect'});
createModel.from(areas.snapshot,{solver:nonlinear()}).inspect('area').constraints.map(r=>r.residual);
const widths=select([photo,photo],'width');
layout.add(ordered(widths),equal(average(widths),100));

import {constrain} from '@johnhenry/constrain';
const image=constrain({size:{width:100,height:50}},{bounds:{'size.height':{min:1}}});
image.add(equal(image.refs.size.width,image.refs.size.height.times(2)));
constrain.from(image.snapshot).values.size.width.toFixed();
// @ts-expect-error A model only accepts numeric leaves.
constrain({width:'auto'});

import {type Rule,distribute} from '../model/index.mjs';
const first=equal(photo.width,100),second=equal(photo.height,50);
const single:Rule=prefer(first,{weight:2});
const multiple:Rule[]=prefer(first,second);
const nested:Rule[]=prefer([first,[second]] as const,{strength:'weak'});
const mixed:Rule[]=prefer(first,[second],first,{name:'Size',strength:'medium'});
layout.add(single,multiple,nested,mixed);
distribute(widths,{total:500,ratio:[1,2] as const});
// @ts-expect-error Options must come last.
prefer(first,{weight:2},second);
// @ts-expect-error Preferences cannot be required.
prefer(first,second,{strength:'required'});
// @ts-expect-error Collections require an array.
average(photo.width,photo.height);

const batch:RuleGroup[]=[first,second];
layout.add(prefer(...batch),prefer(...batch,{strength:'strong'}));
// @ts-expect-error A preference needs a rule.
prefer();
// @ts-expect-error Options alone are not a rule.
prefer({weight:2});

import {hypot, max, clamp, sum, weightedSum, type Point, type Size, type Rect, type Expression, type NonlinearExpression} from '@johnhenry/constrain';
layout.variable('container.centerX');
layout.clone().inspect('photo.right');
layout.subscribe('photo.height', height=>height?.toFixed());
layout.transaction(draft=>draft.object('photo'));
const objects: Record<string, Rect> = {};
createLayout({objects,bounds:{width:500,height:300}}).object('future');
const dynamic=createLayout<string>({objects:{photo:layout.values.photo},bounds:{width:600,height:400}});
dynamic.variable('future.width');
// @ts-expect-error Unknown layout name.
layout.refs.other;
// @ts-expect-error A layout object has no depth.
layout.variable('photo.depth');
// @ts-expect-error Unknown member in an edit.
layout.edit('post',{x:0});
// @ts-expect-error Paths survive a clone.
layout.clone().inspect('other.width');
// @ts-expect-error A layout reference has no color channel.
layout.observe('photo.hue',()=>{});
// @ts-expect-error Bad projection.
select([photo], 'weidth');
// @ts-expect-error Preserve the palette names.
palette.css('accent');
// @ts-expect-error Palette paths must resolve to channels.
palette.edit('brand.saturation',0.2);
// @ts-expect-error Restoring the palette retains its names.
createPalette.from(palette.snapshot).refs.typo;
palette.inspect('brand.alpha');
palette.clone().refs.brand.hue.plus(30);
// @ts-expect-error Only numeric leaves are addressable.
image.variable('size');
// @ts-expect-error Nested bounds must exist.
constrain({size:{width:3}},{bounds:{'size.wdth':{min:0}}});
// @ts-expect-error All paths in the collection must exist.
image.variables(['size.width','size.depth']);
// @ts-expect-error Subscriptions require real paths.
image.subscribe('size.depth',()=>{});
// @ts-expect-error Unknown nested gesture target.
image.beginEdit('size.depth');
// @ts-expect-error Affine expressions do not support square roots.
photo.width.sqrt();
// @ts-expect-error Layout dimensions can only be scaled by numbers.
photo.width.times(photo.height);
// @ts-expect-error Affine division needs a constant.
model.refs.a.dividedBy(model.refs.b);
// @ts-expect-error An affine product cannot have two editable factors.
product([model.refs.a,model.refs.b]);
product([2,model.refs.a,3] as const);
// @ts-expect-error Local extrema require the nonlinear solver.
max([model.refs.a,model.refs.b]);
// @ts-expect-error Nonlinear clamp is unavailable on affine references.
clamp(model.refs.a,0,1);
// @ts-expect-error Chained affine results stay affine.
sum([photo.width,20]).abs();
const local=constrain({x:3,y:4},{solver:nonlinear()});
const {x,y}=local.refs;
const radius:NonlinearExpression=hypot([x,y]);
sum([x,y,1]).times(y).sqrt();
weightedSum([x,y],[1,2]).dividedBy(x);
local.clone().variable('x').squared();
constrain.from(local.snapshot,{solver:nonlinear()}).refs.x.abs();
// @ts-expect-error Restoring a nonlinear snapshot needs its adapter.
constrain.from(local.snapshot);
// @ts-expect-error Affine snapshots cannot switch solver during restoration.
constrain.from(model.snapshot,{solver:nonlinear()});

// @ts-expect-error Restored layouts keep known names.
restored.object('missing');
// @ts-expect-error Edits keep the known values shape.
layout.edit('photo',{x:10}).values.missing;
const literal=constrain({nested:{x:3}} as const);
literal.edit('nested.x',4);
// @ts-expect-error Editable leaves widen to number after construction.
const initial:3=literal.values.nested.x;

// Geometry vocabulary shared with Window Algebra: Point, Size and Rect default to numbers.
const point: Point = {x: 1, y: 2};
const size: Size = {width: 3, height: 4};
const rect: Rect = {...point, ...size};
const css: Rect<string> = {x: '1px', y: '2px', width: '3px', height: '4px'};
const symbolic: Rect<Expression> = layout.refs.photo;
const asPoint: Point<Expression> = layout.refs.photo;
createLayout({bounds: size, objects: {photo: rect}});
layout.addObject('extra', rect);
layout.resize(size);layout.resize({width: 400});
layout.edit('photo', {x: 1});layout.edit('photo', {width: 3, height: 4, x: 1, y: 2});
// @ts-expect-error CSS lengths are not numeric geometry.
createLayout({bounds: size, objects: {photo: css}});
// @ts-expect-error Bounds need both dimensions.
createLayout({bounds: {width: 3}, objects: {}});
// @ts-expect-error A resize patch has no position.
layout.resize({x: 1});
// @ts-expect-error An edit cannot set a derived edge.
layout.edit('photo', {right: 1});
// @ts-expect-error CSS strings are not numeric patches.
layout.edit('photo', {width: '10px'});
// @ts-expect-error Symbolic references are read-only.
layout.refs.photo.width = layout.refs.photo.height;
// @ts-expect-error Box was replaced by Rect before publication.
import type {Box} from '@johnhenry/constrain';
void [symbolic, asPoint];

// Outcomes narrow on ok and on outcome. Accepted results carry edits; rejected results carry codes and reasons.
const request=layout.edit('photo',{width:5});
if(request.ok){
 const outcome:'applied'|'adjusted'|'unchanged'=request.outcome;
 const requested:number=request.edits[0].requested;
 // @ts-expect-error An accepted result has no failure reason.
 request.reason;
 // @ts-expect-error An accepted result is never rejected.
 const impossible:'rejected'=request.outcome;
}else{
 const outcome:'rejected'=request.outcome;
 const reason:FailureCode=request.reason;
 const category:'invalid'|'missing'|'conflict'=request.category;
 const detail:unknown=request.detail;
 // @ts-expect-error The failure field is reason. There is no code field.
 request.code;
 // @ts-expect-error A rejected result has no edits.
 request.edits;
 // @ts-expect-error A layout result never reports the scalar categories.
 const wrongCategory:'failed'=request.category;
}
const label=(answer:Result):string=>{
 switch(answer.outcome){
  case 'applied':case 'adjusted':case 'unchanged':return String(answer.edits.length);
  case 'rejected':return answer.reason;
 }
};
const exhaustive=(outcome:EditOutcome):number=>outcome==='rejected'?0:outcome==='adjusted'?1:outcome==='applied'?2:outcome==='unchanged'?3:outcome satisfies never;
if(request.outcome==='rejected')request.message.length;
const added=layout.add(equal(photo.width,10));
if(added.ok)added.handle.ids;else{
 // @ts-expect-error Only accepted additions have a handle.
 added.handle;
}
const scalarAnswer:ScalarResult=model.edit('a',3);
if(!scalarAnswer.ok){const category:'invalid'|'missing'|'conflict'|'failed'=scalarAnswer.category;const reason:FailureCode=scalarAnswer.reason;}
const gamut=palette.edit('brand',{chroma:.4});
if(gamut.outcome==='rejected'&&gamut.reason==='domain'&&gamut.category==='conflict')gamut.values.brand.chroma;
// Edit intent: preferences are checked, and only layouts accept them.
layout.edit('photo',{x:10},{preserve:'right'});
layout.edit(photo.left,10,{preserve:['right','bottom'],aspect:true});
layout.beginEdit('photo',{preserve:'centerX',axis:'y'}).update({width:200},{aspect:1.5});
layout.beginEdit(photo,{preserve:['width','height']}).update({x:3});
// @ts-expect-error Unknown anchor.
layout.edit('photo',{x:10},{preserve:'middle'});
// @ts-expect-error Unknown option.
layout.edit('photo',{x:10},{snap:true});
// @ts-expect-error Axis is x or y.
layout.edit('photo',{x:10},{axis:'z'});
// @ts-expect-error Scalar gestures take no intent.
model.beginEdit('a').update(3,{preserve:'left'});
// @ts-expect-error Scalar edits take no intent.
model.edit('a',3,{preserve:'left'});
const intentAnswer=layout.edit('photo',{x:10},{preserve:'right'});
if(intentAnswer.ok)intentAnswer.intent?.[0].honored;
// Context and diagnosis are opt-in options with a closed shape.
const trial=layout.simulate(m=>m.edit('photo',{x:3}),{context:true});
if(trial.ok)trial.change.context.affected.concat(trial.change.context.requested,trial.change.context.adjusted);
// Without context there is no change to read.
const plain=layout.simulate(m=>m.edit('photo',{x:3}));
// @ts-expect-error No change unless context is true.
if(plain.ok)plain.change.diff;
layout.transaction(m=>m.edit('photo',{x:3}),{name:'Nudge',context:true,diagnose:true});
// @ts-expect-error Misspelled option.
layout.simulate(m=>m.edit('photo',{x:3}),{contex:true});
const failed=layout.simulate(m=>m.add(equal(m.refs.photo.width,1)),{diagnose:true});
if(!failed.ok)failed.conflict?.rules.map(rule=>rule.id);
const cause=layout.explainConflict();
if(cause)cause.bounds.map(bound=>bound.kind==='bound'?bound.path:bound.kind);
const limits=model.explain('a').limits.map(limit=>limit.kind);
// Snapshots: check, migrate and restore report distinct failure codes and narrow by kind.
const checked=checkSnapshot(JSON.parse('{}'));
if(checked.ok){checked.requires.solver;checked.migrated.valueOf();}else{
 const reason:'malformed'|'unknown-kind'|'unsupported-version'|'future-version'|'missing-solver'|'solver-mismatch'=checked.reason;
 // @ts-expect-error check never reports restore-failed or incompatible-kind.
 const tooWide:'restore-failed'=checked.reason;
 // @ts-expect-error The failure field is reason. There is no code field.
 checked.code;
 // @ts-expect-error A failure has no kind-specific report.
 checked.migrated;
}
const migrated=migrateSnapshot(layout.snapshot);
// @ts-expect-error The snapshot only exists after the ok check.
migrated.snapshot;
if(migrated.ok&&migrated.kind==='layout')migrated.snapshot.nodes.map(node=>node.id);
if(migrated.ok&&migrated.kind==='scalars')migrated.snapshot.bounds;
const revived=restoreSnapshot(layout.snapshot);
if(!revived.ok){const why:'malformed'|'unknown-kind'|'unsupported-version'|'future-version'|'missing-solver'|'solver-mismatch'|'restore-failed'=revived.reason;}
if(!migrated.ok){const why:'malformed'|'unknown-kind'|'unsupported-version'|'future-version'=migrated.reason;}
if(revived.ok&&revived.kind==='palette')revived.model.css('brand');
if(revived.ok&&revived.kind==='layout')revived.model.refs;
const compared=diffSnapshots(layout.snapshot,createLayout.from(layout.snapshot).snapshot,{tolerance:1e-6});
if(compared.ok)compared.diff.values.map(change=>change.after??change.before).concat(compared.diff.rules.enabled.map(Number));else{const why:'malformed'|'unknown-kind'|'unsupported-version'|'future-version'|'incompatible-kind'=compared.reason;}
// @ts-expect-error Tolerance is a number.
diffSnapshots(layout.snapshot,layout.snapshot,{tolerance:'1'});

// Parameterized geometry recipes, filtered history, scheduling and the pure core.
import {align,matchSize,adjacent,inside,centerIn,aspectRatio,span,type Insets} from '../model/recipes.mjs';
import {createFrameScheduler,type HistoryStep,type Watch,type Unsubscribe,type ScalarModel} from '../model/index.mjs';
import {createState,reduce,portableRules,readValues,checkCommand,type Command,type State,type UpdateResult,type CommandCheck} from '../model/core.mjs';
import {recordEdits,replay,createBugReport,verifyBugReport,redactRecording,type Recorder,type Recording} from '../model/recording.mjs';
import {describeCommands,definePreset,presetCommand} from '../model/commands.mjs';
import {hostSync,joinSync,fromPort,type SyncTransport,type Host,type Follower,type SyncProblem} from '../model/sync.mjs';
import type {Layout} from '../model/index.mjs';
const box=layout.object('photo');
layout.add(align([box,layout.container],'centerX'),matchSize([box,layout.container],{dimension:'width'}),adjacent(box,layout.container,'right',{gap:8,align:'center'}),centerIn(box,layout.container,{axis:'x'}),aspectRatio(box,16/9));
const pad:Insets<number>={top:1,right:2,bottom:3,left:4};
layout.add(inside(box,layout.container,{inset:pad}),span(box,[box,layout.container],{order:'fixed',axis:'x',inset:4}));
// @ts-expect-error An edge is one of the six named edges.
align([box,layout.container],'middle');
// @ts-expect-error a fixed span needs an x or y axis.
span(box,[box,layout.container],{order:'fixed'});
// @ts-expect-error a fixed span cannot run on both axes.
span(box,[box,layout.container],{order:'fixed',axis:'both'});
// @ts-expect-error span needs an explicit order.
span(box,[box,layout.container],{});
// @ts-expect-error A side is one of right, left, above or below.
adjacent(box,layout.container,'beside');
// @ts-expect-error An inset names all four sides.
inside(box,layout.container,{inset:{top:1}});
// @ts-expect-error The ratio is a constant, not an expression.
aspectRatio(box,box.width);
const history=createModel({values:{a:1},history:{limit:10}});
const steps:readonly HistoryStep[]=history.history.undo;void steps;
history.undo({where:{path:'a',category:'edit'}});history.redo({where:step=>step.paths.includes('a')});
const can:boolean=history.canUndoWhere({label:'x'})&&history.canRedoWhere(step=>step.kind==='edit');void can;
// @ts-expect-error A step filter key must be one of label, kind, path, category and rule.
history.canUndoWhere({color:'red'});
// @ts-expect-error History is a boolean or { limit }.
createModel({values:{a:1},history:'yes'});
const frame=createFrameScheduler();
const stop:Unsubscribe=history.subscribe('a',(value,previous)=>{void value;void previous;},{schedule:frame});stop.flush();stop.cancel();stop();
const watcher:Watch=history.observe(values=>void values.a,{schedule:frame});watcher.dispose();
// @ts-expect-error A scheduler is a function.
history.subscribe('a',()=>{},{schedule:5});
const made=createState({kind:'scalars',values:{width:100}});
if(made.ok){
 const state:State=made.state;
 const command:Command={type:'batch',commands:[{type:'edit',target:'width',value:120},{type:'disable',ids:['r1']}]};
 const answer:UpdateResult=reduce(state,command,{context:true});
 if(answer.ok){const next:State=answer.state;void next;}else{const same:State=answer.state;void same;void answer.reason;}
 const rules=portableRules(state,(m:ScalarModel<{width:number}>)=>equal(m.variable('width'),100));if(rules.ok)reduce(state,{type:'add',rules:rules.rules});
 void readValues(state);
}
// @ts-expect-error A command has a known type.
reduce(made.ok?made.state:undefined as never,{type:'launch'});
// @ts-expect-error A rule command carries rules, not live references.
reduce(made.ok?made.state:undefined as never,{type:'add',rules:[equal(1,2)]});
// Recording, commands and sync.
const recorded=createModel({values:{a:1}});
const recorder:Recorder=recordEdits(recorded,{limit:50,attempts:{limit:5},source:'ui'});
const log:Recording=recorder.export();
const played=replay(log,{to:'checkpoint',diffs:true});
if(played.ok){const ended:State=played.state;void ended;void played.history.undo;}else{void played.reason;void played.detail?.index;}
// @ts-expect-error A recorder takes a model, not a number.
recordEdits(5);
// @ts-expect-error The gestures option is final or updates.
recordEdits(recorded,{gestures:'some'});
const report=createBugReport(log,{title:'x'});if(report.ok)void verifyBugReport(report.report);
const redacted=redactRecording(log,{solver:undefined});if(redacted.ok)void redacted.recording.entries;
const watched=recordEdits(recorded,{onRebase:info=>void [info.reason,info.dropped,info.lostCheckpoints,info.diverged],schedule:task=>queueMicrotask(task)});void [watched.waiting,watched.stats.diverged,watched.export().diverged?.index,watched.export().history?.limit];
// @ts-expect-error onRebase is a function.
recordEdits(recorded,{onRebase:1});
// @ts-expect-error redactRecording takes only a solver.
redactRecording(log,{nope:1});
const described=describeCommands(made.ok?made.state:undefined as never);
if(described.ok)for(const command of described.commands)if(command.availability==='disabled')void command.disabledReason;
const row=definePreset({id:'row',title:'Row',parameters:[{name:'gap',kind:'number',default:16}],build:(m:Layout,params:{gap:number})=>rightOf(m.object('b'),m.object('a'),{gap:params.gap})});
const made2=presetCommand(made.ok?made.state:undefined as never,row,{mode:'replace',instance:'main',params:{gap:8}});
if(made2.ok){const cmd:Command=made2.command;void cmd;}
// @ts-expect-error A preset mode is apply, replace, remove or reset.
presetCommand(made.ok?made.state:undefined as never,row,{mode:'delete'});
const checkedCommand:CommandCheck=checkCommand(made.ok?made.state:undefined as never,{type:'remove',ids:['r1']});void checkedCommand;
const transport:SyncTransport=fromPort(new BroadcastChannel('doc'));
const host:Host=hostSync(recorded,{transport});
const follower:Follower=joinSync({transport,window:4,onProblem:(problem:SyncProblem)=>void problem.kind});
follower.subscribe((state,change)=>void [state,change.kind]);host.heartbeat();follower.resync();follower.retarget('other');follower.retarget();
hostSync(recorded,{transport,maxPeers:8,welcomeInterval:50,now:()=>0});
// @ts-expect-error maxPeers is a number.
hostSync(recorded,{transport,maxPeers:'many'});
// @ts-expect-error A follower has no write API.
follower.edit('a',1);
// @ts-expect-error A transport needs send and subscribe.
hostSync(recorded,{transport:{send(){}}});
