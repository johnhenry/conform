import instruments from './workbench.gss';
import instrumentSource from './workbench.gss?raw';
import { compile, register } from '../../../investigations/retired-api/browser/index.mjs';
import { LayoutEngine } from '../../../dist/wasm/gss_layout.js';
import metrics from '../../../dist/metrics.json';

const $ = selector => document.querySelector(selector);
const board = $('#board');
const letters = ['a','b','c','d','e','f'];
const clone = value => JSON.parse(JSON.stringify(value));
let state, selected = 'a', registration, committedRules = [], committedSource = '', committedProgram = null, revision = 0;
let history = [], future = [], ruleId = 1, busy = false, queued = null, released = false;
const controller = () => registration?.controllers[0];
const instrument = selector => instruments.controllers.find(c => c.root.matches(selector));
const suffix = rule => rule.strength === 'required' ? '' : ` !${rule.strength}(${rule.weight ?? 1})`;
const expression = rule => {
  const a=rule.from,b=rule.to,gap=rule.gap ?? 24;
  if(rule.kind==='conflict') return `${a}.width >= root.width + 100px${suffix(rule)};`;
  if(rule.kind==='ratio') return `${a}.width == 2 * ${b}.width${suffix(rule)};`;
  const argument=['beside','above','below'].includes(rule.kind) ? `, gap: ${gap}px` : rule.kind==='contain' ? `, padding: ${gap}px` : '';
  return `${rule.kind}(${a}, ${b}${argument})${suffix(rule)};`;
};
const preset = name => {
  const nodes=letters.slice(0,4).map((id,i)=>({id,x:36+i%3*220,y:i<3?50:250}));
  const make=(from,kind,to)=>({id:ruleId++,from,kind,to,gap:24,strength:'required',weight:1});
  const rules=name==='free'?[]:name==='chain'?[make('b','beside','a'),make('c','beside','b'),make('d','beside','c')]:[make('b','beside','a'),make('b','center-block','a'),make('c','beside','b'),make('d','below','b'),make('d','center-inline','b')];
  return {nodes,rules,width:800,preferences:true};
};
const sourceFor = () => `@layout #board positioned explicit {\n${state.nodes.map(n=>`  ${n.id}: one(> [data-node="${n.id}"]);`).join('\n')}
${state.nodes.map(n=>`  output ${n.id}.x; output ${n.id}.y; output ${n.id}.width; output ${n.id}.height;
  contain(${n.id}, root, padding: 1rem);
  ${n.id}.width >= 72px;
  ${n.id}.height >= 56px;
  width-${n.id}: ${n.id}.width == clamp(100px, root.width / 5, 180px) !medium;
  height-${n.id}: ${n.id}.height == max(5em, min(12vh, 100px)) !strong;`).join('\n')}
  group preferences {
${state.nodes.map(n=>`    x-${n.id}: ${n.id}.x == ${n.x}px !weak;
    y-${n.id}: ${n.id}.y == ${n.y}px !weak;`).join('\n')}
  }
${state.rules.map(r=>`  ${r.kind==='conflict'||r.kind==='ratio'?`rule-${r.id}: `:''}${expression(r)}`).join('\n')}
}`;
const checkpoint = () => {history.push(clone(state));if(history.length>50)history.shift();future=[];};
const select = id => {
  selected=id;
  board.querySelectorAll('.node').forEach(el=>el.setAttribute('aria-pressed',String(el.dataset.node===id)));
  $('#from').value=id;
};
const renderNodes = () => {
  const ids=[...board.querySelectorAll('.node')].map(el=>el.dataset.node);
  if(registration && (ids.length!==state.nodes.length || ids.some(id=>!state.nodes.some(n=>n.id===id)))){registration();registration=null;committedProgram=null;committedSource='';committedRules=[];$('#edges').replaceChildren();$('#geometry').textContent='Membership changed; previous snapshot released.';$('#inspection').textContent='';$('#violations').replaceChildren();}
  for(const element of board.querySelectorAll('.node')) if(!state.nodes.some(n=>n.id===element.dataset.node)) element.remove();
  for(const node of state.nodes){
    let element=board.querySelector(`[data-node="${node.id}"]`);
    if(!element){element=document.createElement('button');element.type='button';element.className='node';element.dataset.node=node.id;element.setAttribute('aria-label',`Object ${node.id.toUpperCase()}; arrow keys suggest a position`);const label=document.createElement('strong');label.textContent=node.id.toUpperCase();const caption=document.createElement('span');caption.textContent='RELATIONSHIP OBJECT';element.append(label,caption);board.append(element);}
  }
  if(!state.nodes.some(n=>n.id===selected)) selected=state.nodes[0].id;
  for(const id of ['from','to']){const previous=$(`#${id}`).value;$(`#${id}`).replaceChildren(...state.nodes.map(n=>new Option(n.id.toUpperCase(),n.id)),...(id==='to'?[new Option('Canvas','root')]:[]));if([...$(`#${id}`).options].some(o=>o.value===previous))$(`#${id}`).value=previous;}
  select(selected);
  $('.canvas-shell').style.width=`${state.width}px`;$('#canvas-width').value=state.width;$('#width-value').value=`${state.width}px`;$('#preferences').checked=state.preferences;
  $('#add-node').disabled=state.nodes.length===6;$('#remove-node').disabled=state.nodes.length===1;
};
const renderRules = () => {
  $('#rules').replaceChildren(...state.rules.map(rule=>{
    const li=document.createElement('li'),code=document.createElement('code'),button=document.createElement('button');
    code.textContent=`#${rule.id} ${expression(rule)}`;button.textContent='Remove';button.setAttribute('aria-label',`Remove rule ${rule.id}`);button.onclick=()=>{checkpoint();state.rules=state.rules.filter(r=>r.id!==rule.id);update();};li.append(code,button);return li;
  }));
  $('#undo').disabled=!history.length;$('#redo').disabled=!future.length;
};
const diagnosticOf = error => {if(error.code&&error.message)return error;if(error.diagnostic)return error.diagnostic;try{return JSON.parse(typeof error==='string'?error:error.message);}catch{return {code:'demo-error',message:String(error.message??error)};}};
const showError = error => {const d=diagnosticOf(error);$('#status').dataset.state='error';$('#status').textContent=controller()?.lastSolution?'Draft rejected · last committed graph retained':'Draft rejected · CSS baseline (no committed graph)';$('#diagnostic').textContent=`${d.code}: ${d.message}${d.span?` (line ${d.span.line}, column ${d.span.column})`:''}${d.related?.length?` · Related prefix: ${d.related.join(', ')}`:''}`;};
const drawEdges = () => {
  const origin=board.getBoundingClientRect();
  $('#edges').replaceChildren(...committedRules.filter(r=>r.to!=='root'&&r.to).flatMap(rule=>{
    const a=board.querySelector(`[data-node="${rule.from}"]`)?.getBoundingClientRect(),b=board.querySelector(`[data-node="${rule.to}"]`)?.getBoundingClientRect();if(!a||!b)return [];
    const line=document.createElementNS('http://www.w3.org/2000/svg','line');for(const [key,value] of Object.entries({x1:a.x+a.width/2-origin.x,y1:a.y+a.height/2-origin.y,x2:b.x+b.width/2-origin.x,y2:b.y+b.height/2-origin.y}))line.setAttribute(key,value);return [line];
  }));
};
const renderSolution = () => {
  const c=controller();if(!c?.lastSolution)return;
  const solution=c.lastSolution;
  $('#geometry').textContent=Object.entries(solution.boxes).map(([name,r])=>`${name.toUpperCase()}  x ${r.inline_start.toFixed(1)}  y ${r.block_start.toFixed(1)}  w ${r.inline_size.toFixed(1)}  h ${r.block_size.toFixed(1)}`).join('\n');
  $('#inspection').textContent=JSON.stringify(c.inspect(),null,2);
  const violations=solution.violations.filter(v=>v.error>.01);
  $('#violations').replaceChildren(...(violations.length?violations.map(v=>`${v.constraint_id} · ${v.strength} · ${v.error.toFixed(2)}px residual`):['All preferences satisfied.']).map(text=>{const li=document.createElement('li');li.textContent=text;return li;}));drawEdges();
};
/** Validate the draft without writing geometry. This demo accepts a bounded, one-binding-per-node graph.
 * @example const program = await prepare(sourceFor());
 */
const prepare = async source => {
  const program=await compile(source);
  if(program.layouts.length!==1||program.layouts[0].selector!=='#board'||program.layouts[0].mode!=='positioned'||program.css.trim())throw new Error('Use one positioned #board layout without native CSS in this editor.');
  const layout=program.layouts[0],boxes={},origin=board.getBoundingClientRect(),seen=new Set();
  for(const block of layout.blocks??[])if(block.kind==='group'&&block.name==='preferences')block.enabled=state.preferences;
  for(const [name,binding] of Object.entries(layout.bindings)){
    if(binding.kind!=='one')throw new Error('The graph editor uses one() bindings. Collection instruments are below.');
    const elements=board.querySelectorAll(`:scope ${binding.selector}`);
    if(elements.length!==1||elements[0].parentElement!==board||seen.has(elements[0]))throw new Error('Each graph binding must select one distinct direct-child object.');
    seen.add(elements[0]);const r=elements[0].getBoundingClientRect();boxes[name]={inline_start:r.x-origin.x,block_start:r.y-origin.y,inline_size:r.width,block_size:r.height};
  }
  const snapshot={root:{inline_start:0,block_start:0,inline_size:origin.width,block_size:origin.height},boxes,rem:parseFloat(getComputedStyle(document.documentElement).fontSize),em:parseFloat(getComputedStyle(board).fontSize),viewport_inline_size:innerWidth,viewport_block_size:innerHeight};
  const engine=new LayoutEngine(JSON.stringify(layout));try{engine.solve(JSON.stringify(snapshot));}finally{engine.free();}return program;
};
const apply = async (source,version) => {
  const started=performance.now();
  const previousProgram=committedProgram;let mounted=false;
  try{
    const program=await prepare(source);if(version!==revision)return;
    registration?.();released=false;registration=register(program,{css:false});mounted=true;
    await registration.ready;if(version!==revision)return;
    const c=controller();if(c.lastDiagnostic)throw c.lastDiagnostic;
    committedRules=source===sourceFor()?clone(state.rules):[];committedSource=source;committedProgram=program;
    $('#diagnostic').textContent='';$('#status').dataset.state='active';$('#status').textContent=`Committed · ${state.nodes.length} objects · ${c.lastSolution.constraints.length} expanded constraints`;
    $('#timing').textContent=`compile + preflight + mount ${(performance.now()-started).toFixed(1)} ms`;
    renderSolution();
  }catch(error){
    if(version!==revision)return;
    if(mounted){
      registration?.();registration=null;
      if(previousProgram){registration=register(previousProgram,{css:false});await registration.ready;if(version!==revision)return;}
      if(controller()?.lastDiagnostic||!controller()?.lastSolution){registration?.();registration=null;committedProgram=null;committedSource='';committedRules=[];$('#edges').replaceChildren();}
      else renderSolution();
    }
    showError(error);
  }
};
const enqueue = async source => {
  queued={source,version:++revision};if(busy)return;busy=true;
  try{while(queued){const next=queued;queued=null;await apply(next.source,next.version);}}finally{busy=false;}
};
const update = () => {renderNodes();renderRules();const source=sourceFor();$('#source').value=source;enqueue(source);};
const changePosition = (id,x,y) => {checkpoint();const node=state.nodes.find(n=>n.id===id);node.x=Math.round(x);node.y=Math.round(y);state.preferences=true;update();};
board.addEventListener('click',event=>{const node=event.target.closest('.node');if(node)select(node.dataset.node);});
board.addEventListener('keydown',event=>{const node=event.target.closest('.node');if(!node||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key))return;event.preventDefault();const r=node.getBoundingClientRect(),origin=board.getBoundingClientRect(),step=event.shiftKey?10:1;changePosition(node.dataset.node,r.x-origin.x+(event.key==='ArrowRight'?step:event.key==='ArrowLeft'?-step:0),r.y-origin.y+(event.key==='ArrowDown'?step:event.key==='ArrowUp'?-step:0));});
let drag;
board.addEventListener('pointerdown',event=>{const node=event.target.closest('.node');if(!node||event.button!==0)return;select(node.dataset.node);const r=node.getBoundingClientRect(),origin=board.getBoundingClientRect();drag={id:node.dataset.node,startX:event.clientX,startY:event.clientY,x:r.x-origin.x,y:r.y-origin.y};node.setPointerCapture(event.pointerId);});
board.addEventListener('pointerup',event=>{if(!drag)return;const d=drag;drag=null;const dx=event.clientX-d.startX,dy=event.clientY-d.startY;if(Math.abs(dx)+Math.abs(dy)>3)changePosition(d.id,d.x+dx,d.y+dy);});
board.addEventListener('pointercancel',()=>{drag=null;});
$('#rule-form').addEventListener('submit',event=>{event.preventDefault();const from=$('#from').value,to=$('#to').value,kind=$('#relation').value;if(from===to){showError(new Error('Choose two distinct objects.'));return;}checkpoint();state.rules.push({id:ruleId++,from,to,kind,gap:Number($('#gap').value),strength:$('#strength').value,weight:Number($('#weight').value)});update();});
$('#conflict').onclick=()=>{checkpoint();state.rules.push({id:ruleId++,from:selected,kind:'conflict',strength:'required',weight:1});update();};
$('#relax').onclick=()=>{if(!state.rules.length)return;checkpoint();state.rules.at(-1).strength='weak';update();};
$('#reset').onclick=()=>{checkpoint();state=preset($('#scenario').value);registration?.();registration=null;committedRules=[];committedSource='';committedProgram=null;update();};
$('#add-node').onclick=()=>{if(state.nodes.length>=6)return;checkpoint();state.nodes.push({id:letters.find(id=>!state.nodes.some(n=>n.id===id)),x:40,y:360});update();};
$('#remove-node').onclick=()=>{if(state.nodes.length<=1)return;checkpoint();state.nodes=state.nodes.filter(n=>n.id!==selected);state.rules=state.rules.filter(r=>r.from!==selected&&r.to!==selected);update();};
$('#undo').onclick=()=>{if(!history.length)return;future.push(clone(state));state=history.pop();update();};
$('#redo').onclick=()=>{if(!future.length)return;history.push(clone(state));state=future.pop();update();};
$('#canvas-width').onchange=()=>{checkpoint();state.width=Number($('#canvas-width').value);update();};
$('#preferences').onchange=()=>{checkpoint();state.preferences=$('#preferences').checked;update();};
$('#apply-source').onclick=()=>enqueue($('#source').value);
$('#download').onclick=()=>{const url=URL.createObjectURL(new Blob([$('#source').value],{type:'text/plain'})),a=document.createElement('a');a.href=url;a.download='observatory.gss';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
$('#refresh').onclick=()=>controller()?.refresh();
$('#dispose').onclick=()=>{revision++;queued=null;registration?.();registration=null;released=true;committedRules=[];committedProgram=null;committedSource='';$('#edges').replaceChildren();$('#status').dataset.state='css';$('#status').textContent='CSS baseline · engine outputs released';$('#geometry').textContent='No active controller';$('#inspection').textContent='';$('#violations').replaceChildren();};
$('#resume').onclick=()=>enqueue($('#source').value);
board.addEventListener('gss:layout',()=>{if(!busy)renderSolution();});
board.addEventListener('gss:error',event=>{if(!busy){$('#status').dataset.state='error';$('#status').textContent='Runtime failure · inspect diagnostic';$('#diagnostic').textContent=JSON.stringify(event.detail);}});
$('#instrument-source').textContent=instrumentSource;
$('#payload').textContent=`Current Wasm: ${(metrics.wasmGzipBytes/1000).toFixed(1)} kB gzip, plus runtime and demo JavaScript. Timing includes compilation and browser reconciliation; it is not a solver benchmark.`;
let tileId=4;
const addTile=()=>{if($('.fleet').children.length>=6)return;const tile=document.createElement('div');tile.className='tile';tile.textContent=String(tileId++);$('.fleet').append(tile);};
$('#fleet-add').onclick=addTile;
$('#fleet-remove').onclick=()=>$('.fleet').lastElementChild?.remove();
$('#fleet-batch').onclick=()=>instrument('.fleet').batch(()=>{addTile();addTile();$('.fleet').firstElementChild?.remove();});
$('#fleet-rotate').onclick=()=>{if($('.fleet').firstElementChild)$('.fleet').append($('.fleet').firstElementChild);};
$('#generous').onchange=()=>instrument('.fleet').setGroup('generous',$('#generous').checked);
$('.fleet').addEventListener('gss:layout',event=>{$('#fleet-status').textContent=`${$('.fleet').children.length} members · gap ${event.detail.boxes.gap.inline_size.toFixed(1)}px · ${event.detail.violations.length} preferences relaxed`;});
$('.fleet').addEventListener('gss:error',event=>{$('#fleet-status').textContent=`${event.detail.code}: ${event.detail.message}`;});
$('#rename').onclick=()=>{$('.measured').textContent=$('.measured').textContent==='Orbit'?'An extended observation':'Orbit';};
let removedField,removedBadge;
$('#zip-toggle').onclick=()=>{if(removedField){$('.pair-room>div').append(removedField);removedField=null;}else{removedField=$('.pair-value');removedField.remove();}};
$('.pair-room').addEventListener('gss:error',event=>{$('#zip-status').textContent=`${event.detail.code}: ${event.detail.message}`;});
$('.pair-room').addEventListener('gss:layout',()=>{$('#zip-status').textContent='Two pairs, independently measured.';});
$('#badge-toggle').onclick=()=>{if(removedBadge){$('.badge-room').append(removedBadge);removedBadge=null;}else{removedBadge=$('.badge');removedBadge.remove();}};
$('#activation-toggle').onclick=()=>{$('.activation-room').style.width=$('.activation-room').style.width==='200px'?'400px':'200px';};
const activationStatus=()=>{$('#activation-status').textContent=instrument('.activation-room')?.active?'Active: GSS owns width':'Inactive: CSS owns width';};
$('.activation-room').addEventListener('gss:activation',()=>requestAnimationFrame(activationStatus));
globalThis.gssObservatory={get state(){return clone(state);},get controller(){return controller();},get busy(){return busy;},get committedSource(){return committedSource;},get released(){return released;},instruments};
state=preset('branch');update();
await instruments.ready;activationStatus();
