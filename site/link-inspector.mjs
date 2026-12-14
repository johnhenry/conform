// A keyboard-accessible inspector for links: pick a link from a list, edit its gap, size and alignment, turn it off and on, delete it,
// add one, and see why a field changed (which rules stand behind it) and what each rule affects. It only calls the connection, so every
// change is an ordinary undoable step, and it only draws through the link overlay, so nothing it shows touches history or the pointer.
//
// It follows the manager without rebuilding what a person is using: every list is patched by key (a node that is still there stays, so
// focus, a caret and a half-typed value survive a change elsewhere), an edit field is rewritten only when it was not typed in, and the
// buttons that change something (Apply, Add link, Turn off or on) show a preview through the overlay first: the first press previews and
// says so, the second keeps it, any other edit or Escape cancels it.
import {linkRules,explainEdit,recoveryFor,applyRecovery} from '../extensions/window-algebra.mjs';
const h=(tag,props={},...kids)=>{const el=Object.assign(document.createElement(tag),props);el.append(...kids.filter(k=>k!==null&&k!==undefined));return el;};
const SIZES=['width','height','both','none'],ALIGNS=['start','center','end'];
const setText=(el,text)=>{if(el.textContent!==text)el.textContent=text;};
/** Make the children of `parent` the `items`, by key: a child whose key is still wanted is kept (and `update`d in place), the others are made or removed. Children are moved only when their order changed. */
const patch=(parent,items,{key,make,update})=>{
 const have=new Map([...parent.children].map(el=>[el.dataset.key,el]));
 const wanted=[];
 for(const item of items){
  const k=String(key(item));let el=have.get(k);
  if(el)have.delete(k);else{el=make(item);el.dataset.key=k;}
  update(el,item);wanted.push(el);
 }
 for(const el of have.values())el.remove();
 wanted.forEach((el,i)=>{if(parent.children[i]!==el)parent.insertBefore(el,parent.children[i]??null);});
};
export const createInspector=({root,wm,connection,view,groups,onChange})=>{
 let closed=false,last=null,refusal=null,selected=null,shownLink='',armed=null;
 const dirty=new Set();
 root.replaceChildren();
 root.setAttribute('aria-label','Link inspector');
 const status=h('p',{className:'insp-status',id:'insp-status'});status.setAttribute('aria-live','polite');
 const note=h('p',{className:'insp-note',id:'insp-note'});note.setAttribute('aria-live','polite');
 const list=h('select',{id:'insp-links',size:4});list.setAttribute('aria-label','Links (arrow keys move between them)');
 const fields=h('fieldset',{id:'insp-edit'},h('legend',{textContent:'Edit the selected link'}));
 const gap=h('input',{type:'number',min:0,step:1,id:'insp-gap'}),size=h('select',{id:'insp-size'},...SIZES.map(v=>h('option',{value:v,textContent:v}))),align=h('select',{id:'insp-align'},...ALIGNS.map(v=>h('option',{value:v,textContent:v})));
 const label=(text,control)=>h('label',{},text+' ',control);
 const apply=h('button',{type:'button',id:'insp-apply',textContent:'Apply'}),toggle=h('button',{type:'button',id:'insp-toggle',textContent:'Turn off'}),remove=h('button',{type:'button',id:'insp-delete',textContent:'Delete link'});
 fields.append(label('Gap (px)',gap),label('Equal size',size),label('Align',align),apply,toggle,remove);
 const rulesList=h('ul',{id:'insp-rule-list'});
 const rulesBox=h('div',{id:'insp-rules'},h('h3',{textContent:'Rules'}),rulesList);
 const add=h('fieldset',{id:'insp-add'},h('legend',{textContent:'Add a link'}));
 const first=h('select',{id:'add-first'}),second=h('select',{id:'add-second'}),axis=h('select',{id:'add-axis'},h('option',{value:'x',textContent:'side by side'}),h('option',{value:'y',textContent:'stacked'})),addGap=h('input',{type:'number',min:0,value:16,id:'add-gap'}),addBtn=h('button',{type:'button',id:'add-link',textContent:'Add link'});
 add.append(label('First',first),label('Second',second),label('Layout',axis),label('Gap',addGap),addBtn);
 const explainText=h('p'),explainList=h('ul'),explain=h('div',{id:'insp-explain'},explainText,explainList);explain.setAttribute('aria-live','polite');
 const recoveryNote=h('p',{className:'refusal',role:'alert'}),recoveryList=h('ul'),recovery=h('div',{id:'insp-recovery'});
 root.append(status,note,h('div',{className:'insp-grid'},h('div',{},h('h3',{textContent:'Links'}),list,fields,rulesBox),h('div',{},add,h('h3',{textContent:'Why did it move?'}),explain,recovery)));
 const names=()=>Object.keys(wm.getState().windows).filter(id=>wm.getState().windows[id].role==='window');
 const describe=l=>`${l.id}: ${l.members.map(m=>m.id).join(' + ')} (${l.status.state}${l.status.state==='suspended'?`: ${l.status.reasons.map(r=>r.reason).join(', ')}`:''})`;

 const sync=()=>{
  if(closed)return;
  const links=connection.links;
  patch(list,links,{key:l=>l.id,make:l=>h('option',{value:l.id}),update:(el,l)=>setText(el,describe(l))});
  if(selected&&!links.some(l=>l.id===selected))selected=null;
  if(list.value!==(selected??''))list.value=selected??'';
  const link=links.find(l=>l.id===selected);
  fields.disabled=!link;
  if(link){
   // The fields show the link, unless the person is in the middle of changing them: a value they typed stays until they apply or leave.
   const sig=JSON.stringify([link.id,link.gap,link.size,link.align]);
   if(sig!==shownLink){
    shownLink=sig;
    if(!dirty.has(gap))gap.value=String(link.gap);if(!dirty.has(size))size.value=link.size;if(!dirty.has(align))align.value=link.align;
   }
   setText(toggle,link.enabled?'Turn off':'Turn on');
   patch(rulesList,linkRules(link),{key:r=>r.id,
    make:r=>{const text=h('span'),button=h('button',{type:'button',textContent:'Show affected windows'});button.addEventListener('click',()=>{view.trace(button.closest('li').dataset.key);});return h('li',{},text,' ',button);},
    update:(el,r)=>setText(el.firstChild,r.text)});
  }else{shownLink='';rulesList.replaceChildren();}
  const ids=names();
  for(const sel of [first,second])patch(sel,ids,{key:id=>id,make:id=>h('option',{value:id}),update:(el,id)=>setText(el,id)});
  if(!second.dataset.touched&&ids.length>1&&first.value===second.value)second.value=ids.find(id=>id!==first.value);
  setText(status,link?`${link.id} selected: ${link.members.map(m=>m.id).join(' + ')}, gap ${link.gap}, equal ${link.size}, ${link.align} aligned.`:links.length?'No link selected.':'No links yet.');
  // the ways out of a refusal
  if(refusal){
   if(!recovery.contains(recoveryNote))recovery.replaceChildren(recoveryNote,recoveryList);
   setText(recoveryNote,`Refused: ${refusal.message}`);
   patch(recoveryList,recoveryFor(refusal),{key:a=>a.id,
    make:()=>{const button=h('button',{type:'button'});button.addEventListener('click',()=>recover(button._action));return h('li',{},button);},
    update:(el,a)=>{const button=el.firstChild;button._action=a;setText(button,a.label);}});
  }else if(recovery.firstChild)recovery.replaceChildren();
  if(last){
   const why=explainEdit(last);
   setText(explainText,`Last edit${why.window?` of ${why.window}`:''}: requested ${why.requested.join(', ')||'nothing'}; adjusted ${why.adjusted.join(', ')||'nothing'}; moved indirectly ${why.indirect.join(', ')||'nothing'}.`);
   patch(explainList,why.fields,{key:f=>`${f.window}.${f.field}`,
    make:f=>{const text=h('span'),because=h('span',{className:'because'}),button=h('button',{type:'button',textContent:'Trace'});button.addEventListener('click',()=>view.trace({window:button._f.window,field:button._f.field}));const li=h('li',{},text,' ',button,because);return li;},
    update:(el,f)=>{
     el.className=`field-${f.status}`;
     setText(el.firstChild,`${f.window}.${f.field}: ${f.accepted}${f.requested!==f.accepted?` (asked ${f.requested})`:''} (${f.status}) `);
     const button=el.querySelector('button');button._f=f;button.hidden=!f.because.length;
     const text=[f.because.length?f.because.map(r=>r.text).join('; '):'',f.limits.length?`limit at work: ${f.limits.map(l=>`${l.limit} ${l.value}`).join(', ')}`:''].filter(Boolean).join('. ');
     setText(el.querySelector('.because'),text?` ${text}`:'');
    }});
  }else setText(explainText,'Drag or resize a window, then see here what was requested, adjusted and moved indirectly.');
 };
 const choose=id=>{selected=id||null;shownLink='';dirty.clear();cancelPreview();view.select(selected);sync();};
 const cancelPreview=()=>{if(armed){armed=null;view.cancel();setText(note,'');}};
 /** A change that waits for a second press: the first shows what it would do (through the overlay and in words), the second keeps it. */
 const confirmed=(key,preview,keep)=>{
  if(armed===key){cancelPreview();return keep();}
  const dry=preview();
  if(!dry.ok){cancelPreview();return run(dry);}
  if(!(dry.moved??[]).length&&dry.outcome==='unchanged')return keep();
  armed=key;view.propose(dry,'preview');
  setText(note,`Preview: ${(dry.moved??[]).length?dry.moved.map(m=>`${m.id} would go to ${Math.round(m.to.x)}, ${Math.round(m.to.y)}`).join('; '):'nothing would move'}. Press the button again to keep it, Escape to cancel.`);
  return dry;
 };
 const run=out=>{
  if(!out.ok)refusal=out;else refusal=null;
  sync();onChange?.(out);return out;
 };
 const recover=action=>{
  const out=applyRecovery({wm,connection},action);
  refusal=out.ok?null:out;
  if(action.action==='undo'||action.action==='cancel')refusal=null;
  sync();onChange?.(out);
  // The button that was pressed is gone with the refusal: focus goes to the list of links, where the person continues.
  if(!refusal)(list.options.length?list:first).focus();
 };
 list.addEventListener('change',()=>choose(list.value));
 for(const control of [gap,size,align]){
  control.addEventListener('input',()=>{dirty.add(control);cancelPreview();});
  control.addEventListener('change',()=>{dirty.add(control);cancelPreview();});
 }
 const patchOf=()=>({gap:Number(gap.value),size:size.value,align:align.value});
 apply.addEventListener('click',()=>{
  if(!selected)return;
  const id=selected,patchValue=patchOf();
  confirmed(`apply:${id}:${JSON.stringify(patchValue)}`,()=>connection.update(id,patchValue,{dryRun:true}),()=>{const out=connection.update(id,patchValue);if(out.ok){dirty.clear();shownLink='';}return run(out);});
 });
 toggle.addEventListener('click',()=>{
  if(!selected)return;
  const id=selected,on=connection.links.find(l=>l.id===id)?.enabled;
  confirmed(`toggle:${id}:${on}`,()=>connection.update(id,{enabled:!on},{dryRun:true}),()=>run(connection.toggle(id)));
 });
 remove.addEventListener('click',()=>{if(!selected)return;const id=selected;const owner=groups&&id.startsWith('group:')?id.split(':'):null;const out=owner?groups.dismiss(owner[1],owner.slice(2).join(':')):connection.remove(id);cancelPreview();selected=null;view.select(null);run(out.ok===false?out:{ok:true});});
 second.addEventListener('change',()=>{second.dataset.touched='1';});
 for(const control of [first,second,axis,addGap])control.addEventListener('change',cancelPreview);
 addBtn.addEventListener('click',()=>{
  if(first.value===second.value){run({ok:false,message:'Pick two different windows.',reason:'invalid-input'});return;}
  const spec={members:[first.value,second.value],axis:axis.value,gap:Number(addGap.value)};
  confirmed(`add:${JSON.stringify(spec)}`,()=>connection.add(spec,{dryRun:true}),()=>{const out=connection.add(spec);if(out.ok){choose(out.link.id);onChange?.(out);return out;}return run(out);});
 });
 // Escape cancels a preview first, then clears the selection and every highlight, from anywhere inside the inspector.
 root.addEventListener('keydown',event=>{if(event.key==='Escape'){if(armed){cancelPreview();return;}refusal=null;choose(null);list.blur?.();}});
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
   // the windows the links moved are those of every update of the gesture, not only the last (a commit moves nothing more)
   const companions=[...new Set([...(again?last.result.policies?.companions??[]:[]),...(result.policies?.companions??[])])];
   last={gesture,command:again?{...last.command,...command}:command,result:{...result,edits:[...merged.values()],state:wm.getState(),...(result.policies?{policies:{...result.policies,companions}}:{})}};
   sync();
  },
  refuse(failure){refusal=failure;sync();},
  clearRefusal(){refusal=null;sync();},
  refresh:sync,
  dispose(){if(closed)return;closed=true;stop();stopBypass();cancelPreview();view.select(null);root.replaceChildren();},
 };
};
