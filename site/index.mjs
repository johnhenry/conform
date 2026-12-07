import { compile, register } from '../browser/index.mjs';
import { LayoutEngine } from '../dist/wasm/gss_layout.js';
import { separationRules } from '../planners/shelf.mjs';
import metrics from '../dist/metrics.json';
import { registration as instruments } from './instruments.mjs';

const $ = selector => document.querySelector(selector);
const stage=$('#stage');
const copy=value=>JSON.parse(JSON.stringify(value));
const initial=()=>({width:760,planning:false,nodes:[{id:'a',x:36,y:45},{id:'b',x:230,y:45},{id:'c',x:420,y:205}],rules:[]});
let state=initial(), selected='a', history=[], registration=null, committed=null, revision=0, abort, running=false, requested=false, nextId=1, mode='css';
const control=()=>registration?.controllers[0];
const status=(kind,text)=>{mode=kind;$('#status').dataset.state=kind;$('#status').textContent=text;};
const release=()=>{registration?.();registration=null;committed=null;$('#geometry').textContent='Native CSS baseline';$('#inspection').textContent='';$('#residuals').replaceChildren();};
const checkpoint=()=>{history.push(copy(state));if(history.length>40)history.shift();};
const select=id=>{selected=id;for(const node of stage.children)node.setAttribute('aria-pressed',String(node.dataset.id===id));$('#from').value=id;};
const ruleText=rule=>{
  const strength=rule.strength==='required'?'':` !${rule.strength}(${rule.weight})`;
  if(rule.kind==='conflict')return `${rule.from}.width >= root.width + 100px${strength};`;
  if(rule.kind==='ratio')return `${rule.from}.width == 2 * ${rule.to}.width${strength};`;
  const arg=['beside','above','below'].includes(rule.kind)?', gap: 20px':rule.kind==='contain'?', padding: 16px':'';
  return `${rule.kind}(${rule.from}, ${rule.to}${arg})${strength};`;
};
const render=()=>{
  const ids=[...stage.children].map(n=>n.dataset.id);
  if(ids.length!==state.nodes.length||ids.some(id=>!state.nodes.some(n=>n.id===id)))release();
  for(const el of [...stage.children])if(!state.nodes.some(n=>n.id===el.dataset.id))el.remove();
  for(const node of state.nodes)if(!stage.querySelector(`[data-id="${node.id}"]`)){
    const el=document.createElement('button');el.className='object';el.dataset.id=node.id;const name=document.createElement('span');name.textContent=node.id.toUpperCase();const note=document.createElement('small');note.textContent='RELATIONSHIP OBJECT';el.append(name,note);stage.append(el);
  }
  for(const el of stage.children)el.setAttribute('aria-label',`Object ${el.dataset.id.toUpperCase()}; arrow keys suggest a position`);
  if(!state.nodes.some(n=>n.id===selected))selected=state.nodes[0].id;
  for(const id of ['from','to']){const old=$(`#${id}`).value;$(`#${id}`).replaceChildren(...state.nodes.map(n=>new Option(n.id.toUpperCase(),n.id)),...(id==='to'?[new Option('Canvas','root')]:[]));if([...$(`#${id}`).options].some(o=>o.value===old))$(`#${id}`).value=old;}
  select(selected);if($('#to').value===selected)$('#to').value=state.nodes.find(n=>n.id!==selected)?.id??'root';
  stage.style.width=`${state.width}px`;$('#width').value=state.width;$('#width-label').value=`${state.width}px`;$('#planning').checked=state.planning;
  $('#add').disabled=state.nodes.length>=8;$('#remove').disabled=state.nodes.length<=1;$('#undo').disabled=!history.length;
  $('#rules').replaceChildren(...state.rules.map(rule=>{const li=document.createElement('li'),code=document.createElement('code'),button=document.createElement('button');code.textContent=ruleText(rule);button.textContent='Remove';button.setAttribute('aria-label',`Remove rule ${rule.id}`);button.onclick=()=>{checkpoint();state.rules=state.rules.filter(r=>r.id!==rule.id);update();};li.append(code,button);return li;}));
  if(!state.rules.length){const li=document.createElement('li');li.textContent='No relationships yet. Add one to connect objects.';$('#rules').append(li);}
};
const measure=()=>{
  const origin=stage.getBoundingClientRect(),boxes={};
  for(const n of state.nodes){const r=stage.querySelector(`[data-id="${n.id}"]`).getBoundingClientRect();boxes[n.id]={inline_start:r.left-origin.left,block_start:r.top-origin.top,inline_size:r.width,block_size:r.height};}
  return {root:{inline_start:0,block_start:0,inline_size:origin.width,block_size:origin.height},boxes,rem:parseFloat(getComputedStyle(document.documentElement).fontSize),em:parseFloat(getComputedStyle(stage).fontSize),viewport_inline_size:innerWidth,viewport_block_size:innerHeight};
};
const makeSource=(candidate)=>{
  const plan=candidate?.placements;
  return `@layout #stage positioned explicit {\n${state.nodes.map(n=>`  ${n.id}: one(> [data-id="${n.id}"]);`).join('\n')}
${state.nodes.map(n=>`  output ${n.id}.x; output ${n.id}.y; output ${n.id}.width; output ${n.id}.height;
  contain(${n.id}, root, padding: 16px);
  ${n.id}.width >= 64px; ${n.id}.height >= 56px;
  size-${n.id}: ${n.id}.width == 150px !medium;
  height-${n.id}: ${n.id}.height == max(4em, min(12vh, 96px)) !strong;
  x-${n.id}: ${n.id}.x == ${n.x}px !weak;
  y-${n.id}: ${n.id}.y == ${n.y}px !weak;`).join('\n')}
${plan?plan.map(p=>`  ${p.id}.width == ${p.width}px; ${p.id}.height == ${p.height}px;
  ${p.id}.x == ${p.x}px !strong; ${p.id}.y == ${p.y}px !strong;`).join('\n')+'\n'+separationRules(plan,16).map(r=>'  '+r).join('\n'):''}
${state.rules.map(r=>`  ${r.kind==='conflict'||r.kind==='ratio'?`rule-${r.id}: `:''}${ruleText(r)}`).join('\n')}
}`;
};
const showSolution=()=>{
  const c=control();if(!c?.lastSolution)return;
  $('#geometry').textContent=Object.entries(c.lastSolution.boxes).map(([id,r])=>`${id.toUpperCase()}  x ${r.inline_start.toFixed(1)}  y ${r.block_start.toFixed(1)}  w ${r.inline_size.toFixed(1)}  h ${r.block_size.toFixed(1)}`).join('\n');
  $('#inspection').textContent=JSON.stringify(c.inspect(),null,2);
  const violations=c.lastSolution.violations.filter(v=>v.error>.01);
  $('#residuals').replaceChildren(...(violations.length?violations.map(v=>`${v.constraint_id} · ${v.strength} · ${v.error.toFixed(1)}px residual`):['All preferences satisfied.']).map(text=>{const li=document.createElement('li');li.textContent=text;return li;}));
};
const diagnostic=error=>{if(error.diagnostic)return error.diagnostic;if(error.code)return error;try{return JSON.parse(typeof error==='string'?error:error.message);}catch{return {code:'application-error',message:error.message??String(error)};}};
const reject=error=>{
  const d=diagnostic(error);if($('#recovery').value==='css')release();
  status(control()?.lastSolution?'held':'css',control()?.lastSolution?'Rejected draft · holding committed output':'Rejected draft · native CSS baseline');
  $('#diagnostic').textContent=`${d.code}: ${d.message}${d.related?.length?`\nRelated required prefix: ${d.related.join(', ')}`:''}`;
};
/** Resolve one input revision, preflight in Rust, then reconcile in the browser.
 * @example await resolve(revision, signal)
 */
const resolve=async(version,signal)=>{
  let mounted=false;const previous=committed;
  try{
    const snapshot=measure();let candidate;
    if(state.planning){
      $('#planner-status').textContent='Planning in worker…';
      const {plan}=await import('./planner.mjs');
      if(signal.aborted||version!==revision)return;
      candidate=await plan({width:snapshot.root.inline_size,height:snapshot.root.block_size,items:state.nodes.map(n=>({id:n.id,width:snapshot.boxes[n.id].inline_size,height:snapshot.boxes[n.id].block_size})),revision:version},signal);
      if(version!==revision||candidate.revision!==version)return;
      $('#planner-status').textContent=`${candidate.status}: ${candidate.message}`;
      if(candidate.status!=='feasible')throw {code:`planner-${candidate.status}`,message:candidate.message};
    }else $('#planner-status').textContent='Planner bypassed · direct linear relationships.';
    const source=makeSource(candidate);$('#source').textContent=source;
    const program=await compile(source);if(version!==revision||signal.aborted)return;
    const engine=new LayoutEngine(JSON.stringify(program.layouts[0]));try{engine.solve(JSON.stringify(snapshot));}finally{engine.free();}
    registration?.();registration=register(program,{css:false});mounted=true;
    const attempt=registration;
    await attempt.ready;
    if(version!==revision||signal.aborted){if(registration===attempt)release();return;}
    if(control().lastDiagnostic)throw control().lastDiagnostic;
    if(candidate){
      const boxes=measure().boxes;
      const rendered=candidate.placements.map(p=>({...p,x:boxes[p.id].inline_start,y:boxes[p.id].block_start,width:boxes[p.id].inline_size,height:boxes[p.id].block_size}));
      separationRules(rendered,15.9);
    }
    committed=program;$('#diagnostic').textContent='';status('active',`Committed · ${state.nodes.length} objects · ${control().lastSolution.constraints.length} constraints${candidate?' · planned, then validated':''}`);showSolution();
  }catch(error){
    if(signal.aborted||version!==revision)return;
    if(mounted){registration?.();registration=null;if(previous&&$('#recovery').value==='hold'){registration=register(previous,{css:false});await registration.ready;if(version!==revision){release();return;}if(control()?.lastDiagnostic){release();}else{committed=previous;showSolution();}}else release();}
    reject(error);
  }
};
const request=async()=>{
  revision++;abort?.abort();requested=true;if(running)return;running=true;
  try{while(requested){requested=false;abort=new AbortController();const current=revision;await resolve(current,abort.signal);}}finally{running=false;}
};
const update=()=>{render();request();};
$('#relationship').onsubmit=e=>{e.preventDefault();const from=$('#from').value,to=$('#to').value;if(from===to){reject(new Error('Choose two different objects.'));return;}checkpoint();state.rules.push({id:nextId++,from,to,kind:$('#kind').value,strength:$('#strength').value,weight:Number($('#weight').value)});update();};
$('#add').onclick=()=>{if(state.nodes.length>=8)return;checkpoint();state.nodes.push({id:'abcdefgh'.split('').find(id=>!state.nodes.some(n=>n.id===id)),x:40,y:280});update();};
$('#remove').onclick=()=>{if(state.nodes.length<=1)return;checkpoint();state.nodes=state.nodes.filter(n=>n.id!==selected);state.rules=state.rules.filter(r=>r.from!==selected&&r.to!==selected);update();};
$('#reset').onclick=()=>{checkpoint();release();state=initial();update();};
$('#undo').onclick=()=>{if(!history.length)return;state=history.pop();update();};
$('#width').onchange=()=>{checkpoint();state.width=Number($('#width').value);update();};
$('#planning').onchange=()=>{checkpoint();state.planning=$('#planning').checked;update();};
$('#solve').onclick=()=>request();
$('#conflict').onclick=()=>{checkpoint();state.rules.push({id:nextId++,from:selected,kind:'conflict',strength:'required',weight:1});update();};
$('#relax').onclick=()=>{if(!state.rules.length)return;checkpoint();state.rules.at(-1).strength='weak';update();};
$('#release').onclick=()=>{revision++;requested=false;abort?.abort();release();status('css','Native CSS baseline · engine outputs released');$('#diagnostic').textContent='';};
$('#refresh').onclick=()=>{if(control())control().refresh();else request();};
$('#recovery').onchange=()=>{if(mode==='held'||$('#diagnostic').textContent)request();};
$('#export').onclick=()=>{const url=URL.createObjectURL(new Blob([$('#source').textContent],{type:'text/plain'}));const a=document.createElement('a');a.href=url;a.download='studio.gss';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
const move=(id,x,y)=>{checkpoint();const node=state.nodes.find(n=>n.id===id);node.x=Math.round(x);node.y=Math.round(y);update();};
stage.onclick=e=>{const node=e.target.closest('.object');if(node)select(node.dataset.id);};
stage.onkeydown=e=>{const node=e.target.closest('.object');if(!node||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return;e.preventDefault();const r=node.getBoundingClientRect(),o=stage.getBoundingClientRect(),step=e.shiftKey?10:1;move(node.dataset.id,r.left-o.left+(e.key==='ArrowRight'?step:e.key==='ArrowLeft'?-step:0),r.top-o.top+(e.key==='ArrowDown'?step:e.key==='ArrowUp'?-step:0));};
let drag;
stage.onpointerdown=e=>{const node=e.target.closest('.object');if(!node||e.button!==0)return;select(node.dataset.id);const r=node.getBoundingClientRect(),o=stage.getBoundingClientRect();drag={id:node.dataset.id,x:r.left-o.left,y:r.top-o.top,startX:e.clientX,startY:e.clientY};node.setPointerCapture(e.pointerId);};
stage.onpointerup=e=>{if(!drag)return;const d=drag;drag=null;const dx=e.clientX-d.startX,dy=e.clientY-d.startY;if(Math.abs(dx)+Math.abs(dy)>3)move(d.id,d.x+dx,d.y+dy);};
stage.onpointercancel=()=>{drag=null;};
stage.addEventListener('gss:layout',()=>{if(!running)showSolution();});
stage.addEventListener('gss:error',e=>{if(!running)reject(e.detail);});
$('#payload').textContent=`Current core Wasm: ${(metrics.wasmGzipBytes/1000).toFixed(1)} kB gzip, plus JavaScript. The worker is loaded only when planning is enabled. This demo adds no external solver dependencies.`;
globalThis.gssSite={get controller(){return control();},get state(){return copy(state);},get busy(){return running;},get revision(){return revision;},instruments};
update();
