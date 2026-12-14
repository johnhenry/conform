// Turn the lifecycle's events into log entries. Internal: shared by the recorder and by sync.
import {createState,reduce} from './core.mjs';
import {diffSnapshots} from './diff.mjs';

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

