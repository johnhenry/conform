// Window Algebra alone, and with Constrain's persistent relationships: the same windows, controls and content in both modes.
import {createWindowManager,BASE_CSS} from '@johnhenry/window-algebra';
import {createDomRenderer,attachInput,createSurfaceRegistry,createFrameScheduler,createOverlay} from '@johnhenry/window-algebra/browser';
import * as adapter from '../extensions/window-algebra.mjs';
const {floatingWindows,describeRejection,createSnap,createLinkOverlay,createGroups,readLinks}=adapter;
import {createPanes,starter} from './compare-panes.mjs';
import {createInspector} from './link-inspector.mjs';

const $=selector=>document.querySelector(selector);
document.head.append(Object.assign(document.createElement('style'),{textContent:BASE_CSS}));
const reduced=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches===true;
const root=$('#desk');
const FIRST={editor:{x:20,y:20,width:340,height:300},preview:{x:420,y:60,width:300,height:240},console:{x:60,y:350,width:320,height:90}};
const LIMITS={minWidth:160,minHeight:80};
const panes=createPanes();
const surfaces=createSurfaceRegistry();
surfaces.set('editor',panes.surfaces.editor).set('preview',panes.surfaces.preview).set('console',panes.surfaces.console);
// The stage is the desk element as the browser measures it: the one source of its size. The slider sets the element's width, the stage follows the element, and the groups' `stageWidth` input follows the stage.
root.style.width=`${$('#stage-width').value}px`;
const floating=floatingWindows({stage:null});
floating.stage.observe(root);
const renderer=createDomRenderer({root,surfaceFor:surfaces,chrome:true,animate:reduced?false:{duration:120}});
let refusal=null,inspector=null;
const wm=createWindowManager({policies:floating.policies,extensionData:floating.extensionData,renderer,schedule:createFrameScheduler(),
 history:{ignore:['window/focus','window/raise','window/blur','window/lower']},
 onRejected:(event,command)=>{const info=describeRejection(event,command);if(info.links.length){refusal={ok:false,reason:info.reason,category:'conflict',message:info.message,detail:{links:info.links,blockedBy:info.blockedBy}};show();}}});
for(const [id,title] of [['editor','Editor'],['preview','Live preview'],['console','Console']])wm.create({id,title,mode:'floating',placement:{...FIRST[id]},constraints:{...LIMITS}});
const connection=floating.connect(wm);
const dispatch=command=>{const result=connection.dispatch(command);inspector?.record(command,result);return result;};
attachInput({root,wm,dispatch,touch:true,keyboard:true});
connection.bypass.attach(document,{key:'Alt'});
const overlay=createOverlay({root,wm});
const snap=createSnap(wm,connection,{threshold:28,size:'none'});
snap.attach(document,{key:'Shift'});
const view=createLinkOverlay(overlay,{wm,connection,snap});
const groups=createGroups(wm,connection);
const saved={snapshot:null,source:null};
const initial={snapshot:wm.snapshot(),source:starter};
const want={gap:24,equalHeights:false,spans:false,groupsOn:false};
/** The mode is what the state says: Constrain is on while any link is enabled. Undo, redo, restore and reset move it, and the radios follow. */
const constrained=()=>connection.links.some(l=>l.enabled);
const modeLabel=on=>on?'With Constrain':'Window Algebra alone';

// ---- arranging: the same controls in both modes
const place=id=>wm.getState().windows[id]?.placement;
const exists=id=>Boolean(wm.getState().windows[id]);
/** Window Algebra alone: the controls arrange the windows once, by hand. Nothing keeps them that way. */
const arrangeOnce=()=>{
 const e=place('editor');if(!e)return;
 const put=(id,patch)=>{if(exists(id))wm.dispatch({type:'window/resize',id,...place(id),...patch});};
 put('preview',{x:e.x+e.width+want.gap,y:e.y,width:e.width,height:want.equalHeights?e.height:place('preview')?.height??e.height});
 const p=place('preview');
 if(want.spans&&p)put('console',{x:e.x,y:e.y+e.height+12,width:p.x+p.width-e.x});
};
const linkSpec=()=>({pair:{members:['editor','preview'],axis:'x',gap:want.gap,size:want.equalHeights?'both':'width',align:'start'},under:{members:['editor','console'],axis:'y',gap:12,size:'none',align:'start',span:['editor','preview']}});
const present=ids=>ids.every(exists);
/** Whether a link of the comparison is on, for a mode: the pair is the manual layout (the group takes its place while groups are on), the console link needs its checkbox. */
const wanted=(id,link,on)=>on&&present(link.members)&&present(link.span??[])&&(id==='pair'?!want.groupsOn:want.spans);
/** The comparison's links, as the document `connection.import` reads, for a mode. */
const linkDocument=on=>{
 const spec=linkSpec(),links=[];
 for(const [id,link] of Object.entries(spec))if(present(link.members)&&present(link.span??[])&&(connection.link(id)||on||id==='pair'))links.push({id,...link,order:'logical',enabled:wanted(id,link,on)});
 return {kind:'constrain/window-algebra/links',version:3,links};
};
/** Keep the comparison's links in step with the controls, one link at a time (each a step of its own, as the controls are). */
const setLinks=({history,on=constrained()}={})=>{
 const spec=linkSpec(),opts=history===false?{history:false}:{};
 for(const [id,link] of Object.entries(spec)){
  const enabled=wanted(id,link,on);
  const have=connection.link(id);
  if(!have){if(enabled||id==='pair')connection.add({id,...link,enabled},{...opts,place:enabled,name:'Link windows'});}
  else connection.update(id,{...link,enabled},{...opts,place:enabled,name:id==='pair'?'Change the pair':'Change the console link'});
 }
};
const applyControls=()=>{
 refusal=null;
 if(constrained())setLinks();else{setLinks({history:false,on:false});arrangeOnce();}
 show();
};
/** Switching modes is one step of its own, named for what it does: the comparison's links turn on or off (and, turning on, place the windows), and the groups follow. Windows, focus and content are left alone. */
let switching=false;
const switchMode=target=>{
 const on=target==='constrain';
 if(on===constrained()){show();return {ok:true,outcome:'unchanged'};}
 refusal=null;switching=true;
 try{
  const out=connection.import(linkDocument(on),{mode:'merge',place:on,name:`Switch to ${modeLabel(on)}`});
  if(!out.ok){refusal=out;inspector?.refuse(out);}
  else if(want.groupsOn)syncGroups(on);
  return out;
 }finally{switching=false;show();}
};

// ---- the readout
const radios=document.querySelectorAll('input[name=mode]');
const fmt=id=>{const p=place(id);return p?`${Math.round(p.x)}, ${Math.round(p.y)} · ${Math.round(p.width)} × ${Math.round(p.height)}`:'closed';};
function show(){
 if(!inspector)return;
 // the readout and the radios say what the state says, whoever changed it (a click, undo, redo, restore, reset, the inspector)
 const mode=constrained()?'constrain':'alone';
 $('#mode-out').textContent=modeLabel(mode==='constrain');
 for(const radio of radios)if(radio.checked!==(radio.value===mode))radio.checked=radio.value===mode;
 for(const id of ['editor','preview','console'])$(`#rect-${id}`).textContent=fmt(id);
 const pair=connection.link('pair');
 $('#link-out').textContent=pair?.exists?`${pair.status.state}${pair.status.state==='suspended'?`: ${pair.status.reasons.map(r=>`${r.window??'stage'} ${r.reason}`).join(', ')}`:''}`:'none';
 $('#undo-label').textContent=wm.undoLabel??'nothing to undo';
 $('#undo').disabled=!wm.canUndo;$('#redo').disabled=!wm.canRedo;
 $('#refusal').textContent=refusal?refusal.message:'none';
 const g=groups.status();
 $('#groups-out').textContent=Object.keys(g).length?Object.entries(g).map(([id,s])=>`${id}: ${s.state}${s.condition?.missing?.length?` (missing ${s.condition.missing.join(', ')})`:''}${s.buckets?.length?` · ${s.buckets.map(b=>`${b.members.length} linked${b.left.length?`, ${b.left.length} left out`:''}`).join('; ')}`:''}`).join(' | '):'off';
 $('#snap-out').textContent=snap.active?(snap.armed?'armed for the next release':'on while the key is held'):'off';
 $('#snap-arm').setAttribute('aria-pressed',String(snap.armed));
 $('#console-btn-close').textContent=exists('console')?'Close the console':'Reopen the console';
 $('#preview-mode').setAttribute('aria-pressed',String(wm.getState().windows.preview?.mode==='tiled'));
}
wm.subscribe(show);connection.bypass.subscribe(show);snap.subscribe(show);groups.subscribe(show);

// ---- controls
for(const radio of radios)radio.addEventListener('change',()=>{if(radio.checked)switchMode(radio.value);});
$('#gap').addEventListener('input',()=>{want.gap=Number($('#gap').value);$('#gap-out').textContent=`${want.gap} px`;applyControls();});
$('#equal-heights').addEventListener('change',()=>{want.equalHeights=$('#equal-heights').checked;applyControls();});
$('#spans').addEventListener('change',()=>{want.spans=$('#spans').checked;applyControls();});
$('#stage-width').addEventListener('input',()=>{const w=Number($('#stage-width').value);root.style.width=`${w}px`;$('#stage-out').textContent=`${w} px`;});
// the groups' stageWidth input is the stage's own width: one source
const pushStage=()=>{const r=floating.stage.read();groups.setInputs({stageWidth:r.ok?r.rect.width:undefined});};
floating.stage.subscribe(pushStage);pushStage();
$('#undo').addEventListener('click',()=>{refusal=null;wm.undo();});
$('#redo').addEventListener('click',()=>{refusal=null;wm.redo();});
$('#snap-arm').addEventListener('click',()=>{if(snap.armed)snap.disarm();else snap.arm();});
$('#snap-link').addEventListener('click',()=>{const id=$('#snap-window').value;const out=snap.link(id);if(!out.ok){refusal=out;}else refusal=null;show();inspector.refresh();});
$('#snap-unlink').addEventListener('click',()=>{const out=snap.unlink($('#snap-window').value);refusal=out.ok?null:out;show();inspector.refresh();});
// reset and save/restore
$('#reset').addEventListener('click',()=>{
 refusal=null;
 const keep=constrained();
 wm.restoreState?.(initial.snapshot);panes.source=initial.source;
 for(const id of ['editor','preview','console'])if(!exists(id))wm.create({id,title:{editor:'Editor',preview:'Live preview',console:'Console'}[id],mode:'floating',placement:{...FIRST[id]},constraints:{...LIMITS}});
 want.gap=24;want.equalHeights=false;want.spans=false;$('#gap').value=24;$('#gap-out').textContent='24 px';$('#equal-heights').checked=false;$('#spans').checked=false;
 // reset keeps the mode: the links the restore dropped come back in the mode it was in
 setLinks({history:false,on:keep});
 if(keep&&want.groupsOn)syncGroups(true);
 show();
});
$('#save').addEventListener('click',()=>{saved.snapshot=wm.serialize();saved.source=panes.source;$('#saved-out').textContent=`saved ${new Date().toISOString().slice(11,19)}`;});
$('#restore').addEventListener('click',()=>{
 if(!saved.snapshot){$('#saved-out').textContent='nothing saved yet';return;}
 const out=connection.restore(saved.snapshot);
 if(out.ok){panes.source=saved.source;refusal=null;$('#saved-out').textContent=`restored (${out.links.length} links)`;}
 else{refusal=out;$('#saved-out').textContent=`not restored: ${out.message}`;}
 show();
});
// comparison steps
const steps={
 'move-editor':()=>{const p=place('editor');return wm.move('editor',{x:p.x+120,y:p.y+10});},
 'resize-editor':()=>{const p=place('editor');return wm.resize('editor',{width:p.width+80});},
 'close-console':()=>exists('console')?wm.close('console'):wm.create({id:'console',title:'Console',mode:'floating',placement:{...FIRST.console},constraints:{...LIMITS}}),
 'close-preview':()=>exists('preview')?wm.close('preview'):wm.create({id:'preview',title:'Live preview',mode:'floating',placement:{...FIRST.preview},constraints:{...LIMITS}}),
 'narrow-stage':()=>{const input=$('#stage-width');input.value=input.value==='600'?'900':'600';input.dispatchEvent(new Event('input'));return {ok:true};},
};
const frames=n=>new Promise(done=>{let left=n;const tick=()=>{if(--left<=0)done();else requestAnimationFrame(tick);};requestAnimationFrame(tick);});
for(const button of document.querySelectorAll('[data-step]'))button.addEventListener('click',async()=>{
 refusal=null;
 const out=steps[button.dataset.step]();
 // the stage follows the desk element: it is measured, then the linked windows are fitted on a frame
 if(button.dataset.step==='narrow-stage')await frames(4);
 $('#steps-log').textContent=`${button.textContent}: ${out&&out.ok===false?`refused (${out.reason})`:'done'}. Editor ${fmt('editor')}; preview ${fmt('preview')}; console ${fmt('console')}.`;
 show();
});
$('#console-btn-close').addEventListener('click',()=>$('[data-step=close-console]').click());
// an intentionally impossible configuration, with guided recovery
$('#impossible').addEventListener('click',()=>{
 refusal=null;
 // the two limits are one undo step (the refused link change after them leaves no step of its own)
 wm.transaction(m=>{for(const id of ['editor','preview'])if(exists(id))m.dispatch({type:'window/set-constraints',id,constraints:{...LIMITS,minWidth:450}});},{name:'Make the windows at least 450 px wide'});
 if(!constrained()){refusal={ok:false,reason:'no-links',category:'conflict',message:'Window Algebra alone has nothing to refuse: the two 450 px windows simply overlap. Switch to "With Constrain" to see the refusal and the ways out.'};show();return;}
 const out=connection.update('pair',{gap:300});
 refusal=out.ok?null:out;
 if(!out.ok)inspector.refuse(out);
 show();
});
$('#preview-mode').addEventListener('click',()=>{refusal=null;wm.dispatch({type:'window/set-mode',id:'preview',mode:wm.getState().windows.preview?.mode==='tiled'?'floating':'tiled'});groups.flush();show();});
// automatic groups and conditions (off by default: the independent comparison has both features off)
let terminals=0;
const FOLLOW={id:'follow',members:['editor','preview'],link:{axis:'x',gap:24,size:'width'},otherwise:{axis:'y',gap:12,size:'width'},
 when:{all:[{window:'preview',field:'mode',op:'equals',value:'floating'},{input:'stageWidth',op:'gte',value:720,hysteresis:20}]}};
const TERMINALS={id:'terminals',match:{field:'title',op:'startsWith',value:'Terminal'},link:{axis:'x',gap:8,size:'width'},otherwise:{axis:'y',gap:8,size:'width'},
 when:{input:'stageWidth',op:'gte',value:720,hysteresis:20}};
let groupsMode=null;
/** The groups act only in the mode that has Constrain on. */
function syncGroups(on=constrained()){
 groupsMode=on;
 if(want.groupsOn&&on){
  if(!groups.get('terminals'))groups.define(TERMINALS);
  if(!groups.get('follow'))groups.define(FOLLOW);
 }else{
  for(const id of ['terminals','follow'])if(groups.get(id))groups.undefine(id);
 }
 setLinks({history:false,on});
 show();
}
// Undo, redo, restore and reset can turn Constrain on or off under the groups: they follow the state.
wm.subscribe(()=>{if(switching||!want.groupsOn)return;const on=constrained();if(on!==groupsMode)syncGroups(on);});
$('#groups-on').addEventListener('change',()=>{want.groupsOn=$('#groups-on').checked;syncGroups();});
const termIds=()=>Object.keys(wm.getState().windows).filter(id=>id.startsWith('term-'));
$('#term-open').addEventListener('click',()=>{terminals+=1;const id=`term-${terminals}`;wm.create({id,title:`Terminal ${terminals}`,mode:'floating',placement:{x:20+((terminals-1)%4)*60,y:340+((terminals-1)%2)*40,width:150,height:90},constraints:{minWidth:80,minHeight:60}});groups.flush();show();});
$('#term-close').addEventListener('click',()=>{const ids=termIds();if(ids.length)wm.close(ids.at(-1));groups.flush();show();});
$('#term-rename').addEventListener('click',()=>{const id=termIds().at(-1);if(!id)return;const w=wm.getState().windows[id];wm.dispatch({type:'window/set-title',id,title:w.title.startsWith('Terminal')?`Notes ${id.slice(5)}`:`Terminal ${id.slice(5)}`});groups.flush();show();});
for(const sel of [$('#snap-window')])sel.replaceChildren(...['editor','preview','console'].map(id=>Object.assign(document.createElement('option'),{value:id,textContent:id})));
inspector=createInspector({root:$('#inspector'),wm,connection,view,groups,onChange:()=>show()});
// Windows picked in the inspector's lists include terminals: refresh when the window set changes.
setLinks({history:false});
show();
root.dataset.ready='true';
globalThis.compareDemo={adapter,wm,connection,floating,groups,snap,view,overlay,inspector,panes,renderer,want,steps,reduced,readLinks};
