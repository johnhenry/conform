// Turn one committed model call into a portable command. Internal: recording and sync read the lifecycle's events through it.
import {PORTABLE} from './internal.mjs';

const idsOf=handle=>typeof handle==='string'?[handle]:handle?.ids;
const plainCopy=value=>value===undefined?undefined:structuredClone(value);
// Find the path of a reference by identity among the model's own references; a string is already a path.
const nameOf=(api,target)=>{
 if(typeof target==='string')return target;
 const walk=(node,prefix,depth=0)=>{
  if(depth>8)return undefined;
  for(const [key,value] of Object.entries(node)){
   const path=prefix?`${prefix}.${key}`:key;
   if(value===target)return path;
   if(value&&typeof value==='object'){const found=walk(value,path,depth+1);if(found)return found;}
  }
  return undefined;
 };
 try{return walk(api.refs,'');}catch{return undefined;}
};
export const targetName=nameOf;

/** Serialize the rules a call is about to add, with their add-time checks. Returns undefined when they cannot be read as data. */
export const prepare=(api,key,args)=>{
 if(key!=='add'&&key!=='replace')return undefined;
 try{return {rules:api[PORTABLE](key==='add'?args:args.slice(1))};}catch{return undefined;}
};

const stripChecks=rules=>rules.map(({checks,...rest})=>{void checks;return rest;});

/** The portable command for one successful model call, or null when no command can express it (resize, objects, reset, an unreadable reference).
 * `rules` come from `prepare`; `cleared` are the IDs `clear` removed. */
export const commandOf=(api,{key,args,rules,cleared,disable},answer)=>{
 switch(key){
  case 'edit':{
   const target=nameOf(api,args[0]);
   if(target===undefined)return null;
   return {type:'edit',target,value:plainCopy(args[1]),...(args[2]!==undefined?{options:plainCopy(args[2])}:{})};
  }
  case 'add':return rules&&answer.handle?{type:'add',rules:stripChecks(rules),assign:[...answer.handle.ids]}:null;
  case 'replace':{
   const ids=idsOf(args[0]);
   return rules&&answer.handle&&ids?{type:'replace',ids:[...ids],rules:stripChecks(rules),assign:[...answer.handle.ids]}:null;
  }
  case 'remove':{const ids=idsOf(args[0]);return ids?{type:'remove',ids:[...ids]}:null;}
  case 'enable':case 'disable':{const ids=idsOf(args[0]);return ids?{type:key,ids:[...ids]}:null;}
  case 'toggle':{
   // The direction was decided when the call ran (`disable`), before anything later in a transaction could flip the rule again.
   const ids=idsOf(args[0]);
   if(!ids||disable===undefined)return null;
   return {type:disable?'disable':'enable',ids:[...ids]};
  }
  case 'clear':return cleared?.length?{type:'remove',ids:[...cleared]}:null;
  default:return null;
 }
};
/** The attempted command with its checks, for a rejected call (the replay of an attempt must refuse for the same reason). */
export const attemptOf=(api,event)=>{
 const command=commandOf(api,event,{handle:{ids:event.key==='add'||event.key==='replace'?(event.rules??[]).map((_,i)=>`r${i+1}`):[]}});
 if(!command)return null;
 delete command.assign;
 if(event.rules&&command.rules)command.rules=event.rules;
 return command;
};
