import { compile, mount } from '../retired-api/browser/index.mjs';
import { commitInputs } from '../../extensions/index.mjs';
export {toScene} from '../../site/scene-model.mjs';
import {toScene} from '../../site/scene-model.mjs';

const modelSource = (scene, reject) => {
  const inputs={};let source='@layout .gss-scene positioned explicit {\n';
  scene.nodes.forEach((n,i)=>{
    source+=`virtual n${i}: rect; input x${i}: length; input y${i}: length; input w${i}: length; input h${i}: length; input a${i}: number; var angle${i}: number; output angle${i} as --a${i}; angle${i} == a${i};\n`;
    for(const [key,prop]of [['x','left'],['y','top'],['w','width'],['h','height']]){source+=`output n${i}.${prop} as --${key}${i}; n${i}.${prop} == ${key}${i};\n`;inputs[`${key}${i}`]=n[{x:'x',y:'y',w:'width',h:'height'}[key]];}
    inputs[`a${i}`]=n.angle;
  });
  if(scene.family==='packing'){
    scene.nodes.forEach((_,i)=>{source+=`n${i}.left >= 0px; n${i}.top >= 0px; n${i}.right <= ${scene.width}px; n${i}.bottom <= ${scene.height}px;\n`;});
    for(let i=0;i<scene.nodes.length;i++)for(let j=i+1;j<scene.nodes.length;j++){const a=scene.nodes[i],b=scene.nodes[j];const gap=scene.gap??0;source+=a.x+a.width+gap<=b.x+1e-6?`n${i}.right + ${gap}px <= n${j}.left;`:b.x+b.width+gap<=a.x+1e-6?`n${j}.right + ${gap}px <= n${i}.left;`:a.y+a.height+gap<=b.y+1e-6?`n${i}.bottom + ${gap}px <= n${j}.top;`:`n${j}.bottom + ${gap}px <= n${i}.top;`;}
  }
  if(reject)source+='n0.width <= 1px;';
  return {source:source+'}',inputs};
};

/** Stage and verify a complete GSS scene before replacing the accepted scene.
 * @example const bridge = createSceneBridge(host); await bridge.apply(family, model, result, { isCurrent: () => revision === result.revision });
 */
export const createSceneBridge = host => {
  let active,sequence=0,disposed=false;const pending=new Set();
  const release = entry => {entry.abort.abort();entry.controller?.dispose();entry.element.remove();};
  const cancel = () => {sequence++;for(const entry of pending)release(entry);pending.clear();};
  const apply = async (family,model,result,{isCurrent=()=>true,reject=false}={}) => {
    cancel();const version=sequence;
    if(disposed||!isCurrent())return false;
    const scene=toScene(family,model,result);scene.gap=family==='packing'?model.gap:0;
    const {source,inputs}=modelSource(scene,reject),element=document.createElement('div');
    element.className='gss-scene';element.style.width=`${scene.width}px`;element.style.height=`${scene.height}px`;element.style.visibility='hidden';element.setAttribute('aria-hidden','true');
    const entry={element,abort:new AbortController(),controller:null};pending.add(entry);host.append(element);
    let timer;
    const current=()=>!disposed&&sequence===version&&isCurrent()&&!entry.abort.signal.aborted;
    try{
      const program=await compile(source);if(!current())return false;
      for(const [i,n]of scene.nodes.entries()){const item=document.createElement('div');item.className='scene-node';item.dataset.id=n.id;item.textContent=n.label;item.style.cssText=`left:var(--x${i});top:var(--y${i});width:var(--w${i});height:var(--h${i});transform:rotate(calc(var(--a${i}) * 1rad))`;element.append(item);}
      const routes=document.createElementNS('http://www.w3.org/2000/svg','svg');routes.classList.add('scene-routes');routes.setAttribute('viewBox',`0 0 ${scene.width} ${scene.height}`);routes.setAttribute('aria-hidden','true');
      for(const points of scene.lines){const path=document.createElementNS(routes.namespaceURI,'path');path.setAttribute('d',points.map((p,i)=>`${i?'L':'M'}${p.x},${p.y}`).join(' '));routes.append(path);}element.prepend(routes);
      entry.controller=await mount(element,program.layouts[0],{signal:entry.abort.signal});
      if(!current())return false;
      requireValue(commitInputs(entry.controller,result,{revision:result.revision,map:()=>inputs,allowSimulation:family==='physics'}),'Input commit rejected');
      await Promise.race([entry.controller.ready,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('GSS reconciliation deadline exceeded')),5000);})]);
      if(!current())return false;
      requireValue(!entry.controller.lastDiagnostic&&entry.controller.lastSolution,entry.controller.lastDiagnostic?.message??'GSS produced no solution');
      const boxes=entry.controller.lastSolution.boxes;
      const origin=element.getBoundingClientRect();
      requireValue(same(origin.width,scene.width,0.05)&&same(origin.height,scene.height,0.05),'CSS changed scene bounds');
      scene.nodes.forEach((n,i)=>{
        const solved=boxes[`n${i}`];requireValue(solved&&same(solved.inline_start,n.x)&&same(solved.block_start,n.y)&&same(solved.inline_size,n.width)&&same(solved.block_size,n.height),'GSS geometry differs from candidate');
        const item=element.querySelectorAll('.scene-node')[i],css=getComputedStyle(item);
        requireValue(same(parseFloat(css.left),n.x,0.05)&&same(parseFloat(css.top),n.y,0.05)&&same(parseFloat(css.width),n.width,0.05)&&same(parseFloat(css.height),n.height,0.05),'CSS changed the accepted geometry');
        const matrix=new DOMMatrixReadOnly(css.transform),c=Math.cos(n.angle),s=Math.sin(n.angle);
        requireValue(same(matrix.a,c,1e-5)&&same(matrix.b,s,1e-5)&&same(matrix.c,-s,1e-5)&&same(matrix.d,c,1e-5)&&same(matrix.e,0)&&same(matrix.f,0),'CSS changed rotation');
        const bounds=item.getBoundingClientRect(),w=Math.abs(c)*n.width+Math.abs(s)*n.height,h=Math.abs(s)*n.width+Math.abs(c)*n.height;
        requireValue(same(bounds.width,w,0.1)&&same(bounds.height,h,0.1)&&same(bounds.left-origin.left,n.x+(n.width-w)/2,0.1)&&same(bounds.top-origin.top,n.y+(n.height-h)/2,0.1),'Rendered geometry differs from candidate');
      });
      const previous=active;active={...entry,scene,source,revision:result.revision};pending.delete(entry);
      element.style.visibility='';element.removeAttribute('aria-hidden');if(previous)release(previous);
      return true;
    }finally{clearTimeout(timer);if(active?.element!==element){pending.delete(entry);release(entry);}}
  };
  return {apply,cancel,get active(){return active;},dispose:()=>{disposed=true;cancel();if(active)release(active);active=undefined;}};
};
