import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, writeFile, rm, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium, firefox, webkit } from 'playwright';
const run=promisify(execFile),root=fileURLToPath(new URL('../',import.meta.url));
const temp=await mkdtemp(path.join(tmpdir(),'constrain-extension-consumer-'));let server;
try{
 const {stdout}=await run('npm',['pack','--json','--pack-destination',temp],{cwd:root});const packed=JSON.parse(stdout)[0];
 const dependencies={'@johnhenry/constrain':`file:./${packed.filename}`};
 if(process.env.CONSTRAIN_STANDALONE){
  delete dependencies['@johnhenry/constrain'];
  const parts=JSON.parse((await run(process.execPath,['tooling/pack-solvers.mjs',temp],{cwd:root})).stdout);
  for(const {name,filename} of parts)dependencies[name]='file:./'+filename;
 }
 for(const name of ['vite','elkjs','@dimforge/rapier2d-compat'])dependencies[name]=JSON.parse(await readFile(path.join(root,'node_modules',name,'package.json'),'utf8')).version;
 for(const file of ['extensions/geometry.worker.mjs','extensions/diagram.worker.mjs','extensions/physics.worker.mjs','extensions/index.d.mts','dist/geometry/constrain_geometry_bg.wasm'])assert.ok(packed.files.some(f=>f.path===file),file);
 await writeFile(path.join(temp,'package.json'),JSON.stringify({private:true,type:'module',dependencies}));
 await writeFile(path.join(temp,'vite.config.mjs'),"export default {base:'/nested/solvers/',build:{target:'es2022'}};\n");
 await writeFile(path.join(temp,'index.html'),`<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self'; img-src 'self'"><title>Packaged solver workers</title><script type="module" src="./index.mjs"></script>`);
 const prefix=process.env.CONSTRAIN_STANDALONE?'@johnhenry/constrain-':'@johnhenry/constrain/extensions/';
 await writeFile(path.join(temp,'index.mjs'),`
 import {createGeometryRunner} from '${prefix}geometry';
 import {createDiagramRunner} from '${prefix}diagram';
 import {createPhysicsRunner} from '${prefix}physics';
 const models={
 packing:{kind:'packing',width:100,height:100,gap:2,budget:1000,items:[{id:'a',width:20,height:20},{id:'b',width:30,height:30}]},
 quadratic:{kind:'quadratic',variables:1,targets:[{coefficients:[1],target:5,weight:1}],constraints:[]},
 nonlinear:{kind:'nonlinear',points:[{x:0,y:0,fixed:true,min:[0,0],max:[0,0]},{x:3,y:1,fixed:false,min:[0,0],max:[10,10]}],distances:[{a:0,b:1,length:5}],angles:[],iterations:1000,tolerance:0.001},
 diagram:{nodes:[{id:'a',width:40,height:20},{id:'b',width:40,height:20}],edges:[{id:'ab',source:'a',target:'b'}]},
 physics:{gravity:{x:0,y:-9.81},steps:10,dt:1/60,bodies:[{id:'a',x:0,y:3,width:1,height:1,fixed:false}]}
 };
 globalThis.runInstalled=async family=>{using runner=family==='diagram'?createDiagramRunner():family==='physics'?createPhysicsRunner():createGeometryRunner();return await runner.run(models[family],{revision:7,timeoutMs:30000});};
 `);
 await run('npm',['install','--ignore-scripts',...(process.env.CONSTRAIN_PACKAGE_ONLINE==='1'?[]:['--prefer-offline']),'--no-audit','--no-fund'],{cwd:temp,maxBuffer:4*1024*1024});
 await run(process.execPath,[path.join(temp,'node_modules/vite/bin/vite.js'),'build'],{cwd:temp,maxBuffer:4*1024*1024});
 const {preview}=await import(pathToFileURL(path.join(temp,'node_modules/vite/dist/node/index.js')));
 server=await preview({root:temp,configFile:path.join(temp,'vite.config.mjs'),preview:{host:'127.0.0.1',port:0,strictPort:false,headers:{'Content-Security-Policy':"default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self'; img-src 'self'"}}});
 const report={base:'/nested/solvers/',csp:"default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self'; img-src 'self'",browsers:{}};
 for(const [name,type]of Object.entries({chromium,firefox,webkit})){
 const browser=await type.launch();try{const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{globalThis.policyViolations=[];document.addEventListener('securitypolicyviolation',e=>policyViolations.push({directive:e.violatedDirective,uri:e.blockedURI}));});
 await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/nested/solvers/`);await page.waitForFunction(()=>globalThis.runInstalled);
 report.browsers[name]={};
 for(const [family,status]of Object.entries({packing:'feasible',quadratic:'optimal',nonlinear:'feasible',diagram:'feasible',physics:'simulated'})){const result=await page.evaluate(f=>runInstalled(f),family);assert.equal(result.status,status,`${name}/${family}: ${JSON.stringify(result)}`);assert.equal(result.revision,7);report.browsers[name][family]=result.status;}
 assert.deepEqual(errors,[]);assert.deepEqual(await page.evaluate(()=>policyViolations),[]);console.log(`${name}: five installed solvers under nested base path and CSP passed`);
 }finally{await browser.close();}}
 await mkdir(path.join(root,'test-results'),{recursive:true});await writeFile(path.join(root,'test-results/package-extensions.json'),JSON.stringify(report,null,2));
}finally{if(server)await new Promise(resolve=>server.httpServer.close(resolve));await rm(temp,{recursive:true,force:true});}
