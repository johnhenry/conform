import {build} from 'esbuild';
import {gzipSync} from 'node:zlib';
import {cpus} from 'node:os';
import assert from 'node:assert/strict';
import {createModel,equal} from '../model/index.mjs';
const {outputFiles:[bundle]}=await build({entryPoints:['model/index.mjs'],bundle:true,format:'esm',minify:true,write:false});
console.log(process.version,process.platform,process.arch,cpus()[0].model);
console.log('All core exports including Kiwi, minified bytes',bundle.contents.length,'gzip bytes',gzipSync(bundle.contents).length);
for(const count of [2,16,64]){
 const create=()=>{
  const model=createModel({values:Object.fromEntries(Array.from({length:count},(_,i)=>['v'+i,i]))});
  const refs=Object.values(model.refs);
  assert.ok(model.add(...refs.slice(1).map((v,i)=>equal(v,refs[i].plus(1)))).ok);
  return model;
 };
 const model=create();
 const sample=(size,run)=>{
  const times=[];
  for(let i=-25;i<size;i++){
   const start=performance.now();
   run(i);if(i>=0)times.push(performance.now()-start);
  }
  times.sort((a,b)=>a-b);
  return [.5,.95].map(q=>times[Math.ceil(size*q)-1].toFixed(3)).join(' / ');
 };
 console.log(count,'variables | create + rules',sample(100,create),'| edit',sample(500,i=>{
  const result=model.edit('v0',i);assert.equal(result.values['v'+(count-1)],i+count-1);
 }));
}
