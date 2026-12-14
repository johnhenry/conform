// Opt-in recording of a live model's committed edits as a portable, replayable log.
import {createState} from './core.mjs';
import {OBSERVE,OPEN,HISTORY} from './internal.mjs';
import {RECORDING,RECORDING_VERSION,createCursor} from './replay.mjs';
import {entryFromEvent} from './entries.mjs';

export {replay,checkRecording,createBugReport,verifyBugReport,redactRecording} from './replay.mjs';

const MAX_LIMIT=100000;
const OPTIONS=['limit','attempts','source','timestamps','now','solver','gestures','onRebase','schedule'];
// Folding runs in slices of this many entries per task, so no single task holds the thread for long.
const SLICE=32;

const plain=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&Object.getPrototypeOf(value)===Object.prototype;

/** Record the committed edits of a live model so they can be replayed on the pure core. Recording is opt-in: nothing is kept until you call it,
 * and `stop()` ends it. See docs/recording.md for what an entry holds, when the log is rebased (and how you are told) and how folding is scheduled.
 * @example const recorder=recordEdits(layout);layout.edit('photo',{x:40});const log=recorder.export();
 */
export const recordEdits=(model,options)=>{
 if(options!==undefined&&(!plain(options)||Object.keys(options).some(key=>!OPTIONS.includes(key))))throw new TypeError('Expected options with only '+OPTIONS.join(', '));
 const {limit=1000,attempts=false,source,timestamps=false,now=Date.now,solver,gestures='final',onRebase,schedule=queueMicrotask}=options??{};
 if(!Number.isInteger(limit)||limit<1||limit>MAX_LIMIT)throw new TypeError(`limit must be an integer from 1 to ${MAX_LIMIT}`);
 const attemptLimit=attempts===true?100:attempts===false?0:attempts?.limit;
 if(!(attempts===true||attempts===false||(plain(attempts)&&Object.keys(attempts).every(key=>key==='limit')&&Number.isInteger(attempts.limit)&&attempts.limit>=1&&attempts.limit<=1000)))throw new TypeError('attempts must be a boolean or { limit } from 1 to 1000');
 if(typeof timestamps!=='boolean'||typeof now!=='function'||!['final','updates'].includes(gestures))throw new TypeError('timestamps must be a boolean, now a function and gestures final or updates');
 if(source!==undefined&&(typeof source!=='string'||!source||source.length>128))throw new TypeError('source must be a short string');
 if(onRebase!==undefined&&typeof onRebase!=='function')throw new TypeError('onRebase must be a function');
 if(typeof schedule!=='function')throw new TypeError('schedule must be a function that accepts a task');
 const observe=model?.[OBSERVE];
 if(typeof observe!=='function')throw new TypeError('Provide a model from createLayout, createModel or createPalette');
 // The live model's history depth: a replay keeps no more undo steps than the model did.
 const historyLimit=model[HISTORY]?.on?model[HISTORY].limit:undefined;
 const begin=()=>{
  const made=createState(model.snapshot,{solver});
  if(!made.ok)throw new TypeError(`Cannot record this model: ${made.message}${made.reason==='missing-solver'?' Pass the same solver the model was created with: recordEdits(model, { solver }).':''}`);
  return made.state;
 };
 let origin,entries=[],rejected=[],marks=[],depth=0,pending=0,folded=0,rebased=0,notes=[],active=true,paused=false,frozen,currentSource=source,waiting=false,diverged,skipped=0,job;
 // A gesture changes the live values before it commits. Recording from the middle of one would start from a state the model may still leave,
 // so the origin is taken when the gesture ends (committed or cancelled). Until then the log is empty and `waiting` is true.
 const restart=()=>{
  job=undefined;
  if(model[OPEN]>0){waiting=true;origin=undefined;}
  else{waiting=false;origin=begin();}
 };
 restart();
 const stamp=()=>timestamps?{at:now()}:{};
 const tell=info=>{try{onRebase?.(structuredClone(info));}catch{/* a reporting hook never breaks the recorder */}};
 // A rebase makes the model as it is now the new origin. It is never silent: the reason, what was dropped and every checkpoint that could not be kept
 // are in `notes` and passed to `onRebase`. A checkpoint at the current position is kept (re-based onto the new origin); an earlier one cannot be.
 const rebase=reason=>{
  const lostCheckpoints=marks.filter(mark=>mark.index<entries.length).map(mark=>mark.label);
  const kept=marks.filter(mark=>mark.index>=entries.length).map(mark=>({...mark,index:0}));
  const info={reason,dropped:entries.length,lostCheckpoints};
  notes.push(info);if(notes.length>16)notes.shift();
  entries=[];rejected=[];marks=kept;depth=0;pending=0;rebased++;diverged=undefined;skipped=0;
  restart();
  tell(info);
 };
 const recount=()=>{
  depth=0;pending=0;
  for(const e of entries){
   if(e.kind==='undo'){depth-=e.steps;pending+=e.steps;}
   else if(e.kind==='redo'){pending-=e.steps;depth+=e.steps;}
   else if(e.stepped!==false){depth++;pending=0;}
  }
 };
 // Folding moves the oldest entries into the origin, at a cut after which the rest still replays from the new origin on its own.
 // It runs in slices off the edit path (see `schedule`); `export()` finishes whatever is outstanding.
 const valid=from=>{
  let down=0,up=0;
  for(let i=from;i<entries.length;i++){
   const e=entries[i];
   if(e.kind==='undo'){if(e.steps>down)return false;down-=e.steps;up+=e.steps;}
   else if(e.kind==='redo'){if(e.steps>up)return false;up-=e.steps;down+=e.steps;}
   else if(e.stepped!==false){down++;up=0;}
  }
  return true;
 };
 const target=Math.ceil(limit*.75);
 const nextCut=from=>{let cut=Math.max(from,entries.length-target);while(cut<entries.length&&!valid(cut))cut++;return cut;};
 const commitFold=work=>{
  const {cut}=work;
  origin=work.cursor.state;
  entries=entries.slice(cut);
  rejected=rejected.filter(a=>a.after>=cut).map(a=>({...a,after:a.after-cut}));
  marks=marks.filter(m=>m.index>=cut).map(m=>({...m,index:m.index-cut}));
  folded+=cut;recount();job=undefined;
 };
 // When replaying the log disagrees with the live model the evidence is the log itself: it is kept, flagged and reported, never thrown away.
 const diverge=(index,answer)=>{
  job=undefined;
  diverged={reason:answer.reason,message:String(answer.message).slice(0,1024),index,...(answer.detail?{detail:answer.detail}:{})};
  tell({diverged:true,reason:`folding could not replay entry ${index}: ${answer.message}`,dropped:0,lostCheckpoints:[],detail:{reason:answer.reason,index}});
 };
 const step=(work,budget)=>{
  if(job!==work)return;
  let done=0;
  for(;;){
   if(work.i>=work.cut){
    // Entries added meanwhile may need a later cut (an undo past it), or the log may still be over the limit.
    const next=nextCut(work.cut);
    if(next===work.cut){commitFold(work);if(entries.length>limit&&!diverged)startFold(budget===Infinity);return;}
    work.cut=next;
   }
   if(done>=budget){later(()=>step(work,SLICE));return;}
   const answer=work.cursor.apply(entries[work.i]);
   if(!answer.ok){diverge(work.i,answer);return;}
   work.i++;done++;
  }
 };
 const later=task=>{try{schedule(task);}catch{job=undefined;}};
 const startFold=now=>{
  if(job||diverged||!active)return;
  const work=job={cursor:createCursor(origin,{solver,limit:historyLimit}),cut:nextCut(0),i:0};
  if(now)step(work,Infinity);else later(()=>step(work,SLICE));
 };
 const flush=()=>{
  if(waiting||diverged||!active)return;
  if(!job&&entries.length>limit)startFold(true);
  if(job)step(job,Infinity);
 };
 const push=entry=>{
  if(diverged&&entries.length>=limit*2){skipped++;return;}
  entries.push({...entry,...(currentSource?{source:currentSource}:{}),...stamp()});
  if(entries.length>limit)startFold(false);
 };
 const handle=event=>{
  if(!active||paused)return;
  if(event.type==='idle'){if(waiting&&model[OPEN]===0){waiting=false;origin=begin();}return;}
  if(waiting)return;
  const made=entryFromEvent(event,{solver,now:()=>model.snapshot,gestures});
  if(made.skip)return;
  if(made.boundary)return rebase(`${made.boundary} cannot be expressed as a command`);
  if(made.attempt){
   if(attemptLimit>0){
    rejected.push({after:entries.length,...made.attempt,...(currentSource?{source:currentSource}:{}),...stamp()});
    if(rejected.length>attemptLimit)rejected.shift();
   }
   return;
  }
  const {entry}=made;
  if(entry.kind==='undo'||entry.kind==='redo'){
   const from=entry.kind==='undo'?depth:pending;
   if(entry.steps>from)return rebase(`${entry.kind} went past the start of the recording`);
   if(entry.kind==='undo'){depth-=entry.steps;pending+=entry.steps;}else{pending-=entry.steps;depth+=entry.steps;}
   return push(entry);
  }
  if(entry.stepped!==false){depth++;pending=0;}
  push(entry);
 };
 const unsubscribe=observe(handle);
 const stop=()=>{if(!active)return;active=false;paused=false;job=undefined;unsubscribe();};
 const snapshotText=()=>JSON.stringify(model.snapshot);
 const recorder={
  /** A detached copy of the recording so far. Plain JSON: safe to store, send or replay. Finishes any fold that is still outstanding first. */
  export:()=>{
   flush();
   return structuredClone({
    format:RECORDING,version:RECORDING_VERSION,...(historyLimit?{history:{limit:historyLimit}}:{}),origin:waiting?begin():origin,entries,
    ...(rejected.length?{attempts:rejected}:{}),...(marks.length?{checkpoints:marks}:{}),
    truncation:{folded,rebased},...(notes.length?{notes}:{}),...(diverged?{diverged:{...diverged,skipped}}:{})
   });
  },
  pause:()=>{if(!active||paused)return;paused=true;frozen=snapshotText();},
  // Edits made while paused are not in the log, so a replay across them would be wrong: the log is rebased onto the model as it is now.
  resume:()=>{if(!active||!paused)return;paused=false;if(snapshotText()!==frozen)rebase('the model changed while recording was paused');frozen=undefined;},
  stop,
  /** Drop the entries and make the model as it is now the new origin. */
  clear:()=>{if(!active)return;entries=[];rejected=[];marks=[];depth=0;pending=0;diverged=undefined;skipped=0;restart();},
  /** Name the current position so a replay can stop here: replay(recording, { to: label }). */
  checkpoint:label=>{
   if(typeof label!=='string'||!label||label.length>128)throw new TypeError('label must be a short string');
   if(!active)return;
   marks=marks.filter(m=>m.label!==label);
   marks.push({label,index:entries.length});
   if(marks.length>256)marks.shift();
  },
  get source(){return currentSource;},
  set source(value){if(value!==undefined&&(typeof value!=='string'||!value||value.length>128))throw new TypeError('source must be a short string');currentSource=value;},
  get active(){return active;},get paused(){return paused;},
  /** True while a gesture that was open when recording started has not ended: nothing is recorded until it does. */
  get waiting(){return waiting;},
  get size(){return entries.length;},
  get stats(){return {entries:entries.length,attempts:rejected.length,folded,rebased,undoable:depth,redoable:pending,diverged:diverged!==undefined,waiting};},
  [Symbol.dispose]:stop
 };
 return Object.freeze(recorder);
};
