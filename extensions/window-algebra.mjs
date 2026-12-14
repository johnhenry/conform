// @johnhenry/constrain/window-algebra: floating windows that move and resize together, as Window Algebra geometry policies.
// Optional and structural: nothing here imports @johnhenry/window-algebra, and the core never imports this file. The manager
// you create with `createWindowManager({ policies, extensionData })` is the one that runs it.
import {createStage} from './window-algebra-stage.mjs';
import {createPolicies} from './window-algebra-policy.mjs';
import {connect,exportLinks,checkLinkDocument,describeRejection} from './window-algebra-connection.mjs';
import {snapCandidates,createSnap} from './window-algebra-snap.mjs';
import {createGroups,checkPredicate,evaluatePredicate} from './window-algebra-groups.mjs';
import {linkRules,traceField,affectedBy,explainEdit,recoveryFor,applyRecovery,describeLinks,linkAnnotations,createLinkOverlay} from './window-algebra-inspect.mjs';
import {readLinks,registration,LINK_VERSION,NAMESPACE,MAX_COMPONENT,POLICY_NAME,INTEGRITY_NAME} from './window-algebra-links.mjs';
const KEYS=['stage','weight','contain'];
/** Create the geometry policies, the stage control and the connection factory for linked floating windows. */
export const floatingWindows=(options={})=>{
 if(options===null||typeof options!=='object'||Array.isArray(options))throw new TypeError('floatingWindows takes an options object');
 for(const key of Object.keys(options))if(!KEYS.includes(key))throw new TypeError(`Unknown floatingWindows option ${JSON.stringify(key)}`);
 const {weight=1,contain=true}=options;
 if(typeof weight!=='number'||!Number.isFinite(weight)||weight<=0)throw new TypeError('weight is a positive number');
 const given=options.stage;
 const stage=given&&typeof given.read==='function'&&typeof given.set==='function'?given:createStage(given);
 const policies=createPolicies(stage,{weight,contain});
 const floating={policies,extensionData:Object.freeze({[NAMESPACE]:registration}),stage,options:{weight,contain},links:state=>readLinks(state).links,connect:(wm,o)=>connect(floating,wm,o)};
 return Object.freeze(floating);
};
export {createStage,createGroups,checkPredicate,evaluatePredicate,snapCandidates,createSnap,linkRules,traceField,affectedBy,explainEdit,recoveryFor,applyRecovery,describeLinks,linkAnnotations,createLinkOverlay,readLinks,exportLinks,checkLinkDocument,describeRejection,LINK_VERSION,NAMESPACE,MAX_COMPONENT,POLICY_NAME,INTEGRITY_NAME};
