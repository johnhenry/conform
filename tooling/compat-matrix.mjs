// Cross-package compatibility matrix (constrain#16): a packed build of this checkout and published Constrain, against published and
// development Window Algebra, each in a throwaway consumer with only those two installed. Neither core imports the other; this is
// where drift between them shows up, in the declarations and at run time. Needs network for npm and (for a development Window
// Algebra) git. Both repositories are public: no token.
//
//   node tooling/compat-matrix.mjs                         the default matrix, a table, exit 1 on any failure
//   node tooling/compat-matrix.mjs --json report.json      also write the report (versions, commit IDs and every check)
//   node tooling/compat-matrix.mjs --constrain dev,0.1.0 --window-algebra published,main,none
//   node tooling/compat-matrix.mjs --composition           the optional composition matrix (core only, Window Algebra only, ecmanim only, all)
//   node tooling/compat-matrix.mjs --keep                  keep the consumers in the temp directory for inspection
//
// Constrain: `dev` (npm pack of this checkout), `latest` or a version such as `0.1.0` (from npm). Window Algebra: `published`
// (latest on npm), a version, `none`, `path:/a/checkout` (or WINDOW_ALGEBRA=/a/checkout), or a git ref such as `main` or
// `feat/wa-8-extension-data-proposal` cloned from github.com/johnhenry/window-algebra. A check is `pass`, `fail`, `unsupported`
// (the installed release lacks the capability: not a regression) or `skipped`.
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,mkdir,writeFile,readFile,cp,rm} from 'node:fs/promises';
import {tmpdir,platform,arch} from 'node:os';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const run=promisify(execFile),root=fileURLToPath(new URL('../',import.meta.url)),here=path.join(root,'tooling/compat');
const args=process.argv.slice(2),flag=name=>args.includes(`--${name}`),option=(name,fallback)=>{const i=args.indexOf(`--${name}`);return i<0?fallback:args[i+1];};
const list=(name,fallback)=>String(option(name,fallback)).split(',').map(s=>s.trim()).filter(Boolean);
const GIT='https://github.com/johnhenry/window-algebra.git';
const temp=await mkdtemp(path.join(tmpdir(),'constrain-compat-'));
const sh=(cmd,argv,opts={})=>run(cmd,argv,{maxBuffer:16*1024*1024,...opts});
const lock=async file=>createHash('sha256').update(await readFile(file)).digest('hex').slice(0,16);
const gitHead=async cwd=>(await sh('git',['rev-parse','HEAD'],{cwd}).catch(()=>({stdout:''}))).stdout.trim()||undefined;

// ---- the builds to install (made once, reused by every combination)
const builds={constrain:new Map(),windowAlgebra:new Map()};
const packConstrain=async name=>{
 if(builds.constrain.has(name))return builds.constrain.get(name);
 let entry;
 if(name==='dev'){
  // --ignore-scripts skips `prepack`, which needs the WASM build: the geometry extension is not part of this matrix
  const {stdout}=await sh('npm',['pack','--ignore-scripts','--json','--pack-destination',temp],{cwd:root});
  const packed=JSON.parse(stdout)[0],file=path.join(temp,packed.filename);
  entry={build:'development',label:'constrain dev (packed)',spec:`file:${file}`,version:packed.version,commit:await gitHead(root),tarball:packed.filename,sha:await lock(file)};
 }else{
  const version=name==='latest'?(await sh('npm',['view','@johnhenry/constrain','version'])).stdout.trim():name;
  entry={build:'published',label:`constrain ${version} (published)`,spec:version,version,commit:undefined,integrity:(await sh('npm',['view',`@johnhenry/constrain@${version}`,'dist.integrity']).catch(()=>({stdout:''}))).stdout.trim()||undefined};
 }
 builds.constrain.set(name,entry);return entry;
};
const prepareWindowAlgebra=async name=>{
 if(builds.windowAlgebra.has(name))return builds.windowAlgebra.get(name);
 let entry;
 if(name==='none')entry={build:'none',label:'window-algebra not installed',spec:null};
 else if(name==='published'||/^\d+\.\d+\.\d+/.test(name)){
  const version=name==='published'?(await sh('npm',['view','@johnhenry/window-algebra','version'])).stdout.trim():name;
  entry={build:'published',label:`window-algebra ${version} (published)`,spec:version,version,integrity:(await sh('npm',['view',`@johnhenry/window-algebra@${version}`,'dist.integrity']).catch(()=>({stdout:''}))).stdout.trim()||undefined};
 }else{
  const local=name.startsWith('path:')?name.slice(5):name==='dev'&&process.env.WINDOW_ALGEBRA?process.env.WINDOW_ALGEBRA:null;
  const dir=local??path.join(temp,`wa-${name.replace(/\W/g,'_')}`);
  if(!local)await sh('git',['clone','--depth','1','--branch',name==='dev'?'main':name,GIT,dir]);
  const version=JSON.parse(await readFile(path.join(dir,'package.json'),'utf8')).version;
  const {stdout}=await sh('npm',['pack','--json','--pack-destination',temp],{cwd:dir});
  const packed=JSON.parse(stdout)[0];
  entry={build:'development',label:`window-algebra ${version} (development ${name==='dev'?'main':name})`,spec:`file:${path.join(temp,packed.filename)}`,version,commit:await gitHead(dir),sha:await lock(path.join(temp,packed.filename))};
 }
 builds.windowAlgebra.set(name,entry);return entry;
};

// ---- one consumer
const consume=async(constrainName,waName,{extra=[],label}={})=>{
 const c=constrainName?await packConstrain(constrainName):null,w=await prepareWindowAlgebra(waName);
 const dir=path.join(temp,`consumer-${Math.random().toString(36).slice(2,8)}`);
 await mkdir(dir,{recursive:true});
 const deps={typescript:'5.9.3',semver:'7.7.2',...(c?{'@johnhenry/constrain':c.spec}:{}),...(w.spec?{'@johnhenry/window-algebra':w.spec}:{}),...Object.fromEntries(extra.map(e=>[e,'latest']))};
 await writeFile(path.join(dir,'package.json'),JSON.stringify({private:true,type:'module',dependencies:deps}));
 await cp(path.join(here,'types.mts'),path.join(dir,'types.mts'));await cp(path.join(here,'types-current.mts'),path.join(dir,'types-current.mts'));await cp(path.join(here,'consumer.mjs'),path.join(dir,'consumer.mjs'));await cp(path.join(here,'classify.mjs'),path.join(dir,'classify.mjs'));
 const row={combination:label??`${c?.label??'constrain not installed'} + ${w.label}`,constrain:c&&{version:c.version,commit:c.commit,sha:c.sha,integrity:c.integrity},windowAlgebra:w.spec&&{version:w.version,commit:w.commit,sha:w.sha,integrity:w.integrity},node:process.version,checks:[]};
 try{
  // --legacy-peer-deps: a peer range this Constrain does not satisfy is a finding (the consumer reports it), not an install failure
  await sh('npm',['install','--ignore-scripts','--legacy-peer-deps','--no-audit','--no-fund','--prefer-offline'],{cwd:dir});
  const {stdout}=await sh(process.execPath,['consumer.mjs',JSON.stringify({constrain:Boolean(c),windowAlgebra:Boolean(w.spec),ecmanim:extra.includes('ecmanim'),builds:{constrain:c?.build,windowAlgebra:w.build}})],{cwd:dir});
  row.checks=JSON.parse(stdout.trim().split('\n').at(-1)).checks;
 }catch(error){row.checks=[{name:'install and run',status:'fail',detail:String(error.stderr??error.message).split('\n').slice(0,6).join(' | ')}];}
 row.dir=dir;
 return row;
};

// ---- the composition matrix: separate, optional (constrain#16, ecmanim#200)
const compose=async()=>{
 const rows=[];
 const c=await packConstrain(option('constrain','dev').split(',')[0]);
 const w=await prepareWindowAlgebra(option('window-algebra','published').split(',')[0]);
 const cases=[['core only',{constrain:true,wa:false,ecmanim:false}],['Window Algebra only',{constrain:false,wa:true,ecmanim:false}],['ecmanim only',{constrain:false,wa:false,ecmanim:true}],['core + Window Algebra',{constrain:true,wa:true,ecmanim:false}],['core + ecmanim',{constrain:true,wa:false,ecmanim:true}],['all three',{constrain:true,wa:true,ecmanim:true}]];
 for(const [name,want] of cases){
  const dir=path.join(temp,`compose-${name.replace(/\W+/g,'-')}`);await mkdir(dir,{recursive:true});
  const deps={typescript:'5.9.3',esbuild:'0.28.2',...(want.constrain?{'@johnhenry/constrain':c.spec}:{}),...(want.wa&&w.spec?{'@johnhenry/window-algebra':w.spec}:{}),...(want.ecmanim?{ecmanim:'latest'}:{})};
  await writeFile(path.join(dir,'package.json'),JSON.stringify({private:true,type:'module',dependencies:deps}));
  const checks=[];
  try{
   await sh('npm',['install','--ignore-scripts','--no-audit','--no-fund','--prefer-offline'],{cwd:dir});
   // which packages does each import load? (a resolve hook that records every package a module graph touches)
   await writeFile(path.join(dir,'hooks.mjs'),`let port;export function initialize(data){port=data.port;}export async function resolve(specifier,context,next){const result=await next(specifier,context);const m=/node_modules\\/((?:@[^/]+\\/)?[^/]+)/.exec(result.url);if(m)port.postMessage(m[1]);return result;}`);
   await writeFile(path.join(dir,'trace.mjs'),`import {register} from 'node:module';import {MessageChannel} from 'node:worker_threads';const {port1,port2}=new MessageChannel();const seen=new Set();port1.on('message',m=>seen.add(m));port1.unref();register('./hooks.mjs',{parentURL:import.meta.url,data:{port:port2},transferList:[port2]});process.on('exit',()=>console.log('LOADED '+JSON.stringify([...seen])));`);
   const probe=async(name,code,forbidden)=>{
    const file=path.join(dir,`p-${checks.length}.mjs`);await writeFile(file,code+'\nawait new Promise(r=>setTimeout(r,150));');
    try{const {stdout}=await sh(process.execPath,['--import','./trace.mjs',file],{cwd:dir});const loaded=JSON.parse(/LOADED (.*)/.exec(stdout)?.[1]??'[]');
     const bad=forbidden.filter(f=>loaded.includes(f));if(!loaded.length)throw new Error('the resolve hook recorded nothing, so this check would pass vacuously');checks.push({name,status:bad.length?'fail':'pass',detail:bad.length?`also loaded ${bad.join(', ')}`:`loaded ${loaded.join(', ')||'nothing'}`});}
    catch(error){checks.push({name,status:'fail',detail:String(error.stderr??error.message).split('\n').slice(0,3).join(' | ')});}
   };
   if(want.constrain){
    await probe('constrain core imports no peer',`import '@johnhenry/constrain';`,['@johnhenry/window-algebra','ecmanim']);
    await probe('constrain/window-algebra loads without loading Window Algebra',`import '@johnhenry/constrain/window-algebra';`,['@johnhenry/window-algebra','ecmanim']);
    await probe('constrain/ecmanim loads without loading ecmanim',`import '@johnhenry/constrain/ecmanim';`,['@johnhenry/window-algebra']).then(()=>{},()=>{});
   }
   if(want.wa)await probe('Window Algebra imports no Constrain',`import '@johnhenry/window-algebra';`,['@johnhenry/constrain','ecmanim']);
   if(want.ecmanim)await probe('ecmanim imports no Constrain',`import 'ecmanim';`,['@johnhenry/constrain','@johnhenry/window-algebra']);
   // browser bundling of every combination's entries
   const entries=[...(want.constrain?[`@johnhenry/constrain`,`@johnhenry/constrain/window-algebra`]:[]),...(want.wa?[`@johnhenry/window-algebra`]:[])];
   if(entries.length){
    await writeFile(path.join(dir,'bundle.mjs'),`import {build} from 'esbuild';const out=await build({stdin:{contents:${JSON.stringify(entries.map(e=>`import * as m${entries.indexOf(e)} from '${e}';globalThis.x${entries.indexOf(e)}=m${entries.indexOf(e)};`).join(''))},resolveDir:process.cwd()},bundle:true,format:'esm',platform:'browser',write:false,minify:true,external:['ecmanim','@dimforge/*','elkjs*','node:*']});console.log('BUNDLE '+out.outputFiles[0].contents.length);`);
    try{const {stdout}=await sh(process.execPath,['bundle.mjs'],{cwd:dir});checks.push({name:'browser bundle of the entries',status:'pass',detail:`${/BUNDLE (\d+)/.exec(stdout)?.[1]} bytes`});}
    catch(error){checks.push({name:'browser bundle of the entries',status:'fail',detail:String(error.stderr??error.message).split('\n').slice(0,3).join(' | ')});}
   }
  }catch(error){checks.push({name:'install',status:error.stderr&&/404|E404/.test(error.stderr)?'unsupported':'fail',detail:String(error.stderr??error.message).split('\n').slice(0,3).join(' | ')});}
  rows.push({combination:name,constrain:want.constrain?{version:c.version,commit:c.commit}:undefined,windowAlgebra:want.wa&&w.spec?{version:w.version,commit:w.commit}:undefined,node:process.version,checks});
 }
 return rows;
};

const rows=[];
try{
 if(flag('composition'))rows.push(...await compose());
 else{
  const cs=list('constrain','dev,0.1.0'),ws=list('window-algebra',process.env.WINDOW_ALGEBRA?'published,path:'+process.env.WINDOW_ALGEBRA:'published,dev,none');
  for(const c of cs)for(const w of ws)rows.push(await consume(c,w));
  // an independent install of each core, without the optional peer
  rows.push(await consume(null,'published',{label:'window-algebra alone (published)'}));
 }
}finally{
 const keep=flag('keep');
 const symbol={pass:'ok  ',fail:'FAIL',unsupported:'n/a ',skipped:'skip'};
 let failed=0;
 console.log(`node ${process.version} ${platform()} ${arch()}\n`);
 for(const row of rows){
  console.log(row.combination+`  [${[row.constrain&&`constrain ${row.constrain.version}${row.constrain.commit?` @${row.constrain.commit.slice(0,8)}`:''}`,row.windowAlgebra&&`window-algebra ${row.windowAlgebra.version}${row.windowAlgebra.commit?` @${row.windowAlgebra.commit.slice(0,8)}`:''}`].filter(Boolean).join(', ')}]`);
  for(const check of row.checks){if(check.status==='fail')failed+=1;console.log(`  ${symbol[check.status]} ${check.name}${check.detail&&check.status!=='pass'?`: ${check.detail}`:check.detail&&typeof check.detail==='string'&&check.detail.length<80?` (${check.detail})`:''}`);}
 }
 const json=option('json');
 if(json)await writeFile(json,JSON.stringify({node:process.version,platform:`${platform()} ${arch()}`,generated:new Date().toISOString(),rows:rows.map(({dir:_d,...r})=>r)},null,1));
 if(!keep)await rm(temp,{recursive:true,force:true});else console.log(`\nconsumers kept in ${temp}`);
 console.log(`\n${failed?`${failed} failing check${failed===1?'':'s'}`:'no failing checks'} (n/a means the installed release lacks the capability, not a regression)`);
 if(failed)process.exitCode=1;
}
