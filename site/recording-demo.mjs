// The workspace's "Record, replay and report" section: a scripted session on a copy of the starting design is recorded with recordEdits,
// replayed on the pure core to any entry, packaged as a bug report and verified. Nothing here touches the design on the canvas.
import {createLayout,equal} from '../model/index.mjs';
import {recordEdits,replay,createBugReport,verifyBugReport} from '../model/recording.mjs';
import {initialModel} from './editor/model.mjs';

const summary=entry=>{
 if(entry.kind!=='command')return `${entry.kind} ${entry.steps} step${entry.steps===1?'':'s'}`;
 const c=entry.command;
 const gesture=entry.gesture?` (gesture, ${entry.gesture.updates} updates)`:'';
 if(c.type==='edit')return `edit ${c.target} ${JSON.stringify(c.value)}${gesture}`;
 if(c.type==='batch')return `${c.name?`"${c.name}" `:''}transaction of ${c.commands.length} commands`;
 return `${c.type} ${(c.ids??c.rules.map(rule=>rule.id??'new')).join(', ')}`;
};

/** Run the scripted session on a fresh copy of the example and return the recording. */
export const recordSession=()=>{
 const layout=createLayout.from(initialModel());
 const recorder=recordEdits(layout,{attempts:true,source:'workspace'});
 layout.edit('a',{x:92});
 const drag=layout.beginEdit('b');for(const width of [150,160,170,180])drag.update({width});drag.commit();
 layout.transaction(t=>{t.edit('c',{y:230});t.edit('c',{x:440});},{name:'Nudge C'});
 layout.undo();
 layout.add(equal(layout.object('a').width,5000));          // refused: the canvas cannot hold it
 layout.edit('a',{x:100});                                   // a new edit after the undo: the undone transaction can no longer be redone
 recorder.checkpoint('after the drag');
 const log=recorder.export();
 recorder.stop();
 return log;
};

export const mountRecordingDemo=(root,{canvas,design}={})=>{
 const $=selector=>root.querySelector(selector);
 let log,report;
 const status=text=>{$('#recording-status').textContent=text;};
 const show=()=>{
  const played=replay(log,{diffs:true});
  const rows=log.entries.map((entry,index)=>{
   const step=played.entries[index],row=document.createElement('tr');
   for(const text of [String(index+1),summary(entry),step.outcome,step.diff?.paths.join(', ')||'none']){const cell=document.createElement('td');cell.textContent=text;row.append(cell);}
   return row;
  });
  $('#recording-rows').replaceChildren(...rows);
  $('#replay-to').max=String(log.entries.length);$('#replay-to').value=String(log.entries.length);
  $('#recording-attempts').textContent=log.attempts?.length?`${log.attempts.length} rejected attempt${log.attempts.length===1?'':'s'}, kept apart from the entries: ${log.attempts.map(a=>`${a.command.type} refused as ${a.reason} after entry ${a.after}`).join('; ')}.`:'No rejected attempts.';
 };
 // The canvas recording: the same table, replay, report and verify buttons, over what the user actually did on the canvas.
 const canvasButtons=()=>{$('#record-canvas').textContent=canvas.active?'Stop recording the canvas':'Start recording the canvas';$('#show-canvas').disabled=false;};
 if(canvas){
  $('#record-canvas').onclick=()=>{
   if(canvas.active){canvas.stop();status('Recording stopped. Show the canvas recording to replay it.');}
   else{canvas.start(design());status('Recording the canvas. Move, resize and edit cards, add relationships, undo; then show the recording.');}
   canvasButtons();
  };
  $('#show-canvas').onclick=()=>{
   const seen=canvas.snapshot();
   if(!seen.log)return status('Start recording the canvas first.');
   log=seen.log;report=undefined;$('#report-text').value='';show();
   const ended=seen.segments.length?` ${seen.segments.length} earlier segment${seen.segments.length===1?'':'s'} ended: ${seen.segments.map(item=>item.reason).join('; ')}.`:'';
   const rebased=seen.rebases.length?` Rebased: ${seen.rebases.join('; ')}.`:'';
   status(`Canvas recording: ${log.entries.length} entries in the current segment.${ended}${rebased}`);
   globalThis.recordingDemo.canvas=seen;
  };
  canvasButtons();
 }
 $('#record-sample').onclick=()=>{
  log=recordSession();report=undefined;$('#report-text').value='';show();
  status(`Recorded ${log.entries.length} entries from the starting design. Replay to any entry, then create a bug report.`);
 };
 $('#replay-button').onclick=()=>{
  if(!log)return status('Record a session first.');
  const to=Number($('#replay-to').value),played=replay(log,{to,diffs:true});
  if(!played.ok)return status(`Replay stopped at entry ${played.detail.index+1}: ${played.message}`);
  const a=played.values.a;
  status(`Replayed ${played.applied} of ${log.entries.length} entries: card A at x ${Math.round(a.x)}, width ${Math.round(a.width)}. ${played.history.undo} undoable, ${played.history.redo} redoable.`);
  globalThis.recordingDemo.lastReplay=played;
 };
 $('#make-report').onclick=()=>{
  if(!log)return status('Record a session first.');
  const made=createBugReport(log,{title:'Workspace sample session'});
  if(!made.ok)return status(`Could not create a report: ${made.message}`);
  report=made.report;$('#report-text').value=JSON.stringify(report,null,2);
  status(`Report created. ${report.warnings[0]}`);
 };
 $('#verify-report').onclick=()=>{
  let parsed;
  try{parsed=JSON.parse($('#report-text').value);}catch{return status('The report is not valid JSON.');}
  const checked=verifyBugReport(parsed);
  if(!checked.ok)return status(`The report cannot be checked: ${checked.reason}: ${checked.message}`);
  status(checked.matches?'The report matches: the final state and every intermediate diff are reproduced.':`The report differs: ${checked.differences.map(d=>d.kind+(d.index!==undefined?` at entry ${d.index+1}`:'')).join(', ')}.`);
  globalThis.recordingDemo.lastVerification=checked;
 };
 globalThis.recordingDemo={get log(){return log;},get report(){return report;},lastReplay:undefined,lastVerification:undefined,canvas:undefined};
};
