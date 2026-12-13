import {mkdtemp,cp,writeFile,readFile,rm,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import {join,resolve} from 'node:path';

const dest=resolve(process.argv[2]??'dist/packages');
await mkdir(dest,{recursive:true});
const {version,license,peerDependencies}=JSON.parse(await readFile('package.json','utf8'));
const packages=[];
for(const [kind,peer] of [['geometry'],['diagram','elkjs'],['physics','@dimforge/rapier2d-compat']]){
 const dir=await mkdtemp(join(tmpdir(),'constrain-pack-'));
 try{
  const name='@johnhenry/constrain-'+kind;
  const files=['LICENSE','THIRD_PARTY_NOTICES.md','extensions/index.mjs','extensions/index.d.mts',
   ...['.mjs','.worker.mjs','.d.mts'].map(ext=>'extensions/'+kind+ext)];
  if(kind==='geometry')files.push('dist/geometry/constrain_geometry.js','dist/geometry/constrain_geometry_bg.wasm');
  for(const file of files)await cp(file,join(dir,file));
  const entry='./extensions/'+kind;
  await writeFile(join(dir,'package.json'),JSON.stringify({
   name,version,license,private:true,type:'module',
   exports:{'.':{types:entry+'.d.mts',import:entry+'.mjs'}},
   dependencies:peer?{[peer]:peerDependencies[peer]}:{}
  },null,2));
  await writeFile(join(dir,'README.md'),'# '+name+'\n\nImport the '+kind+' runner directly from '+name+'. See [models and examples](https://github.com/johnhenry/constrain/blob/main/docs/solver-lab.md).\n');
  const [pack]=JSON.parse(execFileSync('npm',['pack','--json','--pack-destination',dest],{cwd:dir,encoding:'utf8'}));
  packages.push({name,filename:pack.filename});
 }finally{await rm(dir,{recursive:true,force:true});}
}
console.log(JSON.stringify(packages));
