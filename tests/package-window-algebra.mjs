// The Window Algebra adapter from an installed tarball, outside this checkout: Node import, TypeScript, and a production
// bundle in a browser. Without Window Algebra installed the adapter's own parts still load (checked first), then the full
// path runs with it. The Window Algebra copy is the one in node_modules (a dev dependency), or WINDOW_ALGEBRA_PACKAGE (a path
// or tarball) to test another build.
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,readFile,writeFile,rm,realpath,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {chromium,firefox,webkit} from 'playwright';
const run=promisify(execFile),root=fileURLToPath(new URL('../',import.meta.url));
const temp=await mkdtemp(path.join(tmpdir(),'constrain-windows-consumer-'));let server;
const wanted=(process.env.CONSTRAIN_ENGINES??'chromium,firefox,webkit').split(',');
try{
 const {stdout}=await run('npm',['pack','--json','--pack-destination',temp],{cwd:root});const packed=JSON.parse(stdout)[0],files=packed.files.map(f=>f.path);
 for(const file of ['extensions/window-algebra.mjs','extensions/window-algebra.d.mts','extensions/window-algebra-links.mjs','extensions/window-algebra-stage.mjs','extensions/window-algebra-solve.mjs','extensions/window-algebra-policy.mjs','extensions/window-algebra-connection.mjs','docs/window-algebra.md'])assert.ok(files.includes(file),`${file} ships`);
 assert.ok(!files.some(f=>/window-algebra\/|^site\/windows/.test(f)),'no demo files ship');
 const waSource=process.env.WINDOW_ALGEBRA_PACKAGE??await realpath(path.join(root,'node_modules/@johnhenry/window-algebra'));
 const waVersion=waSource.endsWith('.tgz')?path.basename(waSource):JSON.parse(await readFile(path.join(waSource,'package.json'),'utf8')).version;
 const viteVersion=JSON.parse(await readFile(path.join(root,'node_modules/vite/package.json'),'utf8')).version;
 const manifest=(withWindowAlgebra)=>({private:true,type:'module',dependencies:{'@johnhenry/constrain':`file:./${packed.filename}`,vite:viteVersion,...(withWindowAlgebra?{'@johnhenry/window-algebra':`file:${waSource}`}:{})}});
 const install=async()=>run('npm',['install','--ignore-scripts','--prefer-offline','--no-audit','--no-fund'],{cwd:temp,maxBuffer:4*1024*1024});

 // 1. Window Algebra not installed: the adapter's own parts work, the core works, and connecting says what is missing.
 await writeFile(path.join(temp,'package.json'),JSON.stringify(manifest(false)));
 await install();
 await writeFile(path.join(temp,'without.mjs'),`
 import assert from 'node:assert/strict';
 import {createLayout,equal} from '@johnhenry/constrain';
 import * as adapter from '@johnhenry/constrain/window-algebra';
 assert.deepEqual(Object.keys(adapter).sort(),['INTEGRITY_NAME','LINK_VERSION','MAX_COMPONENT','NAMESPACE','POLICY_NAME','affectedBy','applyRecovery','checkLinkDocument','checkPredicate','createGroups','createLinkOverlay','createSnap','createStage','describeLinks','describeRejection','evaluatePredicate','explainEdit','exportLinks','floatingWindows','linkAnnotations','linkRules','readLinks','recoveryFor','snapCandidates','traceField']);
 await assert.rejects(()=>import('@johnhenry/window-algebra'),{code:'ERR_MODULE_NOT_FOUND'});
 const layout=createLayout({bounds:{width:300,height:200},objects:{a:{x:20,y:20,width:100,height:80},b:{x:160,y:20,width:100,height:80}}});
 assert.ok(layout.add(equal(layout.refs.a.width,layout.refs.b.width)).ok);
 const floating=adapter.floatingWindows({stage:{width:800,height:600}});
 assert.deepEqual(floating.policies.map(p=>p.name),['constrain/links','constrain/links:integrity']);
 assert.equal(floating.stage.read().ok,true);
 assert.equal(adapter.checkLinkDocument({kind:'constrain/window-algebra/links',version:99,links:[]}).reason,'future-version');
 assert.throws(()=>floating.connect({}),/Window Algebra manager/);
 `);
 await run(process.execPath,['without.mjs'],{cwd:temp});

 // 2. Window Algebra installed beside it.
 await writeFile(path.join(temp,'package.json'),JSON.stringify(manifest(true)));
 await install();
 const installed=path.join(temp,'node_modules/@johnhenry/constrain');
 for(const file of ['docs/window-algebra.md','README.md']){
  const text=await readFile(path.join(installed,file),'utf8');
  for(const [,href] of text.matchAll(/\]\(([^)]+)\)/g)){
   if(/^(?:[a-z]+:|#)/i.test(href))continue;
   const target=path.posix.join(path.posix.dirname(file),href.split('#')[0]);
   assert.ok(files.includes(target),file+' links to missing '+target);
  }
 }
 await writeFile(path.join(temp,'with.mjs'),`
 import assert from 'node:assert/strict';
 import {createWindowManager} from '@johnhenry/window-algebra';
 import {floatingWindows} from '@johnhenry/constrain/window-algebra';
 const floating=floatingWindows({stage:{width:1000,height:600}});
 const wm=createWindowManager({policies:floating.policies,extensionData:floating.extensionData,history:true});
 wm.create({id:'earth',mode:'floating',placement:{x:20,y:40,width:300,height:200}});
 wm.create({id:'mars',mode:'floating',placement:{x:400,y:70,width:300,height:200}});
 const connection=floating.connect(wm);
 assert.equal(connection.add({id:'planets',members:['earth','mars'],gap:24}).ok,true);
 wm.move('earth',{x:100,y:10});
 const [e,m]=['earth','mars'].map(id=>wm.getState().windows[id].placement);
 assert.deepEqual([m.x,m.y,m.width],[e.x+e.width+24,e.y,e.width]);
 const saved=JSON.stringify(wm.snapshot());
 const other=createWindowManager({policies:floating.policies,extensionData:floating.extensionData,history:true});
 assert.equal(floating.connect(other).restore(saved).ok,true);
 assert.deepEqual(other.snapshot(),wm.snapshot());
 `);
 await run(process.execPath,['with.mjs'],{cwd:temp});
 // Types: both packages resolved from the install, strict, the declarations compiled as a consumer would.
 await writeFile(path.join(temp,'consumer.mts'),`
 import {createWindowManager,type WindowManager} from '@johnhenry/window-algebra';
 import {floatingWindows,type Connection,type FloatingWindowPolicies,type LinkResult} from '@johnhenry/constrain/window-algebra';
 const floating=floatingWindows({stage:{width:800,height:600}});
 const policies:FloatingWindowPolicies=floating.policies;
 const wm:WindowManager=createWindowManager({policies,extensionData:floating.extensionData});
 const connection:Connection=floating.connect(wm);
 const result:LinkResult=connection.add({id:'a',members:['x','y'],gap:8});
 // @ts-expect-error a gap is a number
 connection.add({members:['x','y'],gap:'8px'});
 void result;
 `);
 await run(process.execPath,[path.join(root,'node_modules/typescript/bin/tsc'),'--strict','--noEmit','--module','NodeNext','--moduleResolution','NodeNext','--target','ES2022','consumer.mts'],{cwd:temp}).catch(error=>{console.error(error.stdout);throw error;});

 // A production bundle runs in a browser.
 await writeFile(path.join(temp,'vite.config.mjs'),"export default {base:'/windows/'};\n");
 await writeFile(path.join(temp,'index.html'),'<!doctype html><meta charset="utf-8"><title>Installed linked windows</title><script type="module" src="./index.mjs"></script>');
 await writeFile(path.join(temp,'index.mjs'),`
 import {createWindowManager} from '@johnhenry/window-algebra';
 import {floatingWindows} from '@johnhenry/constrain/window-algebra';
 const floating=floatingWindows({stage:{width:1000,height:600}});
 const wm=createWindowManager({policies:floating.policies,extensionData:floating.extensionData,history:true});
 wm.create({id:'a',mode:'floating',placement:{x:20,y:40,width:300,height:200}});
 wm.create({id:'b',mode:'floating',placement:{x:400,y:70,width:300,height:200}});
 const connection=floating.connect(wm);
 connection.add({id:'pair',members:['a','b'],gap:24});
 globalThis.installed={wm,connection,floating};
 `);
 await run(process.execPath,[path.join(temp,'node_modules/vite/bin/vite.js'),'build'],{cwd:temp,maxBuffer:4*1024*1024});
 const {preview}=await import(pathToFileURL(path.join(temp,'node_modules/vite/dist/node/index.js')));
 server=await preview({root:temp,configFile:path.join(temp,'vite.config.mjs'),preview:{host:'127.0.0.1',port:0,strictPort:false}});
 const report={windowAlgebra:waVersion,browsers:{}};
 for(const [name,type]of Object.entries({chromium,firefox,webkit}).filter(([key])=>wanted.includes(key))){
  const browser=await type.launch();try{
   const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/windows/`);await page.waitForFunction(()=>globalThis.installed);
   const result=await page.evaluate(()=>{installed.wm.move('a',{x:60,y:20});const [a,b]=['a','b'].map(id=>installed.wm.getState().windows[id].placement);return {a,b};});
   assert.equal(result.b.x,result.a.x+result.a.width+24);assert.equal(result.b.y,result.a.y);assert.deepEqual(errors,[]);
   report.browsers[name]=result;console.log(`${name}: installed linked windows passed`);
  }finally{await browser.close();}
 }
 await mkdir(path.join(root,'test-results'),{recursive:true});await writeFile(path.join(root,'test-results/package-window-algebra.json'),JSON.stringify(report,null,2));
}finally{if(server)await new Promise(resolve=>server.httpServer.close(resolve));await rm(temp,{recursive:true,force:true});}
