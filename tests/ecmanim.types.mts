import {createScene,applyPlan,placeAround,checkPlacements,createPlacementSolver,createLabelPlacer,createLabelSolver,createTopLeftSolver,type TopLeftSolver,type TopLeftProblem,equalGaps,type Scene,type SceneResult,type EcmanimSolver,type LabelResult,type PlaceResult} from '@johnhenry/constrain/ecmanim';
import {createComposition,createVariantSelector,createVariantScene,createBinding,createTrack,createTimeline,planLabelMotion,checkClearance,bakePlacements,createBakedTrack,unbake,type Composition,type Binding,type Track,type MotionPlan,type BakeResult} from '@johnhenry/constrain/ecmanim';
import {above} from '@johnhenry/constrain/recipes';

const frame={x:-7.111,y:-4,width:14.222,height:8};
const scene:Scene=createScene({frame,items:[{id:'A',rect:{x:0,y:0,width:2,height:1}},{id:'B',rect:{ok:true,rect:{x:0,y:2,width:2,height:1}},text:{lines:[{baseline:null}],capHeight:null}}]});
const answer:SceneResult=scene.add(above(scene.ref('A'),scene.ref('B'),{gap:.2}),equalGaps([scene.ref('A'),scene.ref('B'),scene.ref('A')]));
if(answer.ok){const rect:{x:number}=answer.rects.A;void rect;}else{const reason:string=answer.reason,category:'invalid'|'missing'|'conflict'|'failed'=answer.category;void reason;void category;}
const plan=scene.plan();
if(plan.ok)applyPlan(plan,{measure:id=>scene.measured[id],write:(id,rect)=>{void id;void rect;}});
const placed:PlaceResult=placeAround({frame,items:[{id:'A',rect:{x:0,y:0,width:2,height:1}}],obstacles:[{rect:{x:0,y:0,width:1,height:1}}],clearance:.1});
if(placed.ok){const verified:boolean=placed.verified;void verified;}else{const category:string=placed.category;void category;}
checkPlacements({frame,items:[]},{});
const solver:EcmanimSolver=createPlacementSolver({clearance:.1});
const labelSolver:EcmanimSolver=createLabelSolver({anchors:{A:{x:0,y:0}},gap:.1});
void solver;void labelSolver;
const placer=createLabelPlacer({frame,labels:[{id:'L',rect:{x:1,y:1,width:1,height:.4},anchor:{x:0,y:1}}]});
const result:LabelResult=placer.place();
if(!result.ok){const kept:boolean=result.retained;void kept;}
placer.pin('L',{x:1,y:1});

// @ts-expect-error The scene needs a frame.
createScene({items:[]});
// @ts-expect-error A pin takes scene edges, not CSS.
scene.pin('A',{x:'10px'});
// @ts-expect-error Sizes cannot be edited.
scene.edit('A',{width:3});
// @ts-expect-error Leaders are a side of the label placer, not a solver option.
createLabelSolver({leaders:false});
// @ts-expect-error A side is one of four names.
createLabelPlacer({frame,sides:['middle']});
// @ts-expect-error A solver result is not a plan.
applyPlan({ok:true},{measure:()=>null,write:()=>{}});

// ecmanim's whole measureAnchors report is an input; so are the top-left slot types.
createScene({frame,items:[{id:'L',rect:{x:0,y:0,width:2,height:1},anchors:{anchors:{start:{x:0,y:0}},undefinedAnchors:[{anchor:'end',reason:'no path'}],pathSamples:[{x:0,y:0}],stamp:{space:{name:'world',units:'scene',origin:'center',yAxis:'up'}}}}]});
const pinnedSolver:EcmanimSolver=createLabelSolver({anchors:{A:{x:1,y:1,space:{name:'world',units:'scene',origin:'center',yAxis:'up'}}},anchorTransform:{center:{x:2,y:1},zoom:1},pins:{A:{top:2}}});
const fp:string=pinnedSolver.fingerprint;void fp;
const topLeft:TopLeftSolver=createTopLeftSolver({gap:.1});
const tlProblem:TopLeftProblem={version:1,container:{width:14,height:8},safe:null,items:[{id:'A',rect:{x:0,y:0,width:1,height:1},movable:true}],rules:{gap:.1,pins:{A:{x:0,y:0}},anchors:{}}};
const tlAnswer=topLeft(tlProblem);
if(tlAnswer.ok){const r:{y:number}=tlAnswer.placements[0].rect;void r;}else{const c:string=tlAnswer.category;void c;}
// @ts-expect-error A top-left problem needs a container, not a frame.
topLeft({version:1,frame,safe:null,items:[],rules:{}});
// @ts-expect-error The solver slot owns the gap rule per problem; sides and leaders are not options of the slot.
createTopLeftSolver({sides:['left']});

// repairs, variants, bindings, time, motion and bake
const comp:Composition=createComposition({frame,items:[{id:'A',rect:{x:0,y:0,width:2,height:1}}],entries:[{name:'pin',spec:{kind:'pin',id:'A',at:{x:0}}}]});
const suggestions=comp.suggest();
if(suggestions.candidates.length){const accepted=comp.accept(suggestions.candidates[0]);if(!accepted.ok){const stale:string=accepted.reason;void stale;}}
const selector=createVariantSelector({variants:[{id:'wide',when:{aspect:{gte:1}}}],hysteresis:.05});
const chosen=selector.select({width:16,height:9});
if(chosen.ok){const id:string|null=chosen.selected;void id;}
const variantScene=createVariantScene({frame,items:[{id:'A',rect:{x:0,y:0,width:2,height:1}}],variants:[{id:'wide',when:{aspect:{gte:1}}}]});
variantScene.update({width:16,height:9});
const binding:Binding=createBinding({parameters:{gap:t=>t}});
{using scoped=createBinding();void scoped;}
const watcher=binding.observe('A',changes=>{const x:number=changes[0].to.x;void x;});watcher.dispose();
const track:Track=createTrack([{t:0,value:0,easing:'easeInOut'},{t:1,value:1}]);
const v:number=track.value(.5);void v;
createTimeline({frame,items:[{id:'A',rect:{x:0,y:0,width:2,height:1}}],parameters:{gap:track}}).evaluate(0);
const motion:MotionPlan=planLabelMotion({frame,samples:[{time:0,labels:[{id:'L',rect:{x:0,y:0,width:1,height:.4},anchor:{x:0,y:0}}]}]});
if(motion.ok){const switches:number=motion.metrics.sideSwitches;void switches;}
checkClearance({paths:{L:[{time:0,rect:{x:0,y:0,width:1,height:1}}]}});
const baked:BakeResult=bakePlacements({times:[0],solveAt:()=>({A:{x:0,y:0,width:1,height:1}}),source:{fingerprint:'s'},solver:{fingerprint:'x'}});
if(baked.ok){const at=createBakedTrack(baked.bake).at(0);if(at.ok){const r:{x:number}=at.rects.A;void r;}unbake(baked.bake);}
