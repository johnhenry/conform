// Records the real canvas session of the workspace. The canvas edits snapshots through a worker, so there is no live model to observe:
// a copy of the accepted design is kept beside it as a live model, every accepted change is mirrored onto that copy, and `recordEdits` watches the copy.
// A change the copy cannot express as a command (a preset, code, adding or deleting a card, resizing the canvas) ends the current segment and starts the next one
// from the accepted design, and the reason is kept: nothing is dropped silently. After every mirrored change the copy is compared with the canvas; a difference ends the segment too.
import {createLayout} from '../model/index.mjs';
import {recordEdits} from '../model/recording.mjs';

// A portable command, replayed on the live copy. Commands that compose rules from data (add, replace) are not: the copy cannot take them, and the segment ends.
const run=(m,command)=>{
 switch(command.type){
  case 'edit':{const answer=m.edit(command.target,command.value);if(!answer.ok)throw new Error(answer.message);return;}
  case 'remove':case 'enable':case 'disable':{const answer=m[command.type]({ids:command.ids});if(!answer.ok)throw new Error(answer.message);return;}
  case 'batch':{const answer=m.transaction(t=>{for(const inner of command.commands)run(t,inner);},command.name?{name:command.name}:undefined);if(!answer.ok)throw new Error(answer.message);return;}
  default:throw new Error(`a ${command.type} command composes rules from data`);
 }
};
const near=(a,b)=>Math.abs(a-b)<1e-3;
const same=(snapshot,model)=>snapshot.nodes.length===model.nodes.length&&snapshot.rules.length===model.rules.length&&snapshot.nodes.every((node,i)=>['x','y','width','height'].every(key=>near(node[key],model.nodes[i][key])))&&snapshot.width===model.width&&snapshot.height===model.height;

export const createCanvasRecording=()=>{
 let mirror,recorder,active=false,segments=[],rebases=[];
 const begin=model=>{
  mirror=createLayout.from(structuredClone(model));
  rebases=[];
  recorder=recordEdits(mirror,{attempts:true,source:'canvas',limit:2000,onRebase:info=>rebases.push(info.reason)});
 };
 const end=reason=>{segments.push({reason,log:recorder.export(),rebases});recorder.stop();};
 const adopt=(model,reason)=>{if(!active)return;end(reason);begin(model);};
 const mirrored=(model,reason,run)=>{
  if(!active)return;
  try{run(mirror);}catch(error){adopt(model,`${reason}: the recorded copy could not follow (${error.message})`);return;}
  if(!same(mirror.snapshot,model))adopt(model,`${reason}: the recorded copy differed from the canvas`);
 };
 return {
  get active(){return active;},
  /** Start from the accepted design. */
  start:model=>{if(active)return;active=true;segments=[];begin(model);},
  stop:()=>{if(!active)return;end('recording stopped');active=false;},
  /** A move or resize that was dragged: one gesture on the copy. `patch` is what the draft asked for. */
  gesture:(model,id,patch)=>mirrored(model,'a drag',m=>{const g=m.beginEdit(id);g.update(patch);g.commit();}),
  /** A single edit (the keyboard, the generated control). */
  edit:(model,target,value)=>mirrored(model,'an edit',m=>{const answer=m.edit(target,value);if(!answer.ok)throw new Error(answer.message);}),
  /** A portable command from the generated controls. */
  command:(model,command)=>mirrored(model,`the ${command.type} control`,m=>run(m,command)),
  /** Run any mirrored operation (adding a rule through the form, for example). */
  run:(model,reason,fn)=>mirrored(model,reason,fn),
  undo:model=>mirrored(model,'undo',m=>{if(!m.canUndo)throw new Error('nothing to undo in the recording');m.undo();}),
  redo:model=>mirrored(model,'redo',m=>{if(!m.canRedo)throw new Error('nothing to redo in the recording');m.redo();}),
  /** The design was replaced in a way commands cannot express. */
  replaced:(model,reason)=>adopt(model,reason),
  /** The current segment's log, and the segments that ended before it. */
  snapshot:()=>({log:recorder?.export(),segments:segments.map(({reason,log,rebases:r})=>({reason,entries:log.entries.length,rebases:[...r]})),rebases:[...rebases]})
 };
};
