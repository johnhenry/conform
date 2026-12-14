// The adapter's declarations against Window Algebra's real ones. The @ts-expect-error lines must fail to compile.
import {createWindowManager,type GeometryPolicy,type WindowManager,type PreferencePolicy,type RequirementPolicy} from '@johnhenry/window-algebra';
import {floatingWindows,createStage,readLinks,checkLinkDocument,describeRejection,POLICY_NAME,LINK_VERSION,NAMESPACE,MAX_COMPONENT,type FloatingWindowPolicies,type Connection,type LinkResult,type LinkOptions,type LinksPolicy,type LinksIntegrityPolicy,type StageControl} from '@johnhenry/constrain/window-algebra';

const floating=floatingWindows({stage:{width:1280,height:720}});
// the exact tuple, not a widened list or an Extensions map
const policies:FloatingWindowPolicies=floating.policies;
const [links,integrity]=floating.policies;
const preference:LinksPolicy=links,requirement:LinksIntegrityPolicy=integrity;
const name:'constrain/links'=links.name;
const kind:'requirement'=integrity.kind;
const same:typeof POLICY_NAME='constrain/links';
const version:3=LINK_VERSION;
// the policies are real Window Algebra policies, and the manager takes them as they are
const asPreference:PreferencePolicy=links as unknown as PreferencePolicy;
const wm:WindowManager=createWindowManager({policies:floating.policies,extensionData:floating.extensionData,history:true});
const hostFirst:ReadonlyArray<GeometryPolicy>=[{name:'grid',prefer:()=>null},...floating.policies];
const connection:Connection=floating.connect(wm);
const result:LinkResult=connection.add({id:'planets',members:[wm.ref('earth'),'mars'],gap:24});
if(result.ok){const outcome:'applied'|'adjusted'|'unchanged'=result.outcome;void outcome;}else{const reason:string=result.reason;const category:'invalid'|'missing'|'conflict'|'failed'=result.category;void reason;void category;}
const options:LinkOptions={members:['a','b'],axis:'y',order:'physical',size:'both',align:'center'};
const stage:StageControl=createStage(()=>({width:100,height:100}));
stage.set({rect:{x:0,y:0,width:10,height:10},space:'viewport',spaces:{convertRect:()=>({})}});
const read=readLinks(wm.getState());const first=read.links[0]?.members[0];
const doc=connection.export();const checked=checkLinkDocument(doc);
connection.onRejected(rejection=>{const names:readonly string[]=rejection.links;void names;describeRejection({type:'command/rejected'});});
using scoped=floating.connect(wm);
const slot:'@johnhenry/constrain/window-algebra'=NAMESPACE;const cap:6=MAX_COMPONENT;const legacy:boolean=read.legacy;
void [slot,cap,legacy,policies,preference,requirement,name,kind,same,version,asPreference,hostFirst,result,options,stage,first,checked,scoped];

// @ts-expect-error the policies are a readonly tuple, not a mutable list the host may push to
const mutable:GeometryPolicy[]=floating.policies;
// @ts-expect-error unknown option
floatingWindows({gapp:1});
if(!result.ok){
 // @ts-expect-error a refusal has no top-level `wa` or `source`: that is under detail
 const wa=result.wa;void wa;
}
// @ts-expect-error a gap is a number, never a CSS length
connection.add({members:['a','b'],gap:'24px'});
// @ts-expect-error axis is x or y
connection.add({members:['a','b'],axis:'z'});
// @ts-expect-error a member is an id or a reference, not a number
connection.add({members:[1,2]});
// @ts-expect-error the integrity policy is a requirement
const wrong:'preference'=integrity.kind;
// @ts-expect-error a connection is not a policy map
const widened:Record<string,GeometryPolicy>=floating;
// @ts-expect-error the stage takes a size, a rectangle or null, not a string
stage.set('800x600');
void [mutable,wrong,widened];

// ---- persistent snap, inspection, groups and conditions (constrain#8, #9, #26, #27)
import {createSnap,snapCandidates,linkRules,traceField,explainEdit,recoveryFor,applyRecovery,describeLinks,linkAnnotations,createLinkOverlay,createGroups,checkPredicate,evaluatePredicate,type SnapController,type SnapState,type SnapResult,type NativeLimit,type Predicate,type GroupDefinition,type GroupsController,type RecoveryAction,type EditExplanation,type LinkOverlay} from '@johnhenry/constrain/window-algebra';
const snap:SnapController=createSnap(wm,connection,{threshold:24,modifier:'Shift',gap:'measured',size:'width'});
const live:SnapState=snap.state;const stop=snap.subscribe(state=>{const phase:'idle'|'previewing'=state.phase;void phase;});stop();
const candidates=snapCandidates({id:'a',rect:{x:0,y:0,width:10,height:10}},[{id:'b',rect:{x:12,y:0,width:10,height:10}}],{gap:8});
const best=candidates.candidates[0];if(best){const kind:'edge'|'gap'=best.kind;const members:readonly [string,string]=best.link.members;void [kind,members];}
const onSnapped=createSnap(wm,connection,{onResult:(result:SnapResult)=>{const ok:boolean=result.ok;const where:string=result.window;void [ok,where];},onRejected:result=>{const category:string=result.category;void category;}});
const last:SnapResult|null=onSnapped.lastResult;const heard=onSnapped.onResult(()=>{});const heardRefusal=onSnapped.onRejected(()=>{});heard();heardRefusal();void last;
const picked:boolean=snap.select(1)||snap.select({index:0})||snap.select({key:'b:x:after'});
const session=snap.edit('a',{kind:'move'});void [picked,session];
const linked=snap.link('a',{target:'b',dryRun:true});if(!linked.ok){const reason:string=linked.reason;void reason;}
const rules=linkRules({id:'row',members:['a','b'],axis:'x',gap:1,size:'width',align:'start'});const text:string=rules[0]!.text;
const why:EditExplanation=explainEdit({command:{type:'window/move',id:'a'},result:{ok:true,edits:[]}});const status:'requested'|'adjusted'|'indirect'|undefined=why.fields[0]?.status;
const couldSet:readonly import('@johnhenry/constrain/window-algebra').LinkRule[]|undefined=why.fields[0]?.couldSet;const binding:readonly NativeLimit[]|undefined=why.fields[0]?.limits;const others:readonly NativeLimit[]|undefined=why.fields[0]?.otherLimits;
explainEdit({command:{type:'window/move',id:'a'},result:{ok:true,edits:[]},settled:{a:{changedBy:['size-limits']}}});void [couldSet,binding,others];
const actions:readonly RecoveryAction[]=recoveryFor({reason:'infeasible'});const applied=applyRecovery({wm:wm as never,connection},actions[0]!);
const scene=describeLinks(wm,connection);const marks=linkAnnotations(scene,{selected:'row'});
declare const overlayLike:import('@johnhenry/constrain/window-algebra').OverlayLike;
const view:LinkOverlay=createLinkOverlay(overlayLike,{wm,connection,snap});view.select('row');view.trace({window:'a',field:'x'});
const predicate:Predicate={all:[{field:'title',op:'startsWith',value:'Terminal'},{input:'stageWidth',op:'gte',value:900,hysteresis:40},{not:{window:'p',field:'mode',op:'equals',value:'tiled'}}]};
const definition:GroupDefinition={id:'terminals',match:predicate,groupBy:'workspace',order:'title',link:{axis:'x',gap:8,size:'width'},otherwise:{axis:'y'},when:{input:'w',op:'gte',value:1},release:'restore',overflow:'skip'};
const groups:GroupsController=createGroups(wm,connection);const defined=groups.define(definition);if(!defined.ok){const why:string|undefined=defined.reason;void why;}else{const failed:readonly {group:string}[]=defined.failures;void failed;}
const reconciled=groups.reconcile(['terminals']);if(reconciled.ok===false&&'group' in reconciled){const group:string|undefined=reconciled.group;void group;}const state:'new'|'active'|'inactive'|'suspended'|'failed'|undefined=groups.status('terminals')?.state;
const evaluated:boolean=evaluatePredicate(predicate,{inputs:{stageWidth:1000}}).value;const checkedPredicate=checkPredicate(predicate);
void [live,text,status,applied,marks,view,defined,state,evaluated,checkedPredicate];
// @ts-expect-error the modifier is a key name
createSnap(wm,connection,{modifier:1});
// @ts-expect-error a predicate needs an operator
const noOp:Predicate={field:'title',value:'x'};
// @ts-expect-error a threshold compares numbers
const wrongValue:Predicate={input:'w',op:'gte',value:'wide'};
// @ts-expect-error release is keep or restore
const badRelease:GroupDefinition={id:'g',members:['a'],release:'drop'};
// @ts-expect-error the group id is a string
createGroups(wm,connection).define({id:1,members:['a']});
// @ts-expect-error a link's span is a list of windows
connection.add({members:['a','b'],span:'a'});
// @ts-expect-error history can only be turned off, not on
connection.add({members:['a','b']},{history:true});
void [noOp,wrongValue,badRelease];
