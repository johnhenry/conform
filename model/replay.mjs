// Replaying recorded edits on the pure core: the recording format, its validation, a history cursor, bug-report fixtures and redaction.
// Nothing here touches a live model: a replay reads data and returns data.
import {createState,reduce,readValues} from './core.mjs';
import {copyData} from './snapshots.mjs';
import {diffSnapshots} from './diff.mjs';
import {categoryOf,sameState} from './outcome.mjs';

export const RECORDING='constrain-recording',RECORDING_VERSION=1,REPORT='constrain-bug-report',REPORT_VERSION=1;
export const MAX_ENTRIES=100000;
const PRESET_NAME=/^preset:[a-z][a-z0-9-]{0,31}:[a-z][a-z0-9-]{0,31}$/;
const MAX_ATTEMPTS=1000,MAX_CHECKPOINTS=256,MAX_TEXT=128;
export const REDACTION_WARNING='A recording holds the values, object and path names, rule names, transaction names, sources and error messages of the session it came from. Review it, and use redactRecording to drop free text, before you share it. Numbers and object names stay: they are what the replay needs.';

const plain=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&Object.getPrototypeOf(value)===Object.prototype;
const unsigned=value=>{
 if(typeof value==='number')return value===0?0:value;
 if(Array.isArray(value))return value.map(unsigned);
 if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,unsigned(item)]));
 return value;
};
export const fail=(reason,message,detail)=>({ok:false,outcome:'rejected',reason,category:categoryOf(reason),message,...(detail&&Object.keys(detail).length?{detail}:{})});
const only=(object,allowed,path)=>{
 for(const key of Object.keys(object))if(!allowed.includes(key))return fail('malformed',`Unknown field ${key}`,{path:`${path}.${key}`});
 return null;
};
const text=(value,path)=>typeof value==='string'&&value.length>0&&value.length<=MAX_TEXT?null:fail('malformed',`Expected a nonempty string of at most ${MAX_TEXT} characters`,{path});
const count=(value,path,min=0,max=1e9)=>Number.isInteger(value)&&value>=min&&value<=max?null:fail('malformed',`Expected an integer from ${min} to ${max}`,{path});

/** The origin is a state; it is read through createState so every snapshot version it can hold is migrated and checked. Returns the usable state. */
export const originOf=(origin,solver,label='recording.origin')=>{
 if(!plain(origin)||origin.format!=='constrain-state')return fail('malformed','Expected a state',{path:label});
 if(Object.keys(origin).length!==4)return fail('malformed','Expected { format, version, sequence, snapshot }',{path:label});
 const {version,sequence,snapshot}=origin;
 if(!Number.isInteger(version)||version<1)return fail('malformed','Expected a positive integer state version',{path:`${label}.version`});
 if(version>1)return fail('future-version',`This state is version ${version}; this library reads state version 1. It is never downgraded.`,{path:`${label}.version`,version});
 if(!Number.isInteger(sequence)||sequence<0||sequence>1e15)return fail('malformed','Expected a nonnegative integer sequence',{path:`${label}.sequence`});
 const made=createState(snapshot,{solver});
 if(!made.ok)return {...made,detail:{...made.detail,path:(made.detail?.path??'snapshot').replace(/^(snapshot|input)/,`${label}.snapshot`)}};
 if(sequence<made.state.sequence)return fail('malformed','A rule ID is above the origin sequence',{path:`${label}.sequence`});
 return {ok:true,state:{...made.state,sequence}};
};

const ENTRY_KEYS=['kind','command','outcome','stepped','source','at','gesture','steps'];
const entryProblem=(entry,path)=>{
 if(!plain(entry))return fail('malformed','Expected an entry object',{path});
 const unknown=only(entry,ENTRY_KEYS,path);if(unknown)return unknown;
 if(entry.source!==undefined){const bad=text(entry.source,`${path}.source`);if(bad)return bad;}
 if(entry.at!==undefined&&(typeof entry.at!=='number'||!Number.isFinite(entry.at)))return fail('malformed','Expected a finite timestamp',{path:`${path}.at`});
 if(entry.stepped!==undefined&&entry.stepped!==false)return fail('malformed','stepped is only ever false',{path:`${path}.stepped`});
 if(entry.outcome!==undefined&&!['applied','adjusted','unchanged'].includes(entry.outcome))return fail('malformed','Unknown outcome',{path:`${path}.outcome`});
 if(entry.kind==='command'){
  if(!plain(entry.command))return fail('malformed','Expected a command',{path:`${path}.command`});
  if(entry.steps!==undefined)return fail('malformed','Only undo and redo entries have steps',{path:`${path}.steps`});
  if(entry.gesture!==undefined){
   if(!plain(entry.gesture)||only(entry.gesture,['updates','expanded'],`${path}.gesture`)||count(entry.gesture.updates,`${path}.gesture.updates`,1))return fail('malformed','Expected { updates, expanded? }',{path:`${path}.gesture`});
  }
  return null;
 }
 if(entry.kind==='undo'||entry.kind==='redo'){
  if(entry.command!==undefined||entry.gesture!==undefined||entry.outcome!==undefined||entry.stepped!==undefined)return fail('malformed','An undo or redo entry holds only steps',{path});
  return count(entry.steps,`${path}.steps`,1,1000);
 }
 return fail('unknown-kind',`Unknown entry kind ${typeof entry.kind==='string'?JSON.stringify(entry.kind):typeof entry.kind}`,{path:`${path}.kind`});
};

/** Validate a recording read from untrusted data: its format, its version (a newer one is refused, never downgraded), its origin state
 * (through the snapshot checks and migrations) and the shape of every entry. Commands themselves are checked when they are applied. */
export const checkRecording=(input,options)=>{
 const solver=options?.solver;
 const copied=copyData(input,'recording');
 if(!copied.ok)return fail('malformed',copied.message,{path:copied.path});
 const data=copied.value;
 if(!plain(data)||data.format!==RECORDING)return fail('malformed','Expected a recording created by recordEdits',{path:'recording'});
 const {version}=data;
 if(!Number.isInteger(version)||version<1)return fail('malformed','Expected a positive integer recording version',{path:'recording.version'});
 if(version>RECORDING_VERSION)return fail('future-version',`This recording is version ${version}; this library reads recording version ${RECORDING_VERSION}. It is never downgraded.`,{path:'recording.version',version});
 const unknown=only(data,['format','version','origin','entries','attempts','checkpoints','truncation','notes','redacted','diverged','history'],'recording');
 if(unknown)return unknown;
 const origin=originOf(data.origin,solver);
 if(!origin.ok)return origin;
 if(!Array.isArray(data.entries)||data.entries.length>MAX_ENTRIES)return fail('malformed',`Expected at most ${MAX_ENTRIES} entries`,{path:'recording.entries'});
 for(let i=0;i<data.entries.length;i++){const bad=entryProblem(data.entries[i],`recording.entries[${i}]`);if(bad)return bad;}
 const attempts=data.attempts??[];
 if(!Array.isArray(attempts)||attempts.length>MAX_ATTEMPTS)return fail('malformed',`Expected at most ${MAX_ATTEMPTS} attempts`,{path:'recording.attempts'});
 let last=0;
 for(let i=0;i<attempts.length;i++){
  const a=attempts[i],at=`recording.attempts[${i}]`;
  if(!plain(a))return fail('malformed','Expected an attempt object',{path:at});
  const extra=only(a,['after','command','reason','category','message','source','at'],at);if(extra)return extra;
  const bad=count(a.after,`${at}.after`,last,data.entries.length);if(bad)return bad;
  last=a.after;
  if(!plain(a.command)||typeof a.reason!=='string'||typeof a.message!=='string'||a.message.length>1024)return fail('malformed','Expected { after, command, reason, category, message }',{path:at});
 }
 if(data.history!==undefined&&(!plain(data.history)||only(data.history,['limit'],'recording.history')||count(data.history.limit,'recording.history.limit',1,1000)))return fail('malformed','Expected { limit } from 1 to 1000',{path:'recording.history'});
 if(data.diverged!==undefined&&(!plain(data.diverged)||typeof data.diverged.reason!=='string'||typeof data.diverged.message!=='string'||data.diverged.message.length>1024||count(data.diverged.index,'recording.diverged.index',0,MAX_ENTRIES)))return fail('malformed','Expected { reason, message, index, skipped? }',{path:'recording.diverged'});
 const marks=data.checkpoints??[];
 if(!Array.isArray(marks)||marks.length>MAX_CHECKPOINTS)return fail('malformed',`Expected at most ${MAX_CHECKPOINTS} checkpoints`,{path:'recording.checkpoints'});
 for(let i=0;i<marks.length;i++){
  const m=marks[i],at=`recording.checkpoints[${i}]`;
  if(!plain(m)||only(m,['label','index'],at))return fail('malformed','Expected { label, index }',{path:at});
  const bad=text(m.label,`${at}.label`)||count(m.index,`${at}.index`,0,data.entries.length);if(bad)return bad;
 }
 return {ok:true,recording:data,state:origin.state,version,entries:data.entries.length,attempts:attempts.length};
};

/** The history a replay (or a follower) keeps: states, with undo and redo over them. Not exported from the package. */
export const createCursor=(state,{solver,limit}={})=>{
 const past=[],future=[];
 let current=state;
 const apply=entry=>{
  if(entry.kind==='undo'||entry.kind==='redo'){
   const from=entry.kind==='undo'?past:future,to=entry.kind==='undo'?future:past;
   if(entry.steps>from.length)return fail('invalid-input',`Cannot ${entry.kind} ${entry.steps} step${entry.steps===1?'':'s'}: ${from.length} available`,{kind:entry.kind});
   for(let n=0;n<entry.steps;n++){to.push(current);current=from.pop();}
   return {ok:true,outcome:'applied',stepped:false,state:current};
  }
  const result=reduce(current,entry.command,{solver});
  if(!result.ok)return result;
  // A step is recorded only when the accepted state changed, within solver noise, as for the live model.
  const stepped=!sameState(current.snapshot,result.state.snapshot);
  if(stepped){past.push(current);future.length=0;if(limit!==undefined&&past.length>limit)past.shift();}
  current=result.state;
  return {...result,stepped};
 };
 return {apply,get state(){return current;},get depth(){return past.length;},get pending(){return future.length;}};
};

const lastGood=(cursor,index,extra={})=>{
 let values;try{values=readValues(cursor.state);}catch{values=undefined;}
 return {state:cursor.state,...(values?{values}:{}),applied:index,...extra};
};

/** Replay a recording on the pure core. Nothing live is touched: the result is data.
 * `to` stops after that many entries (or at a checkpoint label); `diffs` adds the snapshot diff of every entry; `attempts` also re-runs the rejected attempts and reports any that no longer refuse.
 * A failing entry returns its index in `detail.index` with the state and values of the last entry that applied. */
export const replay=(recording,options={})=>{
 if(!plain(options)||Object.keys(options).some(key=>!['to','solver','diffs','attempts'].includes(key)))throw new TypeError('Expected options with only to, solver, diffs, attempts');
 const {to,solver,diffs=false,attempts=false}=options;
 const checked=checkRecording(recording,{solver});
 if(!checked.ok)return checked;
 const {recording:data}=checked;
 let stop=data.entries.length;
 if(to!==undefined){
  if(typeof to==='string'){
   const mark=(data.checkpoints??[]).find(item=>item.label===to);
   if(!mark)return fail('unknown-target',`No checkpoint named ${JSON.stringify(to)}`,{path:'to'});
   stop=mark.index;
  }else if(Number.isInteger(to)&&to>=0&&to<=data.entries.length)stop=to;
  else return fail('invalid-input',`to must be a checkpoint label or an integer from 0 to ${data.entries.length}`,{path:'to'});
 }
 const cursor=createCursor(checked.state,{solver,limit:data.history?.limit});
 const steps=[],pending=[...(data.attempts??[])],findings=[];
 const settle=(upTo)=>{
  if(!attempts)return;
  while(pending.length&&pending[0].after<=upTo){
   const attempt=pending.shift();
   const again=reduce(cursor.state,attempt.command,{solver});
   if(again.ok)findings.push({after:attempt.after,reason:attempt.reason,now:'accepted'});
   else if(again.reason!==attempt.reason)findings.push({after:attempt.after,reason:attempt.reason,now:again.reason});
  }
 };
 for(let i=0;i<stop;i++){
  settle(i);
  const entry=data.entries[i],before=cursor.state;
  const answer=cursor.apply(entry);
  if(!answer.ok){
   const inner=answer.detail?.index;
   return {...fail(answer.reason,answer.message,{...answer.detail,index:i,...(inner!==undefined?{inner}:{}),kind:entry.kind==='command'?entry.command.type:entry.kind}),...lastGood(cursor,i),...(steps.length?{steps}:{})};
  }
  const step={index:i,kind:entry.kind,outcome:answer.outcome,stepped:answer.stepped};
  if(diffs){const diff=diffSnapshots(before.snapshot,cursor.state.snapshot);step.diff=diff.ok?diff.diff:null;}
  steps.push(step);
 }
 settle(stop);
 return {ok:true,...lastGood(cursor,stop),entries:steps,history:{undo:cursor.depth,redo:cursor.pending},...(attempts?{findings}:{})};
};

const sameValue=(a,b,tolerance)=>{
 if(typeof a==='number'&&typeof b==='number')return Math.abs(a-b)<=tolerance;
 if(Array.isArray(a)||Array.isArray(b))return Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((x,i)=>sameValue(x,b[i],tolerance));
 if(a&&b&&typeof a==='object'&&typeof b==='object'){const keys=new Set([...Object.keys(a),...Object.keys(b)]);return [...keys].every(key=>key in a&&key in b&&sameValue(a[key],b[key],tolerance));}
 return a===b;
};

/** Package a recording as a shareable fixture: the recording, the final snapshot it must reach and the diff each entry must make, from replaying it now.
 * The report carries a redaction warning. Run verifyBugReport on it to check a build against the fixture. */
export const createBugReport=(recording,options={})=>{
 if(!plain(options)||Object.keys(options).some(key=>!['title','notes','solver'].includes(key)))throw new TypeError('Expected options with only title, notes, solver');
 const {title,notes,solver}=options;
 for(const [key,value] of [['title',title],['notes',notes]])if(value!==undefined&&(typeof value!=='string'||value.length>(key==='title'?MAX_TEXT:2000)))throw new TypeError(`${key} must be a short string`);
 const played=replay(recording,{solver,diffs:true});
 if(!played.ok)return played;
 return {ok:true,report:{
  format:REPORT,version:REPORT_VERSION,...(title?{title}:{}),...(notes?{notes}:{}),
  warnings:[REDACTION_WARNING],
  recording:copyData(recording,'recording').value,
  expected:{snapshot:unsigned(played.state.snapshot),sequence:played.state.sequence,steps:played.entries.map(({index,outcome,stepped,diff})=>({index,outcome,stepped,diff}))}
 }};
};

/** Replay a bug report and compare it with what it expects: the final snapshot, and each entry's outcome and diff (intermediate states).
 * `ok` says the check could run; `matches` says nothing differed, and `differences` lists what did. A newer report version is refused. */
export const verifyBugReport=(report,options={})=>{
 if(!plain(options)||Object.keys(options).some(key=>!['solver','tolerance'].includes(key)))throw new TypeError('Expected options with only solver, tolerance');
 const {solver,tolerance=1e-6}=options;
 if(typeof tolerance!=='number'||!(tolerance>=0)||!Number.isFinite(tolerance))throw new TypeError('tolerance must be a nonnegative finite number');
 const copied=copyData(report,'report');
 if(!copied.ok)return fail('malformed',copied.message,{path:copied.path});
 const data=copied.value;
 if(!plain(data)||data.format!==REPORT)return fail('malformed','Expected a bug report created by createBugReport',{path:'report'});
 if(!Number.isInteger(data.version)||data.version<1)return fail('malformed','Expected a positive integer report version',{path:'report.version'});
 if(data.version>REPORT_VERSION)return fail('future-version',`This report is version ${data.version}; this library reads report version ${REPORT_VERSION}. It is never downgraded.`,{path:'report.version',version:data.version});
 const unknown=only(data,['format','version','title','notes','warnings','recording','expected'],'report');if(unknown)return unknown;
 if(!plain(data.expected)||!Array.isArray(data.expected.steps))return fail('malformed','Expected { snapshot, steps }',{path:'report.expected'});
 const played=replay(data.recording,{solver,diffs:true});
 if(!played.ok)return played;
 const differences=[];
 const final=diffSnapshots(data.expected.snapshot,played.state.snapshot,{tolerance});
 if(!final.ok)return fail(final.reason,`The expected snapshot cannot be compared: ${final.message}`,{path:'report.expected.snapshot'});
 if(!final.diff.empty)differences.push({kind:'final',diff:final.diff});
 if(data.expected.sequence!==undefined&&data.expected.sequence!==played.state.sequence)differences.push({kind:'sequence',expected:data.expected.sequence,actual:played.state.sequence});
 if(data.expected.steps.length!==played.entries.length)differences.push({kind:'length',expected:data.expected.steps.length,actual:played.entries.length});
 for(const step of played.entries){
  const want=data.expected.steps[step.index];
  if(!want)continue;
  if(want.outcome!==step.outcome)differences.push({kind:'outcome',index:step.index,expected:want.outcome,actual:step.outcome});
  if(!sameValue(want.diff,step.diff,tolerance))differences.push({kind:'diff',index:step.index,expected:want.diff,actual:step.diff});
 }
 return {ok:true,matches:differences.length===0,differences,replay:played};
};

/** Return a copy of a recording without free text: rule names, transaction names, entry sources, checkpoint labels and attempt messages.
 * Numbers, object and path names and rule shapes stay, because the replay needs them: rename those yourself if they are sensitive. */
export const redactRecording=(recording,options={})=>{
 if(!plain(options)||Object.keys(options).some(key=>key!=='solver'))throw new TypeError('Expected options with only solver');
 const checked=checkRecording(recording,{solver:options.solver});
 if(!checked.ok)return checked;
 // A preset instance's rule name (`preset:<id>:<instance>`) is an identifier the library made, not free text: it stays, so a redacted recording still says which preset it came from.
 const scrubName=({name,...rule})=>PRESET_NAME.test(name??'')?{...rule,name}:rule;
 const scrub=command=>{
  const next={...command};
  if(next.type==='batch'){delete next.name;next.commands=next.commands.map(scrub);}
  if(Array.isArray(next.rules))next.rules=next.rules.map(scrubName);
  return next;
 };
 const data=structuredClone(checked.recording);
 data.entries=data.entries.map(({source,...entry})=>{void source;return entry.command?{...entry,command:scrub(entry.command)}:entry;});
 data.attempts=(data.attempts??[]).map(({source,message,...attempt})=>{void source;void message;return {...attempt,command:scrub(attempt.command),message:'redacted'};});
 data.checkpoints=(data.checkpoints??[]).map((mark,i)=>({...mark,label:`checkpoint ${i+1}`}));
 data.origin.snapshot.rules=data.origin.snapshot.rules.map(scrubName);
 delete data.notes;
 if(data.diverged){const {detail,...rest}=data.diverged;void detail;data.diverged={...rest,message:'redacted'};}
 data.redacted=true;
 return {ok:true,recording:data};
};
