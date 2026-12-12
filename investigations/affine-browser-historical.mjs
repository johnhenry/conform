import assert from 'node:assert/strict';
import {mkdir,writeFile,readdir,readFile} from 'node:fs/promises';
import {gzipSync} from 'node:zlib';
import {fileURLToPath} from 'node:url';
import {preview} from 'vite';
import {chromium,firefox,webkit} from 'playwright';
const server=await preview({configFile:fileURLToPath(new URL('../tooling/site.config.mjs',import.meta.url)),preview:{host:'127.0.0.1',port:0,strictPort:false}});
const url=`http://127.0.0.1:${server.httpServer.address().port}/api.html`,report={browsers:{},assets:{},notes:['Headless local production build. Initial call on a fresh page includes backend initialization, not a controlled network measurement.','UI benchmark: 5 warmups and 40 samples per mode, sequential API calls, not input-to-paint.','Asset sizes are individual gzip estimates; common affine API and preload chunks are listed separately.']};
await mkdir(new URL('../test-results/',import.meta.url),{recursive:true});
try{for(const [name,type]of Object.entries({chromium,firefox,webkit})){
 const browser=await type.launch();try{
  const page=await browser.newPage(),requests=[],errors=[];page.on('request',r=>requests.push(r.url()));page.on('pageerror',e=>errors.push(e.message));await page.goto(url);
  await page.click('#run-affine');await page.waitForFunction(()=>document.querySelector('#affine-status').textContent.includes('"left":400'));
  assert.ok(!requests.some(url=>url.includes('.wasm')),'JavaScript affine must not download Wasm');
  await page.selectOption('#affine-case','tolerance');await page.click('#run-affine');await page.waitForFunction(()=>document.querySelector('#affine-status').textContent.includes('javascript: conflict'));
  assert.ok(!requests.some(url=>url.includes('.wasm')));
  assert.deepEqual(errors,[]);await page.close();
  const comparison=await browser.newPage(),comparisonRequests=[];comparison.on('request',r=>comparisonRequests.push(r.url()));await comparison.goto(url);await comparison.click('#compare-affine');await comparison.waitForFunction(()=>globalThis.affineComparison,{},{timeout:30000});
  assert.ok(!comparisonRequests.some(url=>url.includes('.wasm')),'Repeated edits must not load Wasm');const result=await comparison.evaluate(()=>affineComparison);assert.equal(result.compatibility.tolerance.javascript.reason,'conflict');
  assert.equal(result.default.startsWith('javascript'),true);assert.deepEqual(Object.keys(result.backends),['javascript']);report.browsers[name]={version:browser.version(),...result};
  await comparison.setViewportSize({width:390,height:844});await comparison.waitForFunction(()=>document.documentElement.scrollWidth<=innerWidth);await comparison.screenshot({path:`test-results/affine-${name}.png`,fullPage:true});console.log(`${name}: isolated JS loading, migration cases, sessions, and mobile passed`);
 }finally{await browser.close();}
}}finally{await server.close();}
const assets=await readdir(new URL('../site/dist/assets/',import.meta.url));
for(const [group,pattern]of Object.entries({javascript:/^affine-javascript-/,common:/^(affine-(?!javascript-|wasm-)|preload-helper-)/})){
 const files=[];for(const file of assets.filter(f=>pattern.test(f))){const bytes=await readFile(new URL(`../site/dist/assets/${file}`,import.meta.url));files.push({file,raw:bytes.length,gzip:gzipSync(bytes).length});}report.assets[group]={files,raw:files.reduce((a,f)=>a+f.raw,0),gzip:files.reduce((a,f)=>a+f.gzip,0)};
}
await writeFile(new URL('../test-results/affine-browser.json',import.meta.url),JSON.stringify(report,null,2));
