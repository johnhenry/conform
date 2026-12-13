import {setSource} from './syntax.mjs';
import {showSolverSource} from './solver-source.mjs';
import {runCode} from './editor/code-client.mjs';
import {createPlayback} from './physics-playback.mjs';
import { toScene } from './scene-model.mjs';
import { renderGuide } from './extension-guides.mjs';
import { showStylesheet } from './extension-styles.mjs';

const point=(x,y,fixed=false)=>({x,y,fixed,min:fixed?[x,y]:[-10,-10],max:fixed?[x,y]:[10,10]});
const presets={
 packing:{kind:'packing',width:480,height:300,gap:8,budget:100000,items:[{id:'A',width:180,height:100},{id:'B',width:120,height:140},{id:'C',width:150,height:90},{id:'D',width:100,height:80},{id:'E',width:90,height:80}]},
 diagram:{direction:'RIGHT',nodes:['Input','Parse','Validate','Solve','Render','Report'].map(id=>({id,width:85,height:45})),edges:[['Input','Parse'],['Parse','Validate'],['Validate','Solve'],['Solve','Render'],['Validate','Report'],['Solve','Report']].map(([source,target],i)=>({id:`e${i}`,source,target}))},
 quadratic:{kind:'quadratic',variables:3,targets:[{coefficients:[1,0,0],target:180,weight:1},{coefficients:[0,1,0],target:150,weight:2},{coefficients:[0,0,1],target:100,weight:1}],constraints:[{coefficients:[1,1,1],bound:360,equality:true},...[0,1,2].map(i=>({coefficients:[0,1,2].map(j=>i===j?-1:0),bound:-40,equality:false}))]},
 nonlinear:{kind:'nonlinear',points:[point(0,0,true),point(3,1),point(1,3)],distances:[{a:0,b:1,length:4},{a:0,b:2,length:3}],angles:[{a:1,vertex:0,b:2,radians:Math.PI/2}],iterations:10000,tolerance:0.001},
 physics:{gravity:{x:0,y:-9.81},steps:180,dt:1/60,bodies:[{id:'floor',x:0,y:-0.5,width:14,height:1,fixed:true},...Array.from({length:5},(_,i)=>({id:`box${i}`,x:(i%2)*0.4,y:1+i*1.4,width:1,height:1,fixed:false})),{id:'moving',x:-4,y:4,width:1,height:1,fixed:false,impulse:{x:2,y:0}}]},
};
const descriptions={packing:'Choose positions that keep rectangles apart. CSS can lay out rows; it does not search arbitrary arrangements.',diagram:'Choose graph layers and route orthogonal edges around nodes. CSS can display the result, but does not perform graph layout.',quadratic:'Share a fixed budget while minimizing weighted squared deviations. The affine API uses absolute-error priorities; this is a separate convex objective.',nonlinear:'Fit lengths and a signed angle using bounded point coordinates. Change the initial guess to explore local convergence.',physics:'Advance moving bodies under gravity, contacts, and an impulse. Coordinates are meters with y upward; the renderer converts them to screen coordinates.'};
const mountSolver=(root,family)=>{
const $=selector=>root.querySelector(selector.replace(/#([a-z-]+)/g,'[data-control="$1"]'));
let timer;
let revision=0,runner,request=0,lastResult;
let acceptedScene,codeTask,codeDirty=false;
const modelCode=()=>`const model = ${$('#model').value};`;
showStylesheet($('#stylesheet-source'));
const reportState=(state,message)=>{
 lastResult={status:state,revision,message};$('#status').dataset.status=state;$('#status').textContent=message;$('#output').textContent=JSON.stringify(lastResult,null,2);
};
const edit=(jsonChanged=true)=>{clearTimeout(timer);player.clear();revision++;request++;runner?.cancel();reportState('ready','Ready. The preview retains the last accepted result.');if(!jsonChanged)return;if(codeDirty)$('#solver-code-status').textContent='Unapplied code preserved; JSON has changed.';else{setSource($('#solver-code'),modelCode());$('#solver-code-status').textContent='Code matches the current JSON.';}};
const reset=()=>{edit();$('#model').value=JSON.stringify(presets[family],null,2);$('#description').textContent=descriptions[family];renderGuide($('#family-guide'),family);showSolverSource(family,root);$('#physics-playback').hidden=family!=='physics';if(!codeDirty)setSource($('#solver-code'),modelCode());};
const schedule=()=>{
 clearTimeout(timer);
 if(!$('#live').checked)return;
 reportState('ready','Waiting for edits to finish…');
 timer=setTimeout(()=>run(),400);
};
$('#live').onchange=()=>{clearTimeout(timer);if($('#live').checked)schedule();else reportState('ready','Manual mode. Run model to refresh.');};
$('#reset').onclick=()=>{reset();schedule();};
for(const id of ['#model','#timeout'])$(id).oninput=()=>{edit(id==='#model');schedule();};
$('#cancel').addEventListener('click',()=>{clearTimeout(timer);codeTask?.cancel();player.pause();request++;runner?.cancel();reportState('cancelled','Cancelled. Last accepted preview retained.');});
$('#failure').addEventListener('click',()=>{reset();const m=JSON.parse($('#model').value);if(family==='packing')m.width=100;if(family==='diagram')m.edges[0].target='missing';if(family==='quadratic')m.constraints.push({coefficients:[1,1,1],bound:100,equality:true});if(family==='nonlinear')m.distances[0].length=100;if(family==='physics')m.dt=1;$('#model').value=JSON.stringify(m,null,2);if(!codeDirty)setSource($('#solver-code'),modelCode());schedule();});
const svg=(name,attrs,text)=>{const el=document.createElementNS('http://www.w3.org/2000/svg',name);for(const [k,v]of Object.entries(attrs))el.setAttribute(k,String(v));if(text!==undefined)el.textContent=text;$('#view').append(el);return el;};
const draw=(family,result)=>{
 const scene=acceptedScene;
 $('#view').replaceChildren();$('#view').setAttribute('viewBox',`0 0 ${scene.width} ${scene.height}`);
 for(const points of scene.lines)svg('path',{d:points.map((p,i)=>`${i?'L':'M'}${p.x},${p.y}`).join(' ')});
 for(const n of scene.nodes){const transform=`rotate(${n.angle*180/Math.PI} ${n.x+n.width/2} ${n.y+n.height/2})`;svg('rect',{x:n.x,y:n.y,width:n.width,height:n.height,rx:2,transform});svg('text',{x:n.x+3,y:n.y+14,transform},n.label);}
 $('#caption').textContent=`${family} / accepted revision ${result.revision}. ${result.message??'Positions satisfy the supplied rectangle bounds and separations.'}`;
};
const player=createPlayback({
 draw:frame=>{acceptedScene=frame.scene;draw('physics',{revision:frame.revision,message:`Playback at ${frame.seconds.toFixed(2)} simulated seconds`});$('#scene-source').textContent=JSON.stringify(acceptedScene,null,2);},
 changed:({ready,playing,time,duration})=>{$('#physics-play').textContent=playing?'Pause':'Play simulation';$('#physics-play').setAttribute('aria-pressed',String(playing));$('#physics-restart').disabled=!ready;$('#physics-time').disabled=!ready;$('#physics-time').max=duration;$('#physics-time').value=time;$('#physics-clock').textContent=`${time.toFixed(2)} / ${duration.toFixed(2)} s`;},
});
$('#physics-play').onclick=()=>{if(player.playing)player.pause();else if(player.ready)player.play();else run({play:true});};
$('#physics-restart').onclick=()=>player.seek(0);
$('#physics-time').oninput=()=>player.seek(Number($('#physics-time').value));
document.addEventListener('visibilitychange',()=>{if(document.hidden)player.pause();});
const run=async({play=false}={})=>{
 clearTimeout(timer);player.clear();
 const started=performance.now();let phase='engine';
 const id=++request,currentRevision=revision;runner?.dispose();let model;
 try{model=JSON.parse($('#model').value);if(['packing','quadratic','nonlinear'].includes(family)&&model.kind!==family)throw new Error('Model kind must match the selected family');}catch(error){reportState('invalid-model',error.message);return;}
 reportState('running','Loading and solving in an isolated worker…');
 try{
 const module=await (family==='diagram'?import('../extensions/diagram.mjs'):family==='physics'?import('../extensions/physics.mjs'):import('../extensions/geometry.mjs'));
 if(id!==request||currentRevision!==revision)return;
 runner=family==='diagram'?module.createDiagramRunner():family==='physics'?module.createPhysicsRunner():module.createGeometryRunner();
 const result=await runner.run(family==='physics'?{...model,record:true}:model,{revision:currentRevision,timeoutMs:Number($('#timeout').value)});
 if(id!==request||currentRevision!==revision)return;
 if(['feasible','optimal','simulated'].includes(result.status)){
   phase='validation';
   const scene=toScene(family,model,result);
   if(id!==request||currentRevision!==revision)return;
   if(family==='physics'){
    const frames=result.frames.map(frame=>({...frame,revision:currentRevision,scene:toScene('physics',{...model,steps:frame.step},{status:'simulated',bodies:frame.bodies,seconds:frame.seconds})}));
    player.load(frames);if(!play)player.seek(result.seconds);
   }
   acceptedScene=scene;
   $('#scene-source').textContent=JSON.stringify(scene,null,2);
 }
 if(currentRevision===revision&&['feasible','optimal','simulated'].includes(result.status))draw(family,result);
 result.pipelineElapsedMs=performance.now()-started;lastResult=result;const {frames,...summary}=result;$('#output').textContent=JSON.stringify({...summary,...(frames?{recordedFrames:frames.length}:{})},null,2);$('#status').dataset.status=result.status;$('#status').textContent=`${result.status.toUpperCase()} · ${result.elapsedMs.toFixed(1)} ms engine / ${result.pipelineElapsedMs.toFixed(1)} ms total · revision ${result.revision}`;
 if(play&&family==='physics'&&result.status==='simulated')player.play();
 }catch(error){if(id!==request||currentRevision!==revision)return;lastResult={status:'error',phase,revision:currentRevision,message:error.message};$('#output').textContent=JSON.stringify(lastResult,null,2);$('#status').textContent=`Rejected: ${error.message}. Previous scene retained.`;$('#status').dataset.status='error';}
};
$('#solver-code').addEventListener('input',()=>{codeDirty=true;$('#solver-code-status').textContent='Unapplied code draft.';});
$('#refresh-solver-code').onclick=()=>{codeTask?.cancel();codeTask=undefined;$('#run-code').disabled=false;codeDirty=false;setSource($('#solver-code'),modelCode());$('#solver-code-status').textContent='Code matches the current JSON.';};
$('#run-code').onclick=async()=>{
 if(codeTask)return;
 clearTimeout(timer);
 const baseline=revision,source=$('#solver-code').value;codeDirty=true;$('#run-code').disabled=true;$('#solver-code-status').textContent='Building model…';
 let task;
 try{
  task=runCode(source,()=>new Worker(new URL('./solver-code.worker.mjs',import.meta.url),{type:'module'}));
  codeTask=task;
  const result=await task.result;
  if(task!==codeTask)return;
  if(!result.ok){$('#solver-code-status').textContent=result.message;return;}
  if(baseline!==revision||source!==$('#solver-code').value){$('#solver-code-status').textContent='Code or JSON changed while running. Review and run again.';return;}
  $('#model').value=JSON.stringify(result.model,null,2);edit();codeDirty=false;
  const applied=revision;
  $('#solver-code-status').textContent='Code applied to JSON. Running selected solver…';await run();
  if(codeTask!==task||revision!==applied||source!==$('#solver-code').value)return;
  $('#solver-code-status').textContent=`Model evaluated: ${lastResult?.status??'cancelled'}. See solver diagnostics.`;
 }catch(error){$('#solver-code-status').textContent=error.message;}
 finally{if(task===codeTask){codeTask=undefined;$('#run-code').disabled=false;}}
};
$('#run').addEventListener('click',run);reset();
window.addEventListener('pagehide',()=>{clearTimeout(timer);request++;player.pause();runner?.dispose();codeTask?.cancel();});
return {run,get result(){return lastResult;},get scene(){return acceptedScene;}};
};
globalThis.solverLabs=Object.fromEntries([...document.querySelectorAll('.solver-family[data-family]')].map(root=>[root.dataset.family,mountSolver(root,root.dataset.family)]));
