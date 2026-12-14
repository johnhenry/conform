// The three windows of the comparison page: an editable HTML/CSS surface, a live preview isolated in a sandboxed frame, and a console.
// The preview runs in an iframe with `sandbox="allow-scripts"` and no `allow-same-origin`: it has an opaque origin, so its script can
// neither read this page nor its storage. It talks to the console only through postMessage, and only messages from that frame count.
const STARTER=`<h1>Hello, linked windows</h1>
<p class="note">Edit this HTML and CSS: the preview follows.</p>
<button id="hit">Click me</button>
<style>
 body{font:16px system-ui;margin:16px}
 .note{color:#234bc4}
 button{font:inherit;padding:6px 12px}
</style>
<script>
 document.getElementById('hit').addEventListener('click',()=>console.log('clicked at',new Date().toISOString().slice(11,19)));
 console.log('ready');
</script>`;
const BOOT=`<script>
(()=>{const post=(type,data)=>parent.postMessage({source:'compare-preview',type,...data},'*');
 const show=v=>{try{return typeof v==='string'?v:JSON.stringify(v)??String(v);}catch{return String(v);}};
 for(const level of ['log','warn','error'])console[level]=(...args)=>post('log',{level,text:args.map(show).join(' ')});
 addEventListener('error',e=>post('log',{level:'error',text:String(e.message)}));
 addEventListener('message',e=>{if(e.data?.type!=='eval')return;try{post('result',{text:show((0,eval)(e.data.code))});}catch(error){post('log',{level:'error',text:String(error)});}});
})();<\/script>`;
export const starter=STARTER;
export const createPanes=({document=globalThis.document}={})=>{
 const listeners=new Set();
 // ---- editor
 const editor=document.createElement('textarea');
 editor.className='pane-editor';editor.spellcheck=false;editor.value=STARTER;editor.setAttribute('aria-label','HTML and CSS source');editor.id='source';
 // ---- preview
 const frame=document.createElement('iframe');
 frame.className='pane-preview';frame.title='Live preview';frame.setAttribute('sandbox','allow-scripts');frame.id='preview-frame';
 const render=()=>{frame.srcdoc=`<!doctype html><meta charset="utf-8">${BOOT}${editor.value}`;};
 let queued=false;
 editor.addEventListener('input',()=>{if(queued)return;queued=true;queueMicrotask(()=>{queued=false;render();for(const l of [...listeners])l({type:'source'});});});
 render();
 // ---- console
 const box=document.createElement('div');box.className='pane-console';
 const out=document.createElement('div');out.className='console-log';out.setAttribute('role','log');out.setAttribute('aria-live','polite');out.id='console-log';
 const form=document.createElement('form');form.className='console-form';
 const input=document.createElement('input');input.type='text';input.id='console-input';input.setAttribute('aria-label','Run JavaScript in the preview');input.placeholder='document.title, 1 + 1, ...';input.autocomplete='off';
 const run=document.createElement('button');run.type='submit';run.textContent='Run';
 form.append(input,run);box.append(out,form);
 const line=(text,level='log')=>{const row=document.createElement('div');row.className=`console-line ${level}`;row.textContent=text;out.append(row);out.scrollTop=out.scrollHeight;return row;};
 form.addEventListener('submit',event=>{event.preventDefault();const code=input.value.trim();if(!code)return;line(`> ${code}`,'input');input.value='';frame.contentWindow?.postMessage({type:'eval',code},'*');});
 const onMessage=event=>{
  if(event.source!==frame.contentWindow||event.data?.source!=='compare-preview')return;
  const {type,level,text}=event.data;
  if(type==='log')line(String(text),['warn','error'].includes(level)?level:'log');
  else if(type==='result')line(`< ${text}`,'result');
 };
 globalThis.addEventListener('message',onMessage);
 const surface=(element,name)=>({kind:name,mount(target){target.append(element);},unmount(){element.remove();}});
 return {
  editor,frame,console:{element:box,log:out,input,line},
  surfaces:{editor:surface(editor,'editor'),preview:surface(frame,'preview'),console:surface(box,'console')},
  get source(){return editor.value;},set source(value){editor.value=value;render();},
  onChange(listener){listeners.add(listener);return ()=>listeners.delete(listener);},
  logLines(){return [...out.children].map(n=>n.textContent);},
  dispose(){globalThis.removeEventListener('message',onMessage);listeners.clear();},
 };
};
