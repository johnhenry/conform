import { compile, register } from '../retired-api/browser/index.mjs';
import { LayoutEngine } from '../../dist/wasm/gss_layout.js';
import { separationRules } from '../../planners/shelf.mjs';
import metrics from '../../dist/metrics.json';
import { registration as instruments, signalControllers } from './instruments.mjs';

const $ = selector => document.querySelector(selector);
const stage=$('#stage');
const copy=value=>JSON.parse(JSON.stringify(value));
const initial=()=>({width:760,inset:16,planning:false,nodes:[{id:'a',x:36,y:45},{id:'b',x:230,y:45},{id:'c',x:420,y:205}],rules:[]});
let editing=null, selectedRule=null, committedSignature=null;
const signature=()=>JSON.stringify([state.nodes.map(n=>n.id),state.rules,state.width,state.planning]);
let state=initial(), selected='a', history=[], registration=null, committed=null, revision=0, abort, running=false, requested=false, nextId=1, mode='css';
const control=()=>registration?.controllers[0];
const status=(kind,text)=>{mode=kind;$('#status').dataset.state=kind;$('#status').textContent=text;};
const release=()=>{registration?.();registration=null;committed=null;committedSignature=null;$('#geometry').textContent='Native CSS baseline';$('#inspection').textContent='';$('#residuals').replaceChildren();};
const checkpoint=()=>{history.push(copy(state));if(history.length>40)history.shift();};
const select=id=>{selected=id;for(const node of stage.children)node.setAttribute('aria-pressed',String(node.dataset.id===id));if(editing===null)$('#from').value=id;};
const ruleText=rule=>{
  const strength=rule.strength==='required'?'':` !${rule.strength}(${rule.weight})`;
  if(rule.kind==='conflict')return `${rule.from}.width >= root.width + 100px${strength};`;
  if(rule.kind==='ratio')return `${rule.from}.width == 2 * ${rule.to}.width${strength};`;
  const arg=['beside','above','below'].includes(rule.kind)?`, gap: ${rule.distance??20}px`:rule.kind==='contain'?`, padding: ${rule.distance??16}px`:'';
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
  select(selected);if(editing===null&&$('#to').value===selected)$('#to').value=state.nodes.find(n=>n.id!==selected)?.id??'root';
  stage.style.width=`${state.width}px`;$('#width').value=state.width;$('#width-label').value=`${state.width}px`;$('#planning').checked=state.planning;$('#inset').value=state.inset;
  $('#add').disabled=state.nodes.length>=8;$('#remove').disabled=state.nodes.length<=1;$('#undo').disabled=!history.length;
  renderRules();
  drawRelationships();
};
const ruleFeedback=rule=>{
  if(rule.enabled===false)return 'Disabled';
  if(mode==='pending')return 'Checking draft';
  if(mode!=='active'||committedSignature!==signature())return mode==='held'?'Draft rejected · output held':'Not applied';
  const solution=control()?.lastSolution;
  const constraints=solution?.constraints.filter(c=>c.id.startsWith(`rule-${rule.id}-`))??[];
  if(!constraints.length)return 'Not evaluated';
  const residual=Math.max(0,...solution.violations.filter(v=>v.constraint_id.startsWith(`rule-${rule.id}-`)).map(v=>v.error));
  return residual>.01?`Compromised · ${residual.toFixed(1)}px max residual`:'Satisfied';
};
const updateRuleFeedback=()=>{
  for(const rule of state.rules){const row=$(`#rules [data-rule="${rule.id}"]`);if(!row)continue;row.querySelector('.rule-feedback').textContent=ruleFeedback(rule);row.querySelector('.rule-select').setAttribute('aria-pressed',String(selectedRule===rule.id));}
};
const renderRules=()=>{
  const focused=document.activeElement?.closest('#rules [data-rule]');
  const focusId=focused?.dataset.rule,focusAction=document.activeElement?.dataset.action;
  $('#rules').replaceChildren(...state.rules.map(rule=>{
    const li=document.createElement('li');li.dataset.rule=rule.id;
    const info=document.createElement('div'),choose=document.createElement('button'),feedback=document.createElement('small'),actions=document.createElement('div');
    choose.className='rule-select';choose.dataset.action='edit';choose.textContent=`#${rule.id} · ${ruleText(rule)}`;choose.setAttribute('aria-label',`Edit relationship ${rule.id}`);choose.onclick=()=>editRule(rule.id);
    feedback.className='rule-feedback';info.append(choose,feedback);actions.className='rule-actions';
    const toggle=document.createElement('button');toggle.dataset.action='toggle';toggle.textContent=rule.enabled===false?'Enable':'Disable';toggle.setAttribute('aria-label',`${toggle.textContent} relationship ${rule.id}`);toggle.onclick=()=>{checkpoint();rule.enabled=rule.enabled===false;update();};
    const remove=document.createElement('button');remove.dataset.action='remove';remove.textContent='Remove';remove.setAttribute('aria-label',`Remove rule ${rule.id}`);remove.onclick=()=>{checkpoint();state.rules=state.rules.filter(r=>r.id!==rule.id);if(selectedRule===rule.id)selectedRule=null;update();};
    actions.append(toggle,remove);li.append(info,actions);return li;
  }));
  if(!state.rules.length){const li=document.createElement('li');li.textContent='No relationships yet. Add one to connect objects.';$('#rules').append(li);}
  updateRuleFeedback();
  if(focusId){const target=$(`#rules [data-rule="${focusId}"] [data-action="${focusAction}"]`)??$('#rules .rule-select')??$('#save-rule');target.focus({preventScroll:true});}
};
/** Draw a view of relationships over rendered geometry; the rule list is the keyboard editor.
 * @example drawRelationships();
 */
const drawRelationships=()=>{
  const svg=$('#relationship-overlay'),origin=stage.getBoundingClientRect();
  svg.setAttribute('viewBox',`0 0 ${origin.width} ${origin.height}`);svg.style.width=`${origin.width}px`;svg.style.height=`${origin.height}px`;
  svg.replaceChildren();
  const active=state.rules.find(r=>r.id===selectedRule);
  for(const node of stage.children){const highlighted=!!active&&[active.from,active.to].includes(node.dataset.id);if(node.classList.contains('relationship-member')!==highlighted)node.classList.toggle('relationship-member',highlighted);}
  const center=id=>{const el=id==='root'?stage:stage.querySelector(`[data-id="${id}"]`);if(!el)return null;const r=el.getBoundingClientRect();return [r.left-origin.left+r.width/2,r.top-origin.top+r.height/2];};
  state.rules.forEach((rule,index)=>{
    if(rule.enabled===false)return;
    const a=center(rule.from),b=center(rule.to??'root');if(!a||!b)return;
    const make=name=>document.createElementNS('http://www.w3.org/2000/svg',name);
    const group=make('g'),path=make('path'),label=make('text'),title=make('title');
    group.dataset.rule=rule.id;group.classList.toggle('selected',selectedRule===rule.id);group.classList.toggle('unapplied',mode!=='active');
    const bend=24+(index%5)*18,mx=(a[0]+b[0])/2,my=(a[1]+b[1])/2-bend;
    path.setAttribute('d',`M ${a.join(' ')} Q ${mx} ${my} ${b.join(' ')}`);
    label.setAttribute('x',mx);label.setAttribute('y',my+bend/2-5);label.textContent=`#${rule.id}`;
    title.textContent=`${ruleText(rule)} — ${ruleFeedback(rule)}`;
    group.append(title,path,label);group.onclick=()=>editRule(rule.id);svg.append(group);
  });
};
const measure=()=>{
  const origin=stage.getBoundingClientRect(),boxes={};
  for(const n of state.nodes){const r=stage.querySelector(`[data-id="${n.id}"]`).getBoundingClientRect();boxes[n.id]={inline_start:r.left-origin.left,block_start:r.top-origin.top,inline_size:r.width,block_size:r.height};}
  return {root:{inline_start:0,block_start:0,inline_size:origin.width,block_size:origin.height},boxes,rem:parseFloat(getComputedStyle(document.documentElement).fontSize),em:parseFloat(getComputedStyle(stage).fontSize),viewport_inline_size:innerWidth,viewport_block_size:innerHeight};
};
const inputValues=()=>({inset:state.inset,...Object.fromEntries(state.nodes.flatMap(n=>[[`targetX_${n.id}`,n.x],[`targetY_${n.id}`,n.y]]))});
const makeSource=(candidate)=>{
  const plan=candidate?.placements;
  return `@layout #stage positioned explicit {\n  input inset: length;\n  virtual safeArea: rect;\n  output safeArea.left as --safe-x; output safeArea.top as --safe-y;\n  output safeArea.width as --safe-width; output safeArea.height as --safe-height;\n  safeArea.left == inset; safeArea.top == inset;\n  safeArea.width == root.width - 2 * inset; safeArea.height == root.height - 2 * inset;\n${state.nodes.map(n=>`  input targetX_${n.id}: length; input targetY_${n.id}: length;`).join('\n')}\n${state.nodes.map(n=>`  ${n.id}: one(> [data-id="${n.id}"]);`).join('\n')}
${state.nodes.map(n=>`  output ${n.id}.x; output ${n.id}.y; output ${n.id}.width; output ${n.id}.height;
  contain(${n.id}, safeArea);
  ${n.id}.width >= 64px; ${n.id}.height >= 56px;
  size-${n.id}: ${n.id}.width == 150px !medium;
  height-${n.id}: ${n.id}.height == max(4em, min(12vh, 96px)) !strong;
  x-${n.id}: ${n.id}.x == targetX_${n.id} !weak;
  y-${n.id}: ${n.id}.y == targetY_${n.id} !weak;`).join('\n')}
${plan?plan.map(p=>`  ${p.id}.width == ${p.width}px; ${p.id}.height == ${p.height}px;
  ${p.id}.x == ${p.x}px !strong; ${p.id}.y == ${p.y}px !strong;`).join('\n')+'\n'+separationRules(plan,16).map(r=>'  '+r).join('\n'):''}
${state.rules.filter(r=>r.enabled!==false).map(r=>`  /* rule-${r.id} */ ${ruleText(r)}`).join('\n')}
}`;
};
const showSolution=()=>{
  drawRelationships();updateRuleFeedback();
  const c=control();if(!c?.lastSolution)return;
  $('#geometry').textContent=Object.entries(c.lastSolution.boxes).filter(([id])=>c.layout.bindings[id]?.kind!=='input').map(([id,r])=>`${id.toUpperCase()}  x ${r.inline_start.toFixed(1)}  y ${r.block_start.toFixed(1)}  w ${r.inline_size.toFixed(1)}  h ${r.block_size.toFixed(1)}`).join('\n');
  $('#inspection').textContent=JSON.stringify(c.inspect(),null,2);
  $('#input-values').textContent=JSON.stringify(c.inputs);
  const violations=c.lastSolution.violations.filter(v=>v.error>.01);
  $('#residuals').replaceChildren(...(violations.length?violations.map(v=>`${v.constraint_id} · ${v.strength} · ${v.error.toFixed(1)}px residual`):['All preferences satisfied.']).map(text=>{const li=document.createElement('li');li.textContent=text;return li;}));
};
const diagnostic=error=>{if(error.diagnostic)return error.diagnostic;if(error.code)return error;try{return JSON.parse(typeof error==='string'?error:error.message);}catch{return {code:'application-error',message:error.message??String(error)};}};
const reject=error=>{
  const d=diagnostic(error);if($('#recovery').value==='css')release();
  status(control()?.lastSolution?'held':'css',control()?.lastSolution?'Rejected draft · holding committed output':'Rejected draft · native CSS baseline');
  $('#diagnostic').textContent=`${d.code}: ${d.message}${d.related?.length?`\nRelated required prefix: ${d.related.join(', ')}`:''}`;
  updateRuleFeedback();drawRelationships();
};
/** Resolve one input revision, preflight in Rust, then reconcile in the browser.
 * @example await resolve(revision, signal)
 */
const resolve=async(version,signal)=>{
  let mounted=false;const previous=committed;
  try{
    const snapshot=measure();snapshot.inputs=inputValues();let candidate;
    if(state.planning){
      $('#planner-status').textContent='Planning in worker…';
      const {plan}=await import('./planner.mjs');
      if(signal.aborted||version!==revision)return;
      candidate=await plan({width:snapshot.root.inline_size,height:snapshot.root.block_size,items:state.nodes.map(n=>({id:n.id,width:snapshot.boxes[n.id].inline_size,height:snapshot.boxes[n.id].block_size})),padding:state.inset,revision:version},signal);
      if(version!==revision||candidate.revision!==version)return;
      $('#planner-status').textContent=`${candidate.status}: ${candidate.message}`;
      if(candidate.status!=='feasible')throw {code:`planner-${candidate.status}`,message:candidate.message};
    }else $('#planner-status').textContent='Planner bypassed · direct linear relationships.';
    const source=makeSource(candidate);$('#source').textContent=source;
    const program=await compile(source);if(version!==revision||signal.aborted)return;
    const sourceLines=source.split('\n');
    for(const [index,constraint] of program.layouts[0].constraints.entries()){const match=sourceLines[constraint.span.line-1]?.match(/\/\* rule-(\d+) \*\//);if(match)constraint.id=`rule-${match[1]}-${index}`;}
    const engine=new LayoutEngine(JSON.stringify(program.layouts[0]));try{engine.solve(JSON.stringify(snapshot));}finally{engine.free();}
    registration?.();registration=register(program,{css:false,inputs:inputValues()});mounted=true;
    const attempt=registration;
    await attempt.ready;
    if(version!==revision||signal.aborted){if(registration===attempt)release();return;}
    if(control().lastDiagnostic)throw control().lastDiagnostic;
    if(candidate){
      const boxes=measure().boxes;
      const rendered=candidate.placements.map(p=>({...p,x:boxes[p.id].inline_start,y:boxes[p.id].block_start,width:boxes[p.id].inline_size,height:boxes[p.id].block_size}));
      separationRules(rendered,15.9);
    }
    committed=program;committedSignature=signature();$('#input-status').textContent='Graph compiled · position edits now use setInputs()';$('#diagnostic').textContent='';status('active',`Committed · ${state.nodes.length} objects · ${control().lastSolution.constraints.length} constraints${candidate?' · planned, then validated':''}`);showSolution();
  }catch(error){
    if(signal.aborted||version!==revision)return;
    if(mounted){registration?.();registration=null;if(previous&&$('#recovery').value==='hold'){registration=register(previous,{css:false,inputs:inputValues()});await registration.ready;if(version!==revision){release();return;}if(control()?.lastDiagnostic){release();}else{committed=previous;showSolution();}}else release();}
    reject(error);
  }
};
const request=async()=>{
  revision++;abort?.abort();requested=true;status('pending','Resolving draft…');updateRuleFeedback();if(running)return;running=true;
  try{while(requested){requested=false;abort=new AbortController();const current=revision;await resolve(current,abort.signal);}}finally{running=false;}
};
const update=()=>{if(editing!==null&&!state.rules.some(r=>r.id===editing))clearEditor();render();request();};
const syncEditor=()=>{
  const kind=$('#kind').value;
  $('#distance').disabled=!['beside','above','below','contain'].includes(kind);
  $('#weight').disabled=$('#strength').value==='required';
  $('#to').disabled=kind==='conflict';
};
const clearEditor=()=>{
  editing=null;$('#editor-error').textContent='';$('#editor-title').textContent='ADD A RELATIONSHIP';$('#save-rule').textContent='Add rule';$('#cancel-edit').hidden=true;
  $('#kind').querySelector('[value="conflict"]')?.remove();syncEditor();
};
const editRule=id=>{
  const rule=state.rules.find(r=>r.id===id);if(!rule)return;
  editing=id;selectedRule=id;
  if(rule.kind==='conflict'&&!$('#kind').querySelector('[value="conflict"]'))$('#kind').add(new Option('Impossible width (diagnostic example)','conflict'));
  for(const key of ['from','to','kind','strength','weight'])if(rule[key]!==undefined)$(`#${key}`).value=rule[key];
  $('#distance').value=rule.distance??(rule.kind==='contain'?16:20);
  $('#editor-title').textContent=`EDIT RELATIONSHIP #${id}`;$('#save-rule').textContent='Save changes';$('#cancel-edit').hidden=false;syncEditor();drawRelationships();updateRuleFeedback();
};
$('#kind').onchange=()=>{if(editing===null)$('#distance').value=$('#kind').value==='contain'?16:20;syncEditor();};
$('#strength').onchange=syncEditor;
$('#cancel-edit').onclick=()=>{clearEditor();};
$('#relationship').onsubmit=e=>{
  e.preventDefault();const from=$('#from').value,to=$('#to').value,kind=$('#kind').value;
  if(from===to&&kind!=='conflict'){ $('#editor-error').textContent='Choose two different objects.';return; }
  const distance=Number($('#distance').value),weight=Number($('#weight').value);
  if(!Number.isFinite(distance)||distance<0||distance>200||!Number.isFinite(weight)||weight<1||weight>10)return;
  checkpoint();const existing=state.rules.find(r=>r.id===editing);
  const rule={id:existing?.id??nextId++,from,to,kind,strength:$('#strength').value,weight,distance,enabled:existing?.enabled??true};
  if(existing)state.rules[state.rules.indexOf(existing)]=rule;else state.rules.push(rule);
  selectedRule=rule.id;$('#editor-error').textContent='';clearEditor();update();
};
$('#add').onclick=()=>{if(state.nodes.length>=8)return;checkpoint();state.nodes.push({id:'abcdefgh'.split('').find(id=>!state.nodes.some(n=>n.id===id)),x:40,y:280});update();};
$('#remove').onclick=()=>{if(state.nodes.length<=1)return;checkpoint();state.nodes=state.nodes.filter(n=>n.id!==selected);state.rules=state.rules.filter(r=>r.from!==selected&&r.to!==selected);update();};
$('#reset').onclick=()=>{checkpoint();release();state=initial();selectedRule=null;clearEditor();update();};
$('#undo').onclick=()=>{if(!history.length)return;state=history.pop();clearEditor();update();};
$('#width').onchange=()=>{checkpoint();state.width=Number($('#width').value);update();};
$('#inset').onchange=()=>{checkpoint();state.inset=Number($('#inset').value);if(control()&&mode==='active'&&!running&&!state.planning){control().setInputs(inputValues());$('#undo').disabled=false;}else update();};
$('#planning').onchange=()=>{checkpoint();state.planning=$('#planning').checked;update();};
$('#solve').onclick=()=>request();
$('#conflict').onclick=()=>{checkpoint();state.rules.push({id:nextId++,from:selected,kind:'conflict',strength:'required',weight:1});update();};
$('#relax').onclick=()=>{if(!state.rules.length)return;checkpoint();state.rules.at(-1).strength='weak';update();};
$('#release').onclick=()=>{revision++;requested=false;abort?.abort();release();status('css','Native CSS baseline · engine outputs released');$('#diagnostic').textContent='';updateRuleFeedback();drawRelationships();};
$('#refresh').onclick=()=>{if(control())control().refresh();else request();};
$('#recovery').onchange=()=>{if(mode==='held'||$('#diagnostic').textContent)request();};
$('#export').onclick=()=>{const url=URL.createObjectURL(new Blob([$('#source').textContent],{type:'text/plain'}));const a=document.createElement('a');a.href=url;a.download='studio.gss';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
const move=(id,x,y)=>{
  checkpoint();const node=state.nodes.find(n=>n.id===id);node.x=Math.round(x);node.y=Math.round(y);
  $('#undo').disabled=false;
  if(control() && mode==='active' && !running){
    control().setInputs(inputValues());
    $('#input-status').textContent='Position input updated · same compiled program and controller';
  }else update();
};
stage.onclick=e=>{const node=e.target.closest('.object');if(node)select(node.dataset.id);};
stage.onkeydown=e=>{const node=e.target.closest('.object');if(!node||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return;e.preventDefault();const r=node.getBoundingClientRect(),o=stage.getBoundingClientRect(),step=e.shiftKey?10:1;move(node.dataset.id,r.left-o.left+(e.key==='ArrowRight'?step:e.key==='ArrowLeft'?-step:0),r.top-o.top+(e.key==='ArrowDown'?step:e.key==='ArrowUp'?-step:0));};
let drag;
stage.onpointerdown=e=>{const node=e.target.closest('.object');if(!node||e.button!==0)return;select(node.dataset.id);const r=node.getBoundingClientRect(),o=stage.getBoundingClientRect();drag={id:node.dataset.id,x:r.left-o.left,y:r.top-o.top,startX:e.clientX,startY:e.clientY};node.setPointerCapture(e.pointerId);};
stage.onpointerup=e=>{if(!drag)return;const d=drag;drag=null;const dx=e.clientX-d.startX,dy=e.clientY-d.startY;if(Math.abs(dx)+Math.abs(dy)>3)move(d.id,d.x+dx,d.y+dy);};
stage.onpointercancel=()=>{drag=null;};
stage.addEventListener('gss:layout',()=>{if(!running){if(committedSignature===signature()){status('active',`Committed · ${state.nodes.length} objects · ${control().lastSolution.constraints.length} constraints`);$('#diagnostic').textContent='';}showSolution();}});
stage.addEventListener('gss:error',e=>{if(!running)reject(e.detail);});
$('#payload').textContent=`Current core Wasm: ${(metrics.wasmGzipBytes/1000).toFixed(1)} kB gzip, plus JavaScript. The worker is loaded only when planning is enabled. This demo adds no external solver dependencies.`;
new ResizeObserver(()=>drawRelationships()).observe(stage);
syncEditor();
globalThis.gssSite={get controller(){return control();},get state(){return copy(state);},get busy(){return running;},get revision(){return revision;},instruments,signals:signalControllers};
update();
