import signalSource from './signals.gss?raw';
import { compile, register, connect } from '../retired-api/browser/index.mjs';
import registration from './instruments.gss';
import source from './instruments.gss?raw';
const $ = selector => document.querySelector(selector);
const controller = selector => registration.controllers.find(c => c.root.matches(selector));
let id=4, field, badge;
const add = () => {if($('.collection').children.length>=6)return;const item=document.createElement('div');item.className='tile';item.textContent=id++;$('.collection').append(item);};
$('#collection-add').onclick=add;
$('#collection-remove').onclick=()=>$('.collection').lastElementChild?.remove();
$('#collection-batch').onclick=()=>controller('.collection').batch(()=>{add();add();$('.collection').firstElementChild?.remove();});
$('#collection-rotate').onclick=()=>{if($('.collection').firstElementChild)$('.collection').append($('.collection').firstElementChild);};
$('#group').onchange=()=>controller('.collection').setGroup('generous',$('#group').checked);
$('.collection').addEventListener('gss:layout',e=>{$('#collection-status').textContent=`${$('.collection').children.length} members · ${e.detail.boxes.gap.inline_size.toFixed(1)}px gap · ${e.detail.violations.length} relaxed preferences`;});
$('.collection').addEventListener('gss:error',e=>{$('#collection-status').textContent=`${e.detail.code}: ${e.detail.message}`;});
$('#text').onclick=()=>{$('.label-input').textContent=$('.label-input').textContent==='Atlas'?'A much longer measured label':'Atlas';};
$('#zip').onclick=()=>{if(field){$('.pairs>div').append(field);field=null;}else{field=$('.value');field.remove();}};
$('.pairs').addEventListener('gss:layout',()=>{$('#zip-status').textContent='Two pairs. Both widths match their inputs.';});
$('.pairs').addEventListener('gss:error',e=>{$('#zip-status').textContent=`${e.detail.code}: ${e.detail.message}`;});
$('#optional').onclick=()=>{if(badge){$('.optional').append(badge);badge=null;}else{badge=$('.badge');badge.remove();}};
$('#activation').onclick=()=>{$('.activation').style.width=$('.activation').style.width==='200px'?'400px':'200px';};
const showActivation=()=>{$('#activation-status').textContent=controller('.activation')?.active?'Active · GSS width':'Inactive · CSS width';};
$('.activation').addEventListener('gss:activation',()=>requestAnimationFrame(showActivation));
$('#instruments-source').textContent=source;
await registration.ready;showActivation();
const signals=register(await compile(signalSource), { inputs: root=>root.matches('.signal-source')?{request:0.65,shift:0}:{incoming:0.65} });
await signals.ready;
const sourceController=signals.controllers.find(c=>c.root.matches('.signal-source')), targetController=signals.controllers.find(c=>c.root.matches('.signal-target'));
let link=connect({from:sourceController,output:'intensity',to:targetController,input:'incoming'});
const renderSignal=()=>{
  const values=sourceController.lastSolution?.values;
  if(values)$('#signal-values').textContent=`number: ${values.intensity.value.toFixed(2)} · signed length: ${values.displacement.value.toFixed(1)}px`;
  $('#connection-status').textContent=`Connection: ${link?.state ?? 'disconnected'} · incoming ${targetController.inputs.incoming}`;
};
$('.signal-source').addEventListener('gss:layout',()=>requestAnimationFrame(renderSignal));
$('.signal-target').addEventListener('gss:layout',renderSignal);
$('#intensity').oninput=()=>sourceController.setInputs({request:Number($('#intensity').value)});
$('#offset').oninput=()=>sourceController.setInputs({shift:Number($('#offset').value)});
$('#connection-toggle').onclick=()=>{
  if(link){link.dispose();link=null;$('#connection-toggle').textContent='Connect';}
  else{link=connect({from:sourceController,output:'intensity',to:targetController,input:'incoming'});$('#connection-toggle').textContent='Disconnect';}
  renderSignal();
};
$('#connection-cycle').onclick=()=>{
  if(!link){$('#connection-status').textContent='Connect the forward link first to demonstrate cycle rejection.';return;}
  try{connect({from:targetController,output:'glow',to:sourceController,input:'request'});}
  catch(error){$('#connection-status').textContent=`${error.code}: ${error.message}`;}
};
$('#signal-source-code').textContent=signalSource;

export { registration };

export const signalControllers={source:sourceController,target:targetController,get link(){return link;}};
