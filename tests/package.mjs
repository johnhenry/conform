import {typeReference} from '../tooling/type-reference.mjs';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,readFile,writeFile,mkdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {chromium,firefox,webkit} from 'playwright';
const run=promisify(execFile),root=fileURLToPath(new URL('../',import.meta.url)),temp=await mkdtemp(path.join(tmpdir(),'constrain-consumer-'));let server;
try{
 const {stdout}=await run('npm',['pack','--json','--pack-destination',temp],{cwd:root});const packed=JSON.parse(stdout)[0],files=packed.files.map(f=>f.path);
 for(const file of ['model/index.mjs','model/index.d.mts','model/scalars.mjs','model/colors.mjs','model/backend.mjs'])assert.ok(files.includes(file),file);
 assert.ok(!files.some(f=>/^(browser|relationships|dist\/wasm|investigations|tests|site)\//.test(f)),'Retired API and demo/test trees must not ship');
 const viteVersion=JSON.parse(await readFile(path.join(root,'node_modules/vite/package.json'),'utf8')).version;
 await writeFile(path.join(temp,'package.json'),JSON.stringify({private:true,type:'module',dependencies:{'@johnhenry/constrain':`file:./${packed.filename}`,vite:viteVersion}}));
 await run('npm',['install','--ignore-scripts','--prefer-offline','--no-audit','--no-fund'],{cwd:temp,maxBuffer:4*1024*1024});
 // Check relative documentation links in the installed package.
 const installed=path.join(temp,'node_modules/@johnhenry/constrain');
 for(const file of files.filter(name=>name==='README.md'||name.startsWith('docs/'))){
  const text=await readFile(path.join(installed,file),'utf8');
  for(const [,href] of text.matchAll(/\]\(([^)]+)\)/g)){
   if(/^(?:[a-z]+:|#)/i.test(href))continue;
   const target=path.posix.join(path.posix.dirname(file),href.split('#')[0]);
   assert.ok(files.includes(target),file+' links to missing '+target);
  }
 }
 // Compile the published guide against the installed tarball, outside this checkout.
 const guide=await readFile(path.join(installed,'docs/typescript.md'),'utf8');
 const examples=[...guide.matchAll(/```ts\n([\s\S]*?)```/g)];
 assert.ok(examples.length>=4);
 const paths=await Promise.all(examples.map(async ([,code],i)=>{
  const file=path.join(temp,'guide-'+i+'.mts');
  await writeFile(file,code);
  return file;
 }));
 const imports=[];
 for(const [name,{packages}] of typeReference().definitions){
  for(const entry of packages)imports.push(`import type { ${name} as Check${imports.length} } from '${entry}';`);
 }
 const types=path.join(temp,'reference-imports.mts');
 await writeFile(types,imports.join('\n'));
 paths.push(types);
 await run(process.execPath,[path.join(root,'node_modules/typescript/bin/tsc'),'--strict','--noEmit','--module','NodeNext','--target','ES2022',...paths],{cwd:temp}).catch(error=>{console.error(error.stdout);throw error;});
 await writeFile(path.join(temp,'check.mjs'),`
 import assert from 'node:assert/strict';
 import {nonlinear} from '@johnhenry/constrain/nonlinear';
 import {equalWidth,centerOn,align,span} from '@johnhenry/constrain/recipes';
 import {createState,reduce} from '@johnhenry/constrain/core';
 import {recordEdits,replay} from '@johnhenry/constrain/recording';
 import {describeCommands} from '@johnhenry/constrain/commands';
 import {hostSync,joinSync} from '@johnhenry/constrain/sync';
 import * as api from '@johnhenry/constrain';import * as alias from '@johnhenry/constrain/model';
 assert.deepEqual(Object.keys(api).sort(),['atLeast','atMost','createLayout','constrain','createModel','createPalette','distribute','equal','share','sum',... 'prefer createFrameScheduler select average weightedSum weightedAverage lerp between within ordered spaced evenlySpaced proportional mirror total product min max hypot clamp checkSnapshot migrateSnapshot restoreSnapshot diffSnapshots'.split(' ')].sort());assert.equal(api.createModel,alias.createModel);
 const core=createState({kind:'scalars',values:{a:1,b:2}});assert.ok(core.ok);const moved=reduce(core.state,{type:'edit',target:'a',value:5});assert.equal(moved.values.a,5);assert.equal(typeof align,'function');assert.equal(typeof span,'function');assert.equal(typeof hostSync,'function');assert.equal(typeof joinSync,'function');{const live=api.createModel({values:{a:1}});const rec=recordEdits(live);live.edit('a',4);const played=replay(rec.export());assert.equal(played.ok,true);assert.equal(played.values.a,4);assert.equal(describeCommands(core.state).ok,true);}
 for(const subpath of ['relationships','affine','compiler','vite','auto'])await assert.rejects(()=>import('@johnhenry/constrain/'+subpath),{code:'ERR_PACKAGE_PATH_NOT_EXPORTED'});
 const area=api.createModel({values:{x:2,y:4},solver:nonlinear()});
 assert.ok(area.add(api.equal(area.refs.y,area.refs.x.squared())).ok);
 assert.equal(area.edit('x',3).values.y,9);
 assert.equal(api.constrain,alias.constrain);
 const m=api.constrain({a:1,b:2});assert.ok(m.add(api.share([m.variable('a'),m.variable('b')])).ok);assert.ok(m.edit('a',5).ok);assert.equal(m.values.b,5);
 const layout=api.createLayout({bounds:{width:600,height:400},objects:{a:{x:20,y:20,width:100,height:80},b:{x:200,y:100,width:120,height:100}}});const a=layout.object('a'),b=layout.object('b');assert.ok(layout.add(equalWidth([a,b]),centerOn(a,b)).ok);assert.equal(layout.values.a.width,layout.values.b.width);
 `);await run(process.execPath,['check.mjs'],{cwd:temp});
 await writeFile(path.join(temp,'vite.config.mjs'),"export default {base:'/audit/'};\n");
 await writeFile(path.join(temp,'index.html'),'<!doctype html><meta charset="utf-8"><title>Installed Constrain model</title><button id="edit">Edit</button><output id="status"></output><div id="swatch"></div><script type="module" src="./index.mjs"></script>');
 await writeFile(path.join(temp,'index.mjs'),`
 import {createLayout,createPalette,share,equal} from '@johnhenry/constrain';
 const a={x:32,y:60,width:140,height:90},b={x:196,y:60,width:140,height:90};
 const layout=createLayout({bounds:{width:760,height:420},objects:{a,b}}),ar=layout.object(a),br=layout.object(b);
 layout.add(share([ar.width,br.width]),equal(br.left,ar.right.plus(24)));
 const palette=createPalette({colors:{brand:{lightness:.65,chroma:.08,hue:30}}});
 document.querySelector('#swatch').style.background=palette.css('brand');
 document.querySelector('#edit').onclick=()=>{const result=layout.edit(a,{x:100});document.querySelector('#status').textContent=JSON.stringify(result.values);};
 globalThis.installed={layout,palette};
 `);
 await run(process.execPath,[path.join(temp,'node_modules/vite/bin/vite.js'),'build'],{cwd:temp,maxBuffer:4*1024*1024});
 const {preview}=await import(pathToFileURL(path.join(temp,'node_modules/vite/dist/node/index.js')));server=await preview({root:temp,configFile:path.join(temp,'vite.config.mjs'),preview:{host:'127.0.0.1',port:0,strictPort:false}});
 const report={tarballBytes:packed.size,unpackedBytes:packed.unpackedSize,files:files.length,browsers:{}};
 for(const [name,type]of Object.entries({chromium,firefox,webkit})){
  const browser=await type.launch();try{const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/audit/`);await page.waitForFunction(()=>globalThis.installed);await page.click('#edit');const values=await page.evaluate(()=>installed.layout.values);assert.equal(values.a.x,100);assert.equal(values.b.x,264);assert.match(await page.locator('#swatch').getAttribute('style'),/oklch/);assert.equal(await page.evaluate(()=>performance.getEntriesByType('resource').some(r=>r.name.endsWith('.wasm'))),false);assert.deepEqual(errors,[]);report.browsers[name]='passed';}finally{await browser.close();}
 }
 await mkdir(new URL('../test-results/',import.meta.url),{recursive:true});await writeFile(new URL('../test-results/package.json',import.meta.url),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
}finally{if(server)await new Promise(resolve=>server.httpServer.close(resolve));await rm(temp,{recursive:true,force:true});}
