// Sync over a real browser BroadcastChannel: two pages of one browser context, one host and read-only followers.
import assert from 'node:assert/strict';
import http from 'node:http';
import {createReadStream,existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {chromium,firefox,webkit} from 'playwright';

const root=fileURLToPath(new URL('../',import.meta.url));
const page=role=>`<!doctype html><meta charset="utf-8"><title>${role}</title>
<script type="importmap">{"imports":{"@lume/kiwi":"/node_modules/@lume/kiwi/dist/kiwi.js"}}</script>
<script type="module">
import {createModel} from '/model/index.mjs';
import {hostSync,joinSync,fromPort} from '/model/sync.mjs';
const channel=new BroadcastChannel('constrain-sync-browser-test');
globalThis.channel=channel;
if('${role}'==='host'){globalThis.model=createModel({values:{a:1,b:2}});globalThis.host=hostSync(globalThis.model,{transport:fromPort(channel),id:'H'});}
else globalThis.view=joinSync({transport:fromPort(channel),id:'${role}'});
globalThis.ready=true;
</script>`;
const server=http.createServer((request,response)=>{
 const url=new URL(request.url,'http://localhost');
 const match=/^\/(host|view1|view2)\.html$/.exec(url.pathname);
 if(match){response.setHeader('content-type','text/html');response.end(page(match[1]==='host'?'host':'V'+match[1].slice(-1)));return;}
 const file=path.join(root,decodeURIComponent(url.pathname));
 if(!file.startsWith(path.join(root,'model')+path.sep)&&!file.startsWith(path.join(root,'node_modules','@lume')+path.sep)||!existsSync(file)){response.statusCode=404;response.end();return;}
 response.setHeader('content-type','text/javascript');createReadStream(file).pipe(response);
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base=`http://127.0.0.1:${server.address().port}`;
try{for(const [name,type] of Object.entries({chromium,firefox,webkit})){
 const browser=await type.launch();
 try{
  const context=await browser.newContext(),errors=[];
  const open=async file=>{const p=await context.newPage();p.on('pageerror',e=>errors.push(e.message));await p.goto(`${base}/${file}.html`);await p.waitForFunction(()=>globalThis.ready);return p;};
  const host=await open('host'),view1=await open('view1');
  await view1.waitForFunction(()=>view.joined);
  assert.equal(await view1.evaluate(()=>view.values.a),1);
  await host.evaluate(()=>{model.edit('a',5);model.transaction(m=>{m.edit('b',7);m.edit('a',6);},{name:'pair'});});
  await view1.waitForFunction(()=>view.values.a===6&&view.values.b===7&&view.seq===2);
  const view2=await open('view2');                                              // late join: one state, whatever happened before
  await view2.waitForFunction(()=>view.joined&&view.values.a===6&&view.values.b===7&&view.seq===2);
  await host.evaluate(()=>model.undo());                                        // undo is the host's, and travels as a state
  for(const v of [view1,view2])await v.waitForFunction(()=>view.values.a===5&&view.values.b===2);
  assert.equal(await view1.evaluate(()=>[typeof view.edit,typeof view.undo,view.stats.malformed]).then(x=>x.join()),'undefined,undefined,0');
  // Closing a follower removes only its listener: the channel is the page's and still works for everyone else.
  const heard=view2.evaluate(()=>new Promise(resolve=>{channel.addEventListener('message',event=>{if(event.data?.custom)resolve(event.data.custom);});}));
  await view1.evaluate(()=>{view.close();view.close();channel.postMessage({custom:'still open'});});
  assert.equal(await heard,'still open');
  await host.evaluate(()=>model.edit('a',9));
  await view2.waitForFunction(()=>view.values.a===9);
  assert.equal(await view1.evaluate(()=>view.values.a),5);                      // the closed follower no longer follows
  await host.evaluate(()=>host.close());
  await view2.waitForFunction(()=>view.live===false);
  assert.equal(await view2.evaluate(()=>view.values.a),9);                      // the last state stays readable
  assert.deepEqual(errors,[]);
  console.log(name+': join, late join, incremental changes, undo, read-only view and teardown over BroadcastChannel passed');
 }catch(error){throw error;}
 finally{await browser.close();}
}}finally{server.close();}
