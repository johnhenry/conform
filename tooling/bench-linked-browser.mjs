// Linked gestures in a real browser (constrain#11): input-to-render latency (median and p95), dropped frames, the cost of solving and
// of rendering separately, retained memory after repeated attach and detach, and the incremental download size of the adapter.
//   node tooling/bench-linked-browser.mjs [--json] [--moves 90] [--repeat 5]
// It drives the Compare page with real pointer events in Chromium (`CONSTRAIN_ENGINE=firefox|webkit` for another engine; memory needs Chromium).
import {fileURLToPath} from 'node:url';
import {gzipSync,brotliCompressSync} from 'node:zlib';
import {cpus,totalmem} from 'node:os';
import {createServer} from 'vite';
import {build} from 'esbuild';
import * as playwright from 'playwright';
const args=process.argv.slice(2),flag=name=>args.includes(`--${name}`),value=(name,fallback)=>{const i=args.indexOf(`--${name}`);return i<0?fallback:Number(args[i+1]);};
const MOVES=value('moves',90),REPEAT=value('repeat',5);
const configFile=fileURLToPath(new URL('./site.config.mjs',import.meta.url));
const q=(list,p)=>{const s=[...list].sort((a,b)=>a-b);return s.length?s[Math.min(s.length-1,Math.ceil(s.length*p)-1)]:0;};
const stat=list=>({median:+q(list,.5).toFixed(2),p95:+q(list,.95).toFixed(2),max:+Math.max(0,...list).toFixed(2),n:list.length});
// ---- download size: the adapter on its own, and with the core it needs
const size=async(entry,external=[])=>{
 const out=await build({entryPoints:[fileURLToPath(new URL(entry,import.meta.url))],bundle:true,minify:true,format:'esm',write:false,external,logLevel:'silent'});
 const code=out.outputFiles[0].contents;
 return {minified:code.length,gzip:gzipSync(code).length,brotli:brotliCompressSync(code).length};
};
const sizes={
 'adapter, links and persistent snap, inspect, groups (window-algebra.mjs, with the core and kiwi)':await size('../extensions/window-algebra.mjs',['@johnhenry/window-algebra','@johnhenry/window-algebra/*']),
 'core alone (model/index.mjs, with kiwi)':await size('../model/index.mjs'),
};
// the links alone: what 0.2.0 shipped, for the increment this release adds
const increments={};
for(const [name,file] of Object.entries({'links and policies':'../extensions/window-algebra-connection.mjs','persistent snap':'../extensions/window-algebra-snap.mjs','inspect and overlay':'../extensions/window-algebra-inspect.mjs','groups and conditions':'../extensions/window-algebra-groups.mjs'})){
 increments[name]=await size(file,['@johnhenry/window-algebra','../model/*','../model/index.mjs','../model/recipes.mjs','../model/layout.mjs','./window-algebra-links.mjs','./window-algebra-solve.mjs']).catch(()=>null);
}
const server=await createServer({configFile,server:{host:'127.0.0.1',port:0,strictPort:false}});await server.listen();
const url=`http://127.0.0.1:${server.httpServer.address().port}/compare.html`;
const engine=process.env.CONSTRAIN_ENGINE??'chromium';
const browser=await playwright[engine].launch(engine==='chromium'?{args:['--js-flags=--expose-gc','--enable-precise-memory-info']}:{});
const settle=page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
const openPage=async(constrain,features)=>{
 const page=await browser.newPage({viewport:{width:1440,height:1100}});
 await page.goto(url);await page.addStyleTag({content:'html{scroll-behavior:auto!important}'});
 await page.waitForFunction(()=>globalThis.compareDemo&&document.querySelector('#desk').dataset.ready==='true');await page.waitForLoadState('networkidle');await page.waitForTimeout(400);
 if(constrain){await page.evaluate(()=>document.querySelector('input[name=mode][value=constrain]').click());}
 if(features){await page.evaluate(()=>{document.querySelector('#groups-on').click();compareDemo.inspector.select('pair');});}
 await settle(page);
 return page;
};
/** One real drag of the editor's title with `MOVES` pointer moves, measuring what the page does with each. */
const gesture=async page=>{
 const bar=await page.evaluate(()=>{const r=compareDemo.renderer.elementFor('editor').querySelector('[data-wa-chrome-title]').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};});
 await page.evaluate(()=>{
  const b=globalThis.__bench={latency:[],frames:[],dispatch:[],commit:[],last:0};
  addEventListener('pointermove',e=>{const t0=e.timeStamp;requestAnimationFrame(()=>{const mc=new MessageChannel();mc.port1.onmessage=()=>{b.latency.push(performance.now()-t0);mc.port1.close();};mc.port2.postMessage(0);});},{capture:true});
  const wm=compareDemo.wm,dispatch=wm.dispatch.bind(wm);
  wm.dispatch=(...a)=>{const t=performance.now();const r=dispatch(...a);b.dispatch.push(performance.now()-t);return r;};
  const rend=compareDemo.renderer,commit=rend.commit.bind(rend);
  rend.commit=(...a)=>{const t=performance.now();const r=commit(...a);b.commit.push(performance.now()-t);return r;};
  let prev=performance.now();b.running=true;
  const loop=now=>{if(!b.running)return;b.frames.push(now-prev);prev=now;requestAnimationFrame(loop);};requestAnimationFrame(loop);
 });
 await page.mouse.move(bar.x,bar.y);await page.mouse.down();
 let seed=7;const rnd=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/2**32;};
 let x=bar.x,y=bar.y;
 for(let i=0;i<MOVES;i+=1){x+=(rnd()-.4)*7;y+=(rnd()-.5)*4;await page.mouse.move(x,y);if(i%2)await page.evaluate(()=>new Promise(r=>requestAnimationFrame(r)));}
 await page.mouse.up();await settle(page);
 return page.evaluate(()=>{const b=globalThis.__bench;b.running=false;return {latency:b.latency,frames:b.frames,dispatch:b.dispatch,commit:b.commit};});
};
const results={env:{node:process.version,platform:`${process.platform} ${process.arch}`,cpu:cpus()[0].model,cores:cpus().length,memoryGB:Math.round(totalmem()/2**30),engine,version:browser.version(),moves:MOVES,repeats:REPEAT,viewport:'1440x1100'},sizes,increments,gestures:{}};
for(const [name,constrain,features] of [['Window Algebra alone',false,false],['with Constrain (links)',true,false],['with Constrain, overlay, snap and groups on',true,true]]){
 const latency=[],frames=[],dispatch=[],commit=[],cold=[];
 for(let r=0;r<REPEAT;r+=1){
  const page=await openPage(constrain,features);
  const first=await gesture(page);                       // the first gesture of a page: cold (module warm-up, first solves, JIT)
  cold.push(q(first.latency,.5));
  const steady=await gesture(page);
  latency.push(...steady.latency);dispatch.push(...steady.dispatch);commit.push(...steady.commit);frames.push(...steady.frames);
  await page.close();
 }
 const base=q(frames,.5)||16.7;
 const dropped=frames.filter(f=>f>base*1.5).reduce((n,f)=>n+Math.round(f/base)-1,0);
 results.gestures[name]={'input to render (ms)':stat(latency),'cold first gesture, median latency (ms)':+q(cold,.5).toFixed(2),'solving and state, per dispatch (ms)':stat(dispatch),'rendering, per commit (ms)':stat(commit),'frame interval (ms)':stat(frames),'dropped frames':dropped,frames:frames.length};
}
// ---- memory retained by repeated attach and detach (Chromium)
if(engine==='chromium'){
 const page=await openPage(true,false);
 const heap=()=>page.evaluate(async()=>{for(let i=0;i<3;i+=1){globalThis.gc();await new Promise(r=>setTimeout(r,30));}return performance.memory.usedJSHeapSize;});
 const attach=n=>page.evaluate(async n=>{
  const m=compareDemo.adapter;
  const wm=compareDemo.wm,connection=compareDemo.connection;
  for(let i=0;i<n;i+=1){
   const snap=m.createSnap(wm,connection),groups=m.createGroups(wm,connection);
   groups.define({id:'g',members:['editor','preview'],link:{gap:5}});groups.undefine('g');
   snap.dispose();groups.dispose();
  }
 },n);
 await attach(5);const before=await heap();
 await attach(200);const after=await heap();
 results.memory={'attach and detach cycles':200,'heap before (KB)':Math.round(before/1024),'heap after (KB)':Math.round(after/1024),'retained (KB)':Math.round((after-before)/1024),'per cycle (bytes)':Math.round((after-before)/200)};
 await page.close();
}
await browser.close();await server.close();
if(flag('json'))console.log(JSON.stringify(results,null,1));
else{
 console.log(JSON.stringify(results.env));
 console.log('\nDownload size (bytes)');for(const [k,v] of Object.entries(sizes))console.log(` ${k}: ${v.minified} min, ${v.gzip} gzip, ${v.brotli} brotli`);
 console.log(' increments (each module with the shared ones external):');for(const [k,v] of Object.entries(increments))console.log(`  ${k}: ${v?`${v.minified} min, ${v.gzip} gzip`:'n/a'}`);
 console.log('\nGestures');for(const [k,v] of Object.entries(results.gestures))console.log(` ${k}\n  ${JSON.stringify(v)}`);
 if(results.memory)console.log('\nMemory',JSON.stringify(results.memory));
}
