import {readFile,readdir,writeFile,mkdir} from 'node:fs/promises';
import {gzipSync} from 'node:zlib';
const root=new URL('../',import.meta.url);
const inventory=async files=>{
  let sourceBytes=0,nonblankLines=0;
  for(const file of files){const text=await readFile(new URL(file,root),'utf8');sourceBytes+=Buffer.byteLength(text);nonblankLines+=text.split('\n').filter(line=>line.trim()).length;}
  return {files,sourceBytes,nonblankLines};
};
const report={environment:{node:process.version},source:{
  javascript:await inventory(['investigations/retired-api/relationships/solver.mjs','site/editor/engines/javascript.mjs','site/editor/javascript.worker.mjs']),
  gss:await inventory(['investigations/retired-site/editor/engines/gss.mjs','investigations/retired-site/editor/gss.worker.mjs']),
  shared:await inventory(['investigations/retired-api/relationships/model.mjs','site/editor/model.mjs','site/editor/worker-service.mjs','site/editor/client.mjs','site/editor/index.mjs','site/editor/scenarios.mjs','site/editor.html','site/editor/style.css','site/demo.css','tooling/demo-shell.mjs']),
  gssCoreDependency:await inventory((await readdir(new URL('src/',root))).filter(file=>file.endsWith('.rs')).map(file=>`src/${file}`)),
},production:{},notes:['Source counts are nonblank physical lines and UTF-8 bytes; formatting affects line counts.','Shared code includes UI, CSS, model validation, history, storage, worker protocol, conflict reduction and replay.','Engine bundles include duplicated worker-side shared code; raw/gzip sums are per independently compressed file.','Core dependency includes reusable Rust source, not third-party Rust dependencies, build tooling or generated Wasm glue.','Download inventory is not measured network transfer or cold-start time. Cache and server compression change transfer costs.']};
try{
  const assets=await readdir(new URL('site/dist/assets/',root));
  for(const [name,pattern]of Object.entries({javascript:/^javascript\.worker-/,gss:/^(gss\.worker-|gss_layout_bg-.*\.wasm$)/,shared:/^(demo-.*\.css$|editor-.*\.(js|css)$|modulepreload-polyfill-)/})){
    const files=[];for(const file of assets.filter(f=>pattern.test(f))){const bytes=await readFile(new URL(`site/dist/assets/${file}`,root));files.push({file,rawBytes:bytes.length,gzipBytes:gzipSync(bytes).length});}
    report.production[name]={files,rawBytes:files.reduce((sum,f)=>sum+f.rawBytes,0),gzipBytes:files.reduce((sum,f)=>sum+f.gzipBytes,0)};
  }
}catch{}
await mkdir(new URL('test-results/',root),{recursive:true});await writeFile(new URL('test-results/editor-burden.json',root),JSON.stringify(report,null,2));
console.log(JSON.stringify(report,null,2));
