// Opt-in recording of a live model's committed edits as a portable, replayable log.
import {createState,reduce} from './core.mjs';
import {OBSERVE} from './internal.mjs';
import {diffSnapshots} from './diff.mjs';
import {RECORDING,RECORDING_VERSION,createCursor} from './replay.mjs';

export {replay,checkRecording,createBugReport,verifyBugReport,redactRecording} from './replay.mjs';

const MAX_LIMIT=100000;
const OPTIONS=['limit','attempts','source','timestamps','now','solver','gestures'];

const plain=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&Object.getPrototypeOf(value)===Object.prototype;

/** Turn one lifecycle event into what a log keeps: an entry, a rejected attempt, or a boundary the commands cannot express.
 * `now` reads the model's snapshot after the event. Shared by the recorder and by sync. */
export const entryFromEvent=(event,{solver,now,gestures='final'}={})=>{
 const stepped=event.historyOn&&event.stepped===false?{stepped:false}:{};
 const unchanged=event.stepped===false&&event.historyOn;
 switch(event.type){
  case 'op':
   if(!event.command)return {boundary:event.key};
   return {entry:{kind:'command',command:event.command,outcome:event.outcome,...(unchanged?stepped:{})}};
  case 'transaction':{
   if(event.rejected){
    const commands=event.ops.map(op=>op.command);
    if(!commands.length||commands.some(c=>!c))return {skip:true};
    return {attempt:{command:{type:'batch',commands,...(event.name?{name:event.name}:{})},reason:event.reason,category:event.category,message:event.message}};
   }
   if(!event.ops.length)return {skip:true};
   const commands=event.ops.map(op=>op.command);
   if(commands.some(c=>!c))return {boundary:'transaction'};
   const command=commands.length===1&&!event.name?commands[0]:{type:'batch',commands,...(event.name?{name:event.name}:{})};
   return {entry:{kind:'command',command,...(unchanged?stepped:{})}};
  }
  case 'attempt':return {attempt:{command:event.command,reason:event.reason,category:event.category,message:event.message}};
  case 'travel':return {entry:{kind:event.key,steps:event.steps}};
  case 'gesture':{
   if(event.target===undefined)return {boundary:'gesture'};
   const edit=([value,override])=>({type:'edit',target:event.target,value,...((override??event.options)!==undefined?{options:override??event.options}:{})});
   const last=edit(event.updates.at(-1));
   let verified=false;
   if(gestures==='final'){
    // The last accepted update stands for the whole gesture only when replaying it alone from the gesture's start reaches the same state.
    try{
     const start=createState(event.start,{solver});
     if(start.ok){
      const result=reduce(start.state,last,{solver});
      const diff=result.ok?diffSnapshots(result.state.snapshot,now(),{tolerance:1e-6}):null;
      verified=!!(diff?.ok&&diff.diff.empty);
     }
    }catch{verified=false;}
   }
   if(verified)return {entry:{kind:'command',command:last,gesture:{updates:event.updates.length},...(unchanged?stepped:{})}};
   if(event.updates.length>256)return {boundary:'gesture'};
   return {entry:{kind:'command',command:{type:'batch',commands:event.updates.map(edit)},gesture:{updates:event.updates.length,expanded:true},...(unchanged?stepped:{})}};
  }
  default:return {skip:true};
 }
};

/** Record the committed edits of a live model so they can be replayed on the pure core. Recording is opt-in: nothing is kept until you call it,
 * and `stop()` ends it. See docs/recording.md for what an entry holds and when the log is rebased.
 * @example const recorder=recordEdits(layout);layout.edit('photo',{x:40});const log=recorder.export();
 */
export const recordEdits=(model,options)=>{
 if(options!==undefined&&(!plain(options)||Object.keys(options).some(key=>!OPTIONS.includes(key))))throw new TypeError('Expected options with only '+OPTIONS.join(', '));
 const {limit=1000,attempts=false,source,timestamps=false,now=Date.now,solver,gestures='final'}=options??{};
 if(!Number.isInteger(limit)||limit<1||limit>MAX_LIMIT)throw new TypeError(`limit must be an integer from 1 to ${MAX_LIMIT}`);
 const attemptLimit=attempts===true?100:attempts===false?0:attempts?.limit;
 if(!(attempts===true||attempts===false||(plain(attempts)&&Object.keys(attempts).every(key=>key==='limit')&&Number.isInteger(attempts.limit)&&attempts.limit>=1&&attempts.limit<=1000)))throw new TypeError('attempts must be a boolean or { limit } from 1 to 1000');
 if(typeof timestamps!=='boolean'||typeof now!=='function'||!['final','updates'].includes(gestures))throw new TypeError('timestamps must be a boolean, now a function and gestures final or updates');
 if(source!==undefined&&(typeof source!=='string'||!source||source.length>128))throw new TypeError('source must be a short string');
 const observe=model?.[OBSERVE];
 if(typeof observe!=='function')throw new TypeError('Provide a model from createLayout, createModel or createPalette');
 const begin=()=>{
  const made=createState(model.snapshot,{solver});
  if(!made.ok)throw new TypeError(`Cannot record this model: ${made.message}${made.reason==='missing-solver'?' Pass the same solver the model was created with: recordEdits(model, { solver }).':''}`);
  return made.state;
 };
 let origin=begin(),entries=[],rejected=[],marks=[],depth=0,pending=0,folded=0,rebased=0,notes=[],active=true,paused=false,frozen,currentSource=source;
 const stamp=()=>timestamps?{at:now()}:{};
 const rebase=reason=>{
  notes.push({reason,dropped:entries.length});if(notes.length>16)notes.shift();
  origin=begin();entries=[];rejected=[];marks=[];depth=0;pending=0;rebased++;
 };
 // Fold the oldest entries into the origin, at a cut after which the rest still replays from the new origin on its own.
 const fold=()=>{
  const target=Math.ceil(limit*.75);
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
  let cut=entries.length-target;
  while(cut<entries.length&&!valid(cut))cut++;
  const cursor=createCursor(origin,{solver});
  for(let i=0;i<cut;i++)if(!cursor.apply(entries[i]).ok)return rebase('bound');
  origin=cursor.state;
  entries=entries.slice(cut);
  rejected=rejected.filter(a=>a.after>=cut).map(a=>({...a,after:a.after-cut}));
  marks=marks.filter(m=>m.index>=cut).map(m=>({...m,index:m.index-cut}));
  folded+=cut;
  // Depth and redo are what the kept entries leave over; recompute them from scratch.
  depth=0;pending=0;
  for(const e of entries){
   if(e.kind==='undo'){depth-=e.steps;pending+=e.steps;}
   else if(e.kind==='redo'){pending-=e.steps;depth+=e.steps;}
   else if(e.stepped!==false){depth++;pending=0;}
  }
 };
 const push=entry=>{
  entries.push({...entry,...(currentSource?{source:currentSource}:{}),...stamp()});
  if(entries.length>limit)fold();
 };
 const handle=event=>{
  if(!active||paused)return;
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
 const stop=()=>{if(!active)return;active=false;paused=false;unsubscribe();};
 const snapshotText=()=>JSON.stringify(model.snapshot);
 const recorder={
  /** A detached copy of the recording so far. Plain JSON: safe to store, send or replay. */
  export:()=>structuredClone({
   format:RECORDING,version:RECORDING_VERSION,origin,entries,
   ...(rejected.length?{attempts:rejected}:{}),...(marks.length?{checkpoints:marks}:{}),
   truncation:{folded,rebased},...(notes.length?{notes}:{})
  }),
  pause:()=>{if(!active||paused)return;paused=true;frozen=snapshotText();},
  // Edits made while paused are not in the log, so a replay across them would be wrong: the log is rebased onto the model as it is now.
  resume:()=>{if(!active||!paused)return;paused=false;if(snapshotText()!==frozen)rebase('the model changed while recording was paused');frozen=undefined;},
  stop,
  /** Drop the entries and make the model as it is now the new origin. */
  clear:()=>{if(!active)return;origin=begin();entries=[];rejected=[];marks=[];depth=0;pending=0;},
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
  get size(){return entries.length;},
  get stats(){return {entries:entries.length,attempts:rejected.length,folded,rebased,undoable:depth,redoable:pending};},
  [Symbol.dispose]:stop
 };
 return Object.freeze(recorder);
};
