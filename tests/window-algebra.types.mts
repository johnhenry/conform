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
const version:2=LINK_VERSION;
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
