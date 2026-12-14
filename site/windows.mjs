import {createWindowManager,BASE_CSS} from '@johnhenry/window-algebra';
import {createDomRenderer,attachInput,createSurfaceRegistry,createFrameScheduler} from '@johnhenry/window-algebra/browser';
import {floatingWindows,describeRejection} from '../extensions/window-algebra.mjs';

const $=selector=>document.querySelector(selector);
document.head.append(Object.assign(document.createElement('style'),{textContent:BASE_CSS}));
const root=$('#desktop'),HEIGHT=420;
const floating=floatingWindows({stage:{width:root.clientWidth||900,height:HEIGHT}});
const surfaces=createSurfaceRegistry();
const pane=(src,alt)=>({kind:'html',mount(target){const img=Object.assign(document.createElement('img'),{src,alt,className:'pane',draggable:false});target.append(img);this.img=img;},unmount(){this.img?.remove();}});
surfaces.set('earth',pane('./earthrise.jpg','Earth rising above the Moon'));
surfaces.set('mars',pane('./mars.jpg','Viking view of Mars'));
const renderer=createDomRenderer({root,surfaceFor:surfaces,chrome:true});
let refusal='none';
const wm=createWindowManager({policies:floating.policies,extensionData:floating.extensionData,renderer,schedule:createFrameScheduler(),history:{ignore:['window/focus','window/raise','window/blur','window/lower']},
 onRejected:(event,command)=>{const info=describeRejection(event,command);if(info.links.length){refusal=info.message;paint();}}});
wm.create({id:'earth',title:'Earth',mode:'floating',placement:{x:24,y:40,width:300,height:300},constraints:{minWidth:160,minHeight:120}});
wm.create({id:'mars',title:'Mars',mode:'floating',placement:{x:420,y:70,width:300,height:300},constraints:{minWidth:160,minHeight:120}});
const connection=floating.connect(wm);
attachInput({root,wm,dispatch:command=>connection.dispatch(command)});
connection.bypass.attach(document,{key:'Alt'});
connection.add({id:'planets',members:['earth','mars'],gap:24});

const fmt=id=>{const p=wm.getState().windows[id]?.placement;return p?`${Math.round(p.x)}, ${Math.round(p.y)} · ${Math.round(p.width)} × ${Math.round(p.height)}`:'closed';};
function paint(){
 const link=connection.link('planets');
 const status=link.status;
 $('#status').textContent=status.state==='suspended'?`suspended: ${status.reasons.map(r=>`${r.window??'stage'} ${r.reason}`).join(', ')}`:status.state;
 $('#earth-rect').textContent=fmt('earth');$('#mars-rect').textContent=fmt('mars');$('#refusal').textContent=refusal;
 $('#undo-label').textContent=wm.undoLabel??'nothing to undo';
 $('#linked').checked=link.enabled;
 $('#minimize-mars').setAttribute('aria-pressed',String(wm.getState().windows.mars?.status==='minimized'));
 $('#minimize-mars').textContent=wm.getState().windows.mars?.status==='minimized'?'Restore Mars':'Minimize Mars';
 $('#limit-mars').setAttribute('aria-pressed',String(wm.getState().windows.mars?.constraints?.maxWidth===360));
 $('#undo').disabled=!wm.canUndo;$('#redo').disabled=!wm.canRedo;
 $('#bypass-next').setAttribute('aria-pressed',String(connection.bypass.pending));
}
wm.subscribe(paint);connection.bypass.subscribe(paint);
$('#linked').addEventListener('change',event=>{refusal='none';const out=event.target.checked?connection.enable('planets'):connection.disable('planets');if(!out.ok){refusal=out.message;}paint();});
$('#bypass-next').addEventListener('click',()=>{if(connection.bypass.pending)connection.bypass.cancel();else connection.bypass.next();});
$('#minimize-mars').addEventListener('click',()=>{if(wm.getState().windows.mars.status==='minimized')wm.restore('mars');else wm.minimize('mars');});
$('#undo').addEventListener('click',()=>{refusal='none';wm.undo();});
$('#redo').addEventListener('click',()=>{refusal='none';wm.redo();});
$('#limit-mars').addEventListener('click',()=>{const on=wm.getState().windows.mars.constraints.maxWidth===360;wm.dispatch({type:'window/set-constraints',id:'mars',constraints:{minWidth:160,minHeight:120,...(on?{}:{maxWidth:360})}});});
const width=$('#desktop-width');
const resize=()=>{root.style.width=`${width.value}px`;$('#width-out').textContent=`${width.value} px`;floating.stage.set({width:Number(width.value),height:HEIGHT});};
width.addEventListener('input',resize);
const watch=floating.stage.observe(root);
paint();
root.dataset.ready='true';
globalThis.windowDemo={wm,connection,floating,watch,renderer};
