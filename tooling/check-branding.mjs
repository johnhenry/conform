import {execFileSync} from 'node:child_process';
import {existsSync,readFileSync,readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';

const root=fileURLToPath(new URL('../',import.meta.url));
const run=(command,args)=>execFileSync(command,args,{cwd:root,encoding:'utf8'});
// Match complete names and identifier prefixes, ignoring random base64 substrings.
const retired=/(?:^|[^a-zA-Z0-9])[gG][sS][sS](?=$|[^a-z0-9])/;
const issues=[];
const check=(file,content)=>{
 if(retired.test(file))issues.push(file);
 if(/\.(?:jpe?g|png|woff2?)$/i.test(file))return;
 const text=content.toString('utf8');
 if(!retired.test(text))return;
 for(const [index,line] of text.split('\n').entries()){
  if(file==='LICENSE'&&line==='Copyright (c) 2026 GSS for Rust contributors')continue;
  // The old storage key remains readable so saved designs survive upgrades.
  const workspace=['site/editor/index.mjs','tests/editor-browser.mjs'].includes(file)||
   /^site\/dist\/assets\/workspace-[\w-]+\.js$/.test(file);
  const value=workspace?line.replaceAll('gss-affine-workspace-v2',''):line;
  if(retired.test(value))issues.push(`${file}:${index+1}`);
 }
};
const inspect=file=>check(file,readFileSync(join(root,file)));
const source=run('git',['ls-files','-z','--cached','--others','--exclude-standard']).split('\0')
 .filter(file=>file&&join(root,file)!==fileURLToPath(import.meta.url)&&existsSync(join(root,file)));
for(const file of source)inspect(file);
const demo='site/dist';
if(!existsSync(join(root,demo,'index.html')))throw new Error('Run npm run build first.');
for(const file of readdirSync(join(root,demo),{recursive:true,withFileTypes:true})){
 if(file.isFile())inspect(join(file.parentPath,file.name).slice(root.length));
}
const [pack]=JSON.parse(run('npm',['pack','--dry-run','--json']));
for(const {path} of pack.files)inspect(path);
if(issues.length)throw new Error('Retired branding found in '+[...new Set(issues)].join(', '));
console.log(`Checked ${source.length} source files, the built site and ${pack.files.length} package files.`);
