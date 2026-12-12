import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {preview} from 'vite';
import {chromium,firefox,webkit} from 'playwright';
const server=await preview({configFile:fileURLToPath(new URL('../tooling/site.config.mjs',import.meta.url)),preview:{host:'127.0.0.1',port:0,strictPort:false}});
const report={notes:'Unified scalar API: 5 warmups + 40 repeated edits; API execution, not input-to-paint or network latency.',browsers:{}};
try{for(const [name,type]of Object.entries({chromium,firefox,webkit})){
 const browser=await type.launch();try{
 const page=await browser.newPage(),errors=[],requests=[];page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>requests.push(r.url()));await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/api.html`);await page.waitForFunction(()=>globalThis.apiDemo);
 const result=await page.evaluate(()=>{const model=apiDemo.scalar,times=[];let valid=true;for(let i=0;i<45;i++){const target=100+(i%35)*10,start=performance.now(),answer=model.edit('left',target);if(i>=5)times.push(performance.now()-start);valid&&=answer.ok&&Math.abs(answer.values.left-target)<1e-6&&Math.abs(answer.values.left+answer.values.right-600)<1e-6;}const before=JSON.stringify(model.snapshot),failure=model.edit('missing',1);valid&&=!failure.ok&&before===JSON.stringify(model.snapshot);times.sort((a,b)=>a-b);return {valid,medianMs:times[20],p95Ms:times[37]};});
 assert.equal(result.valid,true);assert.equal(requests.some(url=>url.includes('.wasm')),false);assert.deepEqual(errors,[]);report.browsers[name]=result;console.log(`${name}: repeated scalar edits, accepted sums, invalid-edit retention and isolated JavaScript passed`);
 }finally{await browser.close();}
}}finally{await server.close();}
await mkdir(new URL('../test-results/',import.meta.url),{recursive:true});await writeFile(new URL('../test-results/affine-browser.json',import.meta.url),JSON.stringify(report,null,2));
