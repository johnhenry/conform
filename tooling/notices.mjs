import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root=fileURLToPath(new URL('../',import.meta.url));
const {stdout}=await promisify(execFile)('cargo',['metadata','--locked','--offline','--format-version','1'],{cwd:root,maxBuffer:16*1024*1024});
const extensionMetadata=await promisify(execFile)('cargo',['metadata','--manifest-path','extensions/rust/Cargo.toml','--locked','--offline','--format-version','1'],{cwd:root,maxBuffer:16*1024*1024});
const dependencies=[...new Map([...JSON.parse(stdout).packages,...JSON.parse(extensionMetadata.stdout).packages].filter(p=>!['gss-layout','gss-geometry'].includes(p.name)).map(p=>[`${p.name}@${p.version}`,p])).values()].sort((a,b)=>`${a.name}@${a.version}`.localeCompare(`${b.name}@${b.version}`));
let text='# Third-party notices\n\nGenerated from Cargo.lock and downloaded crate license files by `node tooling/notices.mjs`. Includes build-time and target-specific dependencies as well as runtime dependencies. Identical texts are shared below without removing attribution. These declarations are upstream metadata, not a legal opinion.\n\n| Crate | Declared license | Included texts |\n| --- | --- | --- |\n';
const texts=new Map();
for(const pkg of dependencies){
 const directory=path.dirname(pkg.manifest_path),entries=await readdir(directory,{withFileTypes:true});
 const files=entries.filter(e=>e.isFile()&&/^(LICENSE|LICENCE|COPYING|NOTICE)/i.test(e.name)).map(e=>e.name).sort();
 if(!files.length)throw new Error(`No license text found for ${pkg.name}@${pkg.version}`);
 const links=[];
 for(const file of files){const content=(await readFile(path.join(directory,file),'utf8')).trim();if(!texts.has(content))texts.set(content,{id:texts.size+1,users:[]});const entry=texts.get(content);entry.users.push(`${pkg.name} ${pkg.version} / ${file}`);links.push(`[${file}](#license-${entry.id})`);}
 text+=`| ${pkg.name} ${pkg.version} | ${pkg.license} | ${links.join(', ')} |\n`;
}
for(const [content,{id,users}] of texts)text+=`\n## License ${id}\n\nUsed by: ${users.join('; ')}.\n\n\`\`\`text\n${content}\n\`\`\`\n`;
for (const name of ['elkjs','@dimforge/rapier2d-compat','@lume/kiwi']) {
 const directory=path.join(root,'node_modules',name),pkg=JSON.parse(await readFile(path.join(directory,'package.json'),'utf8'));
 text+=`\n## Optional JavaScript engine: ${name} ${pkg.version}\n\nDeclared license: ${pkg.license}. ${name==='@lume/kiwi'?'Packaged dependency; loaded only by the explicitly selected JavaScript affine backend.':'Installed by consumers only when using this engine.'}\n`;
 const files=(await readdir(directory)).filter(file=>/^(LICENSE|LICENCE|COPYING|NOTICE)/i.test(file));
 if(!files.length)throw new Error(`Missing license for ${name}`);
 for(const file of files)text+=`\n${file}\n\n\`\`\`text\n${await readFile(path.join(directory,file),'utf8')}\n\`\`\`\n`;
}
await writeFile(path.join(root,'THIRD_PARTY_NOTICES.md'),text);
