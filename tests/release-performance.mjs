import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { chromium, firefox, webkit } from 'playwright';
import init, {compile_gss, LayoutEngine} from '../dist/wasm/gss_layout.js';
const wasm=await init({module_or_path:await readFile(new URL('../dist/wasm/gss_layout_bg.wasm',import.meta.url))});
const sourceFor=count=>`@layout #perf { input total: number; ${Array.from({length:count},(_,i)=>`var x${i}: number; x${i} >= 0; x${i} == 10 !strong;`).join(' ')} ${Array.from({length:count},(_,i)=>`x${i}`).join(' + ')} == total; }`;
const stats=values=>{const sorted=[...values].sort((a,b)=>a-b);return {samples:values.length,medianMs:sorted[Math.floor(sorted.length*.5)],p95Ms:sorted[Math.min(sorted.length-1,Math.ceil(sorted.length*.95)-1)],maxMs:sorted.at(-1)};};
const report={browserWorkload:'24 DOM widths coupled to 24 numeric variables, one shared budget, required nonnegativity, strong preferred sizes',environment:{platform:process.platform,arch:process.arch,node:process.version},wasm:JSON.parse(await readFile(new URL('../dist/metrics.json',import.meta.url),'utf8')),nativeWasm:{},browsers:{},notes:['Local headless synthetic results, not a production performance SLA.','Solve includes JSON transport; browser timings end at stable event and a subsequent animation-frame opportunity, not a guaranteed paint.','Wasm linear-memory size is an allocator high-water mark, not live heap usage or proof of absence of leaks.']};
const snapshot={inputs:{},root:{inline_start:0,block_start:0,inline_size:1000,block_size:600},boxes:{},rem:16,em:16,viewport_inline_size:1000,viewport_block_size:600};
for(const count of [8,24,48]){
 const engine=new LayoutEngine(JSON.stringify(JSON.parse(compile_gss(sourceFor(count))).layouts[0])),samples=[];
 try{for(let i=0;i<40;i++){
  snapshot.inputs.total=count*10+i%7;const data=JSON.stringify(snapshot),start=performance.now();const solution=JSON.parse(engine.solve(data));const elapsed=performance.now()-start;
  assert.ok(Math.abs(Object.values(solution.values).reduce((sum,v)=>sum+v.value,0)-snapshot.inputs.total)<.001);
  if(i>=10)samples.push(elapsed);
 }}finally{engine.free();}
 report.nativeWasm[count]=stats(samples);
}
report.memoryBytes=[];
for(let round=0;round<4;round++){
 const engine=new LayoutEngine(JSON.stringify(JSON.parse(compile_gss(sourceFor(24))).layouts[0]));
 try{for(let i=0;i<150;i++){snapshot.inputs.total=240+i%11;engine.solve(JSON.stringify(snapshot));}}finally{engine.free();}
 report.memoryBytes.push(wasm.memory.buffer.byteLength);
}
const server=await createServer({configFile:fileURLToPath(new URL('./fixtures/composition/vite.config.mjs',import.meta.url)),server:{host:'127.0.0.1',port:0,strictPort:false}});await server.listen();
try{for(const [name,type] of [['chromium',chromium],['firefox',firefox],['webkit',webkit]]){
 const browser=await type.launch();try{const page=await browser.newPage();await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/typed.html`);await page.waitForFunction(()=>globalThis.gssTypedApi);
 const samples=await page.evaluate(async source=>{
  document.body.innerHTML='<div id="perf" style="width:1000px;display:flex;flex-wrap:wrap;gap:4px">'+Array.from({length:24},(_,i)=>`<div class="card${i}" style="height:12px;background:purple"></div>`).join('')+'</div>';const {compile,mount}=gssTypedApi;
  const program=await compile(source),root=document.querySelector('#perf'),controller=await mount(root,program.layouts[0],{inputs:{total:240}});await controller.ready;
  const results=[];
  try{for(let i=0;i<35;i++){
    const start=performance.now();
    const elapsed=await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{root.removeEventListener('gss:layout',done);reject(new Error('Solve timed out'));},5000);
      const done=()=>{clearTimeout(timer);root.removeEventListener('gss:layout',done);const stable=performance.now()-start;requestAnimationFrame(()=>resolve({stable,nextFrame:performance.now()-start}));};
      root.addEventListener('gss:layout',done);controller.setInputs({total:241+i%11});
    });
    if(controller.lastDiagnostic)throw new Error(JSON.stringify(controller.lastDiagnostic));if(i>=5)results.push(elapsed);
  }}finally{controller.dispose();}return results;
 },sourceFor(24).replace(/}$/,Array.from({length:24},(_,i)=>`card${i}: one(> .card${i}); output card${i}.width; card${i}.width == x${i} * 1px;`).join(' ')+' }'));report.browsers[name]={version:browser.version(),inputToStable:stats(samples.map(s=>s.stable)),inputToNextFrame:stats(samples.map(s=>s.nextFrame))};
 }finally{await browser.close();}
}}finally{await server.close();}
await mkdir(new URL('../test-results/',import.meta.url),{recursive:true});await writeFile(new URL('../test-results/release-performance.json',import.meta.url),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
