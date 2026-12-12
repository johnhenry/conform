import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { chromium, firefox, webkit } from 'playwright';
const server=await createServer({configFile:fileURLToPath(new URL('./fixtures/composition/vite.config.mjs',import.meta.url)),server:{host:'127.0.0.1',port:0,strictPort:false}});
await server.listen();
const url=`http://127.0.0.1:${server.httpServer.address().port}/typed.html`;
const cases={
  'prototype-shaped binding names':async()=>{
    const {compile,mount}=gssTypedApi;
    document.body.innerHTML='<div id="host"><b style="display:inline-block">Text</b></div>';
    const p=await compile('@layout #host explicit { __proto__: one(> b); output __proto__.width; __proto__.width == 100px; }');
    const c=await mount(document.querySelector('#host'),p.layouts[0]);await c.ready;
    const error=c.lastDiagnostic;const width=c.lastSolution?.boxes['__proto__']?.inline_size;c.dispose();
    return {error,width};
  },
  'pre-aborted registration stays inert':async()=>{
    const {compile,register}=gssTypedApi;
    document.body.innerHTML='<div id="host"></div>';
    const p=await compile('#host {color:red} @layout #host { var x: number; x == 1; }');
    const abort=new AbortController();abort.abort();const before=document.querySelectorAll('[data-gss-styles]').length;
    const r=register(p,{signal:abort.signal});await r.ready;const result={controllers:r.controllers.length,styles:document.querySelectorAll('[data-gss-styles]').length-before};r();return result;
  },
  'rapid detach and unregister':async()=>{
    const {compile,register}=gssTypedApi;
    const p=await compile('#host { color:red } @layout #host { a: one(> b); a.width == 100px; }');
    const before=document.querySelectorAll('[data-gss-styles]').length;
    for(let i=0;i<50;i++){
      const root=document.createElement('div');root.id='host';root.innerHTML='<b style="display:inline-block">Text</b>';document.body.append(root);
      const r=register(p);root.remove();await r.ready;r();
      if(root.hasAttribute('data-gss-ready')||root.hasAttribute('data-gss-error'))throw new Error('Detached root kept runtime markers');
    }
    return document.querySelectorAll('[data-gss-styles]').length-before;
  },
  'abort registration':async()=>{
    const {compile,register}=gssTypedApi;
    document.body.innerHTML='<div id="host"><b style="display:inline-block">Text</b></div>';
    const p=await compile('@layout #host { a: one(> b); a.width == 100px; }');
    const signal=new AbortController();const r=register(p,{signal:signal.signal});await r.ready;signal.abort();
    const result={controllers:r.controllers.length,marker:document.querySelector('#host').hasAttribute('data-gss-ready')};r();return result;
  },
  'dispose during activation':async()=>{
    const {compile,mount}=gssTypedApi;
    document.body.innerHTML='<div id="host"><b style="display:inline-block">Text</b></div>';
    const root=document.querySelector('#host'),p=await compile('@layout #host { a: one(> b); a.width == 100px; }');
    let c;root.addEventListener('gss:activation',()=>c.dispose(),{once:true});c=await mount(root,p.layouts[0]);await c.ready;
    return {error:root.getAttribute('data-gss-error'),ready:root.hasAttribute('data-gss-ready')};
  },
  'malformed connection path':async()=>{
    const {compile,mount,connect}=gssTypedApi;
    document.body.innerHTML='<div id="source"></div><div id="target"></div>';
    const p=await compile('@layout #source { var value: number; value == 1; } @layout #target { input incoming: number; var v: number; v == incoming; }');
    const a=await mount(document.querySelector('#source'),p.layouts[0]),b=await mount(document.querySelector('#target'),p.layouts[1],{inputs:{incoming:0}});await Promise.all([a.ready,b.ready]);
    let code='accepted';try{connect({from:a,output:'value..invalid',to:b,input:'incoming'});}catch(e){code=e.code;}a.dispose();b.dispose();return code;
  },
  'repeated mount and ownership cleanup':async()=>{
    const {compile,mount}=gssTypedApi;
    document.body.innerHTML='<div id="host"><button style="inline-size: 33px !important">Text</button></div>';
    const root=document.querySelector('#host'),button=root.firstElementChild,style=button.style.cssText;
    const p=await compile('@layout #host explicit { input width: length; a: one(> button); output a.width; a.width == width; }');
    for(let i=0;i<120;i++){
      const c=await mount(root,p.layouts[0],{inputs:{width:60+i%30}});await c.ready;
      if(c.lastDiagnostic)throw new Error(JSON.stringify(c.lastDiagnostic));
      c.dispose();c.dispose();
      if(button.style.cssText!==style)throw new Error('Original inline style was not restored');
    }
    return {ready:root.hasAttribute('data-gss-ready'),style:button.style.cssText};
  },
};
const expected={
  'prototype-shaped binding names':{error:null,width:100},
  'abort registration':{controllers:0,marker:false},
  'pre-aborted registration stays inert':{controllers:0,styles:0},
  'rapid detach and unregister':0,
  'dispose during activation':{error:null,ready:false},
  'malformed connection path':'CONNECTION_OUTPUT',
};
const report={},failures=[];
try{
 for(const [name,type] of [['chromium',chromium],['firefox',firefox],['webkit',webkit]]){
  const browser=await type.launch();report[name]={version:browser.version(),cases:{}};
  try{for(const [title,run] of Object.entries(cases)){
    const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
    try{await page.goto(url);await page.waitForFunction(()=>globalThis.gssTypedApi);const result=await page.evaluate(run);
      if(title in expected)assert.deepEqual(result,expected[title]);else assert.equal(result.ready,false);
      assert.deepEqual(errors,[]);report[name].cases[title]='passed';
    }catch(e){report[name].cases[title]=e.message;failures.push(`${name}: ${title}: ${e.message}`);}finally{await page.close();}
  }}finally{await browser.close();}
 }
}finally{await server.close();}
await mkdir(new URL('../test-results/',import.meta.url),{recursive:true});
await writeFile(new URL('../test-results/release-browser.json',import.meta.url),JSON.stringify(report,null,2));
console.log(JSON.stringify(report,null,2));assert.deepEqual(failures,[]);
