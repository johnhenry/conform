import {setSource} from '../syntax.mjs';
import { TYPES, clone, initialModel, validate, verify, acceptedModel, labelRule, formRule } from './model.mjs';
import { createClient } from './client.mjs';
import { scenarios } from './scenarios.mjs';
import {fromSnapshot} from '../../model/layout.mjs';
import {runCode} from './code-client.mjs';
import {designCode, presetModel} from './presentation.mjs';
import {createState,reduce} from '../../model/core.mjs';
import {describeCommands} from '../../model/commands.mjs';
import {controlSpec,renderControl,readForm,commandFromValues,showProblems} from '../command-controls.mjs';
import {mountRecordingDemo} from '../recording-demo.mjs';
import {createCanvasRecording} from '../canvas-recording.mjs';
const $=selector=>document.querySelector(selector);
const storageKey='constrain-workspace-v2';
const previousKey='gss-affine-workspace-v2';
let model=initialModel(),selected='a',client=createClient();
let history=[],future=[],revision=0,pending=false,rejected,gesture,frame,comparing=false,lastMetrics;
const metrics=[];
const canvas=createCanvasRecording();
let codeDirty=false,codeTask;
// Restore before migrating so failed writes cannot lose the accepted design.
for(const key of [storageKey,previousKey]){
 try{
  const raw=localStorage.getItem(key);
  if(raw===null)continue;
  const stored=JSON.parse(raw);
  validate(stored);
  verify(stored,stored.nodes);
  model=stored;
  selected=model.nodes[0].id;
 }catch{continue;}
 if(key===previousKey){
  try{
   localStorage.setItem(storageKey,JSON.stringify(model));
   localStorage.removeItem(previousKey);
  }catch{
   $('#saved').textContent='Previous design loaded. Local migration unavailable.';
  }
 }
 break;
}
const save=()=>{try{localStorage.setItem(storageKey,JSON.stringify(model));$('#saved').textContent='Accepted design saved locally';}catch{$('#saved').textContent='Local storage unavailable; current session only';}};
const status=(state,message)=>{$('#status').dataset.state=state;$('#status').textContent=message;};
const select=id=>{selected=id;for(const card of $('#canvas').querySelectorAll('.card'))card.classList.toggle('selected',card.dataset.id===id);};
const syncRuleInputs=()=>{const type=$('#rule-type').value;$('#rule-amount').disabled=type==='share';$('#rule-ratio').disabled=type!=='distribute';};
// The generated controls: one form for every command, described from the accepted design, run on the core and applied through the usual command path.
const renderCommandControl=()=>{
  const host=$('#command-control'),made=createState(model);
  if(!made.ok){host.textContent=made.message;return;}
  const state=made.state,described=describeCommands(state);
  if(!described.ok){host.textContent=described.message;return;}
  const opened=new Set([...host.querySelectorAll('details[open]')].map(item=>item.dataset.command));
  if(!host.children.length)opened.add('edit');
  const previous=host.querySelector('select[name=target]')?.value;
  const sections=described.commands.map(description=>{
    const section=document.createElement('details'),summary=document.createElement('summary');
    section.dataset.command=description.type;section.open=opened.has(description.type);summary.textContent=description.title;
    const form=renderControl(document,controlSpec(description,{id:`${description.type}-control`}));
    section.append(summary,form);
    if(description.type==='edit'){
      const select=form.elements.target,input=form.elements.value;
      if(previous&&[...select.options].some(option=>option.value===previous))select.value=previous;
      const sync=()=>{const current=select.selectedOptions[0]?.dataset.current;input.value=current===undefined?'':String(Math.round(Number(current)*100)/100);};
      sync();select.onchange=sync;
    }
    form.onsubmit=async event=>{
      event.preventDefault();
      const out=$('#control-status'),read=commandFromValues(description,readForm(description,form));
      if(!read.ok){showProblems(description,form,read.problems);out.dataset.state='error';out.textContent=read.problems[0].message;return;}
      showProblems(description,form,[]);
      const answer=reduce(state,read.command);
      if(!answer.ok){out.dataset.state='rejected';out.textContent=`Refused (${answer.reason}): ${answer.message} Nothing changed.`;return;}
      const effect=answer.edits?.[0];
      const result=await command(answer.state.snapshot,undefined,(recording,accepted)=>recording.command(accepted,read.command));
      out.dataset.state=result.status==='accepted'?answer.outcome:'error';
      out.textContent=result.status!=='accepted'?'The design was not changed.':answer.outcome==='adjusted'&&effect?`Adjusted: asked for ${effect.requested}, accepted ${Math.round(effect.accepted*100)/100}.`:answer.outcome==='unchanged'?'Nothing changed.':'Applied.';
    };
    return section;
  });
  host.replaceChildren(...sections);
  $('#command-list').replaceChildren(...described.commands.map(c=>{
    const item=document.createElement('li');item.dataset.command=c.type;item.dataset.availability=c.availability;
    item.textContent=`${c.title}: ${c.availability==='available'?(c.validation==='simulation'?'available; whether a value is accepted needs a simulation':'available'):`unavailable. ${c.disabledReason}`}`;
    return item;
  }));
};
const render=(controls=true)=>{
  const canvas=$('#canvas');canvas.style.width=`${model.width}px`;canvas.style.height=`${model.height}px`;
  if(!model.nodes.some(n=>n.id===selected))selected=model.nodes[0].id;
  for(const card of canvas.querySelectorAll('.card'))if(!model.nodes.some(n=>n.id===card.dataset.id))card.remove();
  for(const node of model.nodes){
    let card=canvas.querySelector(`[data-id="${node.id}"]`);
    if(!card){card=document.createElement('div');card.className='card';card.dataset.id=node.id;card.tabIndex=0;card.setAttribute('role','group');card.setAttribute('aria-describedby','keyboard-help');
      const title=document.createElement('strong'),size=document.createElement('small'),handle=document.createElement('button');title.textContent=node.id.toUpperCase();handle.className='resize-handle';handle.setAttribute('aria-label',`Resize ${node.id.toUpperCase()}`);card.append(title,size,handle);canvas.append(card);
    }
    Object.assign(card.style,{left:`${node.x}px`,top:`${node.y}px`,width:`${node.width}px`,height:`${node.height}px`});
    card.querySelector('small').textContent=`${Math.round(node.width)} × ${Math.round(node.height)}`;
    card.setAttribute('aria-label',`Card ${node.id.toUpperCase()}, position ${Math.round(node.x)}, ${Math.round(node.y)}, size ${Math.round(node.width)} by ${Math.round(node.height)}`);
  }
  select(selected);
  if(controls){
    $('#canvas-width').value=model.width;$('#canvas-height').value=model.height;
    $('#undo').disabled=!history.length;$('#redo').disabled=!future.length;$('#add').disabled=model.nodes.length>=16;$('#remove').disabled=model.nodes.length<=1;
    $('#rules').replaceChildren(...model.rules.map(rule=>{
      const item=document.createElement('li');item.dataset.rule=rule.id;const label=document.createElement('div');label.textContent=`${rule.id} · ${labelRule(rule)}`;item.append(label);
      const remove=document.createElement('button');remove.className='remove-rule';remove.textContent='Remove relationship';remove.onclick=()=>command({...clone(model),rules:model.rules.filter(r=>r.id!==rule.id)});item.append(remove);return item;
    }));
    $('#model-source').textContent=JSON.stringify(model,null,2);
    renderCommandControl();
    if(!codeDirty){setSource($('#design-code'),designCode(model));$('#code-status').textContent='Code matches the accepted design.';}else $('#code-status').textContent='Unapplied draft preserved. Apply it or use the current design.';
  }
};
const clearDraft=()=>{rejected=undefined;$('#conflict').hidden=true;};
const showConflict=(draft,edit,result)=>{
  rejected={model:clone(draft),edit:clone(edit),result};$('#conflict').hidden=false;
  $('#conflict-message').textContent=!result.conflicts?.length?'No removable relationship was identified. Check the canvas size and minimum card dimensions, or discard this draft.':result.explanationComplete?'These user relationships form an irreducible conflict with the required size/bounds policy. Other conflicting sets may also exist.':'This is a candidate conflict set; the explanation budget was exhausted or explanation was deferred during the gesture.';
  $('#conflict-rules').replaceChildren(...(result.conflicts??[]).map(id=>{
    const rule=draft.rules.find(r=>r.id===id);const item=document.createElement('li'),text=document.createElement('span'),button=document.createElement('button');text.textContent=`${id}: ${rule?labelRule(rule):'relationship'} `;button.textContent=`Remove ${id} and retry draft`;button.onclick=()=>command({...clone(rejected.model),rules:rejected.model.rules.filter(r=>r.id!==id)},rejected.edit);item.append(text,button);return item;
  }));
};
const evaluate=async(draft,edit,{controls=true,persist=true,explain=true}={})=>{
  const token=++revision,started=performance.now();pending=true;
  const result=await client.run(clone(draft),edit,{explain});
  if(token!==revision)return {status:'cancelled'};
  pending=false;
  if(result.status==='accepted'){
    try{verify(draft,result.nodes);}catch(error){status('error',error.message);return {status:'error',message:error.message};}
    model=acceptedModel(draft,result.nodes);clearDraft();render(controls);if(persist)save();
    const domMs=performance.now()-started;lastMetrics={solverMs:result.elapsedMs,inputToDomMs:domMs};metrics.push(lastMetrics);if(metrics.length>500)metrics.shift();
    $('#timing').textContent=`JavaScript · worker ${result.elapsedMs.toFixed(2)} ms · input → DOM ${domMs.toFixed(2)} ms`;
    const requested=edit&&draft.nodes.find(n=>n.id===edit.id),actual=edit&&result.nodes.find(n=>n.id===edit.id),props=edit?.kind==='resize'?['width','height']:['x','y'];
    const limited=requested&&props.some(p=>Math.abs(requested[p]-actual[p])>0.05);
    status('accepted',limited?'Accepted within bounds and relationships; requested geometry was limited.':`Accepted · ${model.nodes.length} cards · ${model.rules.length} persistent relationships`);
  }else if(result.status==='rejected'){
    showConflict(draft,edit,result);status('rejected','Draft rejected. The accepted design is unchanged.');
  }else if(result.status!=='cancelled')status('error',result.message??'Engine failed; accepted design retained.');
  return result;
};
const remember=before=>{if(JSON.stringify(before)!==JSON.stringify(model)){history.push(clone(before));if(history.length>100)history.shift();future=[];}render();};
const removeGhost=()=>$('#canvas .ghost')?.remove();
const cancelGesture=()=>{
  if(!gesture)return;revision++;cancelAnimationFrame(frame);frame=undefined;model=gesture.before;gesture=undefined;pending=false;removeGhost();clearDraft();render();status('accepted','Gesture cancelled; original design restored.');
};
// Mirror an accepted change onto the live copy the canvas recording watches. `mirror(recording, acceptedDesign)` replays it as a command;
// a drag or key press has `edit`; anything else replaces the design, which ends the recording's segment (and says why).
const follow=(draft,edit,mirror)=>{
  if(!canvas.active)return;
  if(mirror)return mirror(canvas,model);
  const node=edit&&draft.nodes.find(n=>n.id===edit.id);
  if(node)return canvas.gesture(model,edit.id,edit.kind==='resize'?{width:node.width,height:node.height}:{x:node.x,y:node.y});
  canvas.replaced(model,'the design was replaced (an example, code, a card, a relationship or the canvas size changed)');
};
const command=async(draft,edit,mirror)=>{
  if(comparing)return {status:'cancelled'};
  cancelGesture();const before=clone(model);const result=await evaluate(draft,edit);if(result.status==='accepted'){remember(before);follow(draft,edit,mirror);}return result;
};
const gestureDraft=event=>{
  const draft=clone(gesture.before),node=draft.nodes.find(n=>n.id===gesture.id),dx=event.clientX-gesture.startX,dy=event.clientY-gesture.startY;
  if(gesture.kind==='resize'){node.width+=dx;node.height+=dy;}else{node.x+=dx;node.y+=dy;}
  return draft;
};
const previewGesture=event=>{
  if(!gesture)return;
  gesture.draft=gestureDraft(event);const n=gesture.draft.nodes.find(n=>n.id===gesture.id);
  let ghost=$('#canvas .ghost');if(!ghost){ghost=document.createElement('div');ghost.className='ghost';$('#canvas').append(ghost);}
  Object.assign(ghost.style,{left:`${n.x}px`,top:`${n.y}px`,width:`${Math.max(1,n.width)}px`,height:`${Math.max(1,n.height)}px`});
  if(!frame)frame=requestAnimationFrame(()=>{frame=undefined;if(gesture)evaluate(gesture.draft,{id:gesture.id,kind:gesture.kind},{controls:false,persist:false,explain:false});});
};
$('#canvas').addEventListener('focusin',event=>{const card=event.target.closest('.card');if(card&&!comparing)select(card.dataset.id);});
$('#canvas').addEventListener('pointerdown',event=>{
  const card=event.target.closest('.card');if(!card||event.button!==0||comparing||gesture)return;
  event.preventDefault();select(card.dataset.id);card.focus({preventScroll:true});
  gesture={before:clone(model),id:card.dataset.id,kind:event.target.closest('.resize-handle')?'resize':'move',startX:event.clientX,startY:event.clientY,pointer:event.pointerId};
  $('#canvas').setPointerCapture(event.pointerId);
});
$('#canvas').addEventListener('pointermove',event=>{if(gesture&&event.pointerId===gesture.pointer)previewGesture(event);});
$('#canvas').addEventListener('pointerup',async event=>{
  if(!gesture||event.pointerId!==gesture.pointer)return;
  cancelAnimationFrame(frame);frame=undefined;const current=gesture,draft=gestureDraft(event);gesture=undefined;removeGhost();
  const result=await evaluate(draft,{id:current.id,kind:current.kind});
  if(result.status!=='cancelled'){remember(current.before);save();if(result.status==='accepted')follow(draft,{id:current.id,kind:current.kind});}
});
$('#canvas').addEventListener('pointercancel',cancelGesture);
$('#canvas').addEventListener('lostpointercapture',cancelGesture);
$('#canvas').addEventListener('keydown',event=>{
  if(event.key==='Escape'){event.preventDefault();cancelGesture();return;}
  const card=event.target.closest('.card');if(!card||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)||comparing)return;
  event.preventDefault();select(card.dataset.id);const draft=clone(model),n=draft.nodes.find(n=>n.id===selected),resize=event.shiftKey||event.target.closest('.resize-handle'),amount=event.altKey?1:4;
  const prop=event.key==='ArrowLeft'||event.key==='ArrowRight'?(resize?'width':'x'):(resize?'height':'y');n[prop]+=(event.key==='ArrowLeft'||event.key==='ArrowUp'?-1:1)*amount;
  command(draft,{id:selected,kind:resize?'resize':'move'});
});
$('#undo').onclick=()=>{if(comparing)return;cancelGesture();revision++;pending=false;if(!history.length)return;future.push(clone(model));model=history.pop();clearDraft();render();save();canvas.undo(model);status('accepted','Undo restored geometry and relationships.');};
$('#redo').onclick=()=>{if(comparing)return;cancelGesture();revision++;pending=false;if(!future.length)return;history.push(clone(model));model=future.pop();clearDraft();render();save();canvas.redo(model);status('accepted','Redo restored geometry and relationships.');};
$('#add').onclick=()=>{
  const draft=clone(model);if(draft.nodes.length>=16)return;const id='abcdefghijklmnop'.split('').find(id=>!draft.nodes.some(n=>n.id===id));draft.nodes.push({id,x:40+20*draft.nodes.length,y:170,width:120,height:80});command(draft);
};
$('#remove').onclick=()=>{if(model.nodes.length<=1)return;command({...clone(model),nodes:model.nodes.filter(n=>n.id!==selected),rules:model.rules.filter(r=>![...r.expressions,...(r.total?[r.total]:[])].some(e=>Object.keys(e.terms).some(key=>key.startsWith(selected+'.'))))});};
$('#load-preset').onclick=()=>command(presetModel($('#preset').value));
$('#resize-canvas').onclick=()=>command({...clone(model),width:Number($('#canvas-width').value),height:Number($('#canvas-height').value)});
$('#discard').onclick=()=>{clearDraft();render();status('accepted','Rejected draft discarded; accepted design retained.');};
$('#rule-type').replaceChildren(...Object.entries(TYPES).map(([value,label])=>new Option(label,value)));
$('#rule-type').onchange=syncRuleInputs;syncRuleInputs();
$('#relationship-form').onsubmit=event=>{
 event.preventDefault();
 try{const input={type:$('#rule-type').value,refs:$('#rule-refs').value,amount:Number($('#rule-amount').value),ratio:$('#rule-ratio').value};
 const layout=fromSnapshot(model);const rule=formRule(layout,input);
 const answer=layout.add(rule);
 if(answer.ok)command(layout.snapshot,undefined,(recording,accepted)=>recording.run(accepted,'a relationship added',m=>{const added=m.add(formRule(m,input));if(!added.ok)throw new Error(added.message);}));
 else if(answer.category==='conflict'){command(answer.draft); }else status('error',answer.message);
 }catch(error){status('error',error.message);}
};
const statistics=values=>{const sorted=[...values].sort((a,b)=>a-b);return {samples:values.length,medianMs:sorted[Math.floor(sorted.length/2)],p95Ms:sorted[Math.ceil(sorted.length*.95)-1],maxMs:sorted.at(-1)};};
const nextFrame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
const replay=async()=>{
  if(comparing)return;cancelGesture();revision++;pending=false;comparing=true;const original=clone(model),oldSelected=selected;const report={environment:{userAgent:navigator.userAgent},semantics:'Affine property groups; strong edits, explicit preference tiers, size then position preservation',steps:[]};
  const controls=[...document.querySelectorAll('button,input,select')];controls.forEach(el=>el.disabled=true);$('#comparison-rows').replaceChildren();
  try{
    {
      const runner=createClient();let accepted=initialModel();const steps=[],samples=[];
      try{
        for(const step of scenarios){
          $('#compare-status').textContent=`${step.name}`;const draft=step.apply(accepted),started=performance.now();const result=await runner.run(draft,step.edit);
          if(result.status==='accepted'){verify(draft,result.nodes);accepted=acceptedModel(draft,result.nodes);}
          if(result.status!==(step.reject?'rejected':'accepted'))throw new Error(`unexpected ${result.status} at ${step.name}`);
          model=clone(accepted);render(false);const inputToDomMs=performance.now()-started;await nextFrame();
          steps.push({name:step.name,status:result.status,model:clone(accepted),conflicts:result.conflicts??[],solverMs:result.elapsedMs,inputToDomMs,nextFrameMs:performance.now()-started});
        }
        // Warm the exact move program, then collect repeated input changes.
        for(let i=0;i<45;i++){
          const draft=clone(accepted);draft.nodes[0].y=80+(i%20)*4;const started=performance.now();const result=await runner.run(draft,{id:'a',kind:'move'});
          if(result.status!=='accepted')throw new Error('Drag sample failed');accepted=acceptedModel(draft,result.nodes);model=clone(accepted);render(false);const domMs=performance.now()-started;await nextFrame();
          if(i>=5)samples.push({solverMs:result.elapsedMs,inputToDomMs:domMs,nextFrameMs:performance.now()-started});
        }
        Object.assign(report,{steps,drag:{solver:statistics(samples.map(s=>s.solverMs)),inputToDom:statistics(samples.map(s=>s.inputToDomMs)),nextFrameOpportunity:statistics(samples.map(s=>s.nextFrameMs))}});
      }finally{runner.dispose();}
    }
    for(const step of report.steps){
      const row=document.createElement('tr');for(const text of [step.name,step.status,`${step.solverMs.toFixed(2)} ms`]){const cell=document.createElement('td');cell.textContent=text;row.append(cell);}$('#comparison-rows').append(row);
    }
    $('#measurements').textContent=JSON.stringify(report.drag,null,2);
    $('#compare-status').textContent='Replay complete. Your design has been restored.';
    globalThis.editorReplay=report;return report;
  }catch(error){$('#compare-status').textContent=error.message;throw error;}
  finally{model=original;selected=oldSelected;comparing=false;controls.forEach(el=>el.disabled=false);render();syncRuleInputs();}
};
$('#compare').onclick=()=>replay().catch(()=>{});
$('#design-code').addEventListener('input',()=>{codeDirty=true;$('#code-status').textContent='Unapplied code draft.';});
$('#refresh-code').onclick=()=>{codeTask?.cancel();codeTask=undefined;codeDirty=false;$('#apply-code').disabled=comparing;setSource($('#design-code'),designCode(model));$('#code-status').textContent='Code matches the accepted design.';};
$('#apply-code').onclick=async()=>{
 if(comparing||codeTask)return;
 cancelGesture();const baseline=revision,source=$('#design-code').value;codeDirty=true;$('#apply-code').disabled=true;$('#code-status').textContent='Running code…';
 let task;
 try{
  task=runCode(source);codeTask=task;const result=await task.result;
  if(task!==codeTask)return;
  if(!result.ok){$('#code-status').textContent=result.message;return;}
  if(baseline!==revision||source!==$('#design-code').value){$('#code-status').textContent='Code or design changed while running. Review the draft and apply again.';return;}
  const accepted=await command(result.model);
  if(task!==codeTask||source!==$('#design-code').value)return;
  if(accepted.status==='accepted'){codeDirty=false;$('#code-status').textContent='Code applied. Undo restores the previous design.';}
  else $('#code-status').textContent=accepted.message??'Code was not applied. Accepted design retained.';
 }catch(error){$('#code-status').textContent=error.message;}
 finally{if(task===codeTask){codeTask=undefined;$('#apply-code').disabled=comparing;}}
};
window.addEventListener('pagehide',event=>{
 cancelGesture();codeTask?.cancel();
 if(!event.persisted)client.dispose();
});
render();await evaluate(clone(model));
mountRecordingDemo(document,{canvas,design:()=>clone(model)});
globalThis.workflow={get model(){return clone(model);},get pending(){return pending;},get historyLength(){return history.length;},get rejected(){return rejected;},get metrics(){return metrics;},command,replay,cancelGesture};
