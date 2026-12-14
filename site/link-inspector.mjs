// A keyboard-accessible inspector for links: pick a link from a list, edit its gap, size and alignment, turn it off and on, delete it,
// add one, and see why a field changed (which rules stand behind it) and what each rule affects. It only calls the connection, so every
// change is an ordinary undoable step, and it only draws through the link overlay, so nothing it shows touches history or the pointer.
import {linkRules,explainEdit,recoveryFor,applyRecovery} from '../extensions/window-algebra.mjs';
const h=(tag,props={},...kids)=>{const el=Object.assign(document.createElement(tag),props);el.append(...kids.filter(k=>k!==null&&k!==undefined));return el;};
const SIZES=['width','height','both','none'],ALIGNS=['start','center','end'];
export const createInspector=({root,wm,connection,view,groups,onChange})=>{
 let closed=false,last=null,refusal=null,selected=null;
 root.replaceChildren();
 root.setAttribute('aria-label','Link inspector');
 const status=h('p',{className:'insp-status',id:'insp-status'});status.setAttribute('aria-live','polite');
 const list=h('select',{id:'insp-links',size:4});list.setAttribute('aria-label','Links (arrow keys move between them)');
 const fields=h('fieldset',{id:'insp-edit'},h('legend',{textContent:'Edit the selected link'}));
 const gap=h('input',{type:'number',min:0,step:1,id:'insp-gap'}),size=h('select',{id:'insp-size'},...SIZES.map(v=>h('option',{value:v,textContent:v}))),align=h('select',{id:'insp-align'},...ALIGNS.map(v=>h('option',{value:v,textContent:v})));
 const label=(text,control)=>h('label',{},text+' ',control);
 const apply=h('button',{type:'button',id:'insp-apply',textContent:'Apply'}),toggle=h('button',{type:'button',id:'insp-toggle',textContent:'Turn off'}),remove=h('button',{type:'button',id:'insp-delete',textContent:'Delete link'});
 fields.append(label('Gap (px)',gap),label('Equal size',size),label('Align',align),apply,toggle,remove);
 const rulesBox=h('div',{id:'insp-rules'});
 const add=h('fieldset',{id:'insp-add'},h('legend',{textContent:'Add a link'}));
 const first=h('select',{id:'add-first'}),second=h('select',{id:'add-second'}),axis=h('select',{id:'add-axis'},h('option',{value:'x',textContent:'side by side'}),h('option',{value:'y',textContent:'stacked'})),addGap=h('input',{type:'number',min:0,value:16,id:'add-gap'}),addBtn=h('button',{type:'button',id:'add-link',textContent:'Add link'});
 add.append(label('First',first),label('Second',second),label('Layout',axis),label('Gap',addGap),addBtn);
 const explain=h('div',{id:'insp-explain'});explain.setAttribute('aria-live','polite');
 const recovery=h('div',{id:'insp-recovery'});
 root.append(status,h('div',{className:'insp-grid'},h('div',{},h('h3',{textContent:'Links'}),list,fields,rulesBox),h('div',{},add,h('h3',{textContent:'Why did it move?'}),explain,recovery)));
 const names=()=>Object.keys(wm.getState().windows).filter(id=>wm.getState().windows[id].role==='window');
 const sync=()=>{
  const links=connection.links;
  const keep=list.value||selected;
  list.replaceChildren(...links.map(l=>h('option',{value:l.id,textContent:`${l.id}: ${l.members.map(m=>m.id).join(' + ')} (${l.status.state}${l.status.state==='suspended'?`: ${l.status.reasons.map(r=>r.reason).join(', ')}`:''})`,selected:l.id===keep})));
  if(keep&&links.some(l=>l.id===keep))list.value=keep;else{selected=null;list.value='';}
  const link=links.find(l=>l.id===selected);
  fields.disabled=!link;
  if(link){gap.value=link.gap;size.value=link.size;align.value=link.align;toggle.textContent=link.enabled?'Turn off':'Turn on';rulesBox.replaceChildren(h('h3',{textContent:'Rules'}),h('ul',{},...linkRules(link).map(rule=>h('li',{},rule.text+' ',h('button',{type:'button',textContent:'Show affected windows',onclick:()=>{view.trace(rule.id);}})))));}
  else rulesBox.replaceChildren();
  const ids=names();
  for(const sel of [first,second]){const v=sel.value;sel.replaceChildren(...ids.map(id=>h('option',{value:id,textContent:id})));if(ids.includes(v))sel.value=v;}
  if(!second.dataset.touched&&ids.length>1&&first.value===second.value)second.value=ids.find(id=>id!==first.value);
  status.textContent=link?`${link.id} selected: ${link.members.map(m=>m.id).join(' + ')}, gap ${link.gap}, equal ${link.size}, ${link.align} aligned.`:links.length?'No link selected.':'No links yet.';
  const note=refusal?`Refused: ${refusal.message}`:'';
  recovery.replaceChildren(...(refusal?[h('p',{className:'refusal',role:'alert',textContent:note}),h('ul',{},...recoveryFor(refusal).map(action=>h('li',{},h('button',{type:'button',textContent:action.label,onclick:()=>{const out=applyRecovery({wm,connection},action);refusal=out.ok?null:out;if(action.action==='undo'||action.action==='cancel')refusal=null;sync();onChange?.(out);}}))))]:[]));
  if(last){
   const why=explainEdit(last);
   explain.replaceChildren(h('p',{textContent:`Last edit${why.window?` of ${why.window}`:''}: requested ${why.requested.join(', ')||'nothing'}; adjusted ${why.adjusted.join(', ')||'nothing'}; moved indirectly ${why.indirect.join(', ')||'nothing'}.`}),
    h('ul',{},...why.fields.map(f=>h('li',{className:`field-${f.status}`},`${f.window}.${f.field}: ${f.accepted}${f.requested!==f.accepted?` (asked ${f.requested})`:''} (${f.status}) `,
     ...(f.because.length?[h('button',{type:'button',textContent:'Trace',onclick:()=>view.trace({window:f.window,field:f.field})}),h('span',{className:'because',textContent:` ${f.because.map(r=>r.text).join('; ')}`})]:[])))));
  }else explain.replaceChildren(h('p',{textContent:'Drag or resize a window, then see here what was requested, adjusted and moved indirectly.'}));
 };
 const choose=id=>{selected=id||null;view.select(selected);sync();};
 list.addEventListener('change',()=>choose(list.value));
 const run=(out,fail)=>{if(!out.ok){refusal=out;}else refusal=null;sync();onChange?.(out);return out;};
 apply.addEventListener('click',()=>{if(selected)run(connection.update(selected,{gap:Number(gap.value),size:size.value,align:align.value}));});
 toggle.addEventListener('click',()=>{if(selected)run(connection.toggle(selected));});
 remove.addEventListener('click',()=>{if(!selected)return;const id=selected;const owner=groups&&id.startsWith('group:')?id.split(':'):null;const out=owner?groups.dismiss(owner[1],owner.slice(2).join(':')):connection.remove(id);selected=null;view.select(null);run(out.ok===false?out:{ok:true});});
 second.addEventListener('change',()=>{second.dataset.touched='1';});
 addBtn.addEventListener('click',()=>{if(first.value===second.value){run({ok:false,message:'Pick two different windows.',reason:'invalid-input'});return;}const out=connection.add({members:[first.value,second.value],axis:axis.value,gap:Number(addGap.value)});if(out.ok){choose(out.link.id);onChange?.(out);}else run(out);});
 // Escape clears the selection and every highlight, from anywhere inside the inspector.
 root.addEventListener('keydown',event=>{if(event.key==='Escape'){refusal=null;choose(null);list.blur?.();}});
 const stop=wm.subscribe(()=>{if(!closed)sync();});
 const stopBypass=connection.bypass.subscribe(()=>{});
 sync();
 return {
  get selected(){return selected;},
  select:choose,
  /** Remember the last edit (a command and its result) so the inspector can explain it. */
  record(command,result){
   if(!(result&&Array.isArray(result.edits)&&result.edits.length))return;
   // The updates of one gesture are one edit: keep every window it moved, with the latest value of each field.
   const gesture=command.gesture??command.intent?.id,again=gesture!==undefined&&last?.gesture===gesture&&last.command.id===command.id;
   const merged=new Map(again?last.result.edits.map(e=>[e.path,e]):[]);
   for(const e of result.edits)merged.set(e.path,e);
   last={gesture,command:again?{...last.command,...command}:command,result:{...result,edits:[...merged.values()],state:wm.getState()}};
   sync();
  },
  refuse(failure){refusal=failure;sync();},
  clearRefusal(){refusal=null;sync();},
  refresh:sync,
  dispose(){if(closed)return;closed=true;stop();stopBypass();view.select(null);root.replaceChildren();},
 };
};
