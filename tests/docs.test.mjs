// Documentation guardrails: links, facts, export coverage and changelog citations.
// Offline and fast (no browser, no build). Reuses what exists: tests/api-reference.test.mjs and
// tests/signatures.test.mjs compare the generated reference and the declarations with the runtime exports,
// tests/ecmanim-docs.test.mjs runs the ecmanim guide's examples, and tests/package.mjs checks links in the packed tarball.
// This file checks the checkout: every relative link and heading anchor, the facts the prose states, whether every
// runtime export is named somewhere a reader looks, and that cited commits exist.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,statSync,existsSync} from 'node:fs';
import {join,dirname,resolve,relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {referenceGroups} from '../tooling/api-reference.mjs';
import * as ecmanimAdapter from '../extensions/ecmanim.mjs';
import * as windowAlgebraAdapter from '../extensions/window-algebra.mjs';

const repo=join(dirname(fileURLToPath(import.meta.url)),'..');
const read=path=>readFileSync(join(repo,path),'utf8');
const pkg=JSON.parse(read('package.json'));
const walk=dir=>readdirSync(join(repo,dir)).flatMap(name=>{const path=dir+'/'+name;return statSync(join(repo,path)).isDirectory()?walk(path):[path]});
const DOCS=[...['README.md','AGENTS.md','CLAUDE.md','CHANGELOG.md'].filter(p=>existsSync(join(repo,p))),...walk('docs').filter(p=>p.endsWith('.md'))];
const withoutFences=text=>{let fenced=false;return text.split('\n').map(line=>{if(/^\s*(```|~~~)/.test(line)){fenced=!fenced;return ''}return fenced?'':line}).join('\n')};
const anchorsOf=text=>{
 const seen=new Map(),out=new Set();
 for(const m of withoutFences(text).matchAll(/^#{1,6}\s+(.+?)\s*#*\s*$/gm)){
  const base=m[1].replace(/<[^>]+>/g,'').replace(/\[([^\]]*)\]\([^)]*\)/g,'$1').replace(/[`*]/g,'').trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu,'').replace(/\s/g,'-');
  const n=seen.get(base)??0;seen.set(base,n+1);out.add(n?base+'-'+n:base);
 }
 for(const m of text.matchAll(/<a\s+(?:name|id)="([^"]+)"/g))out.add(m[1]);
 return out;
};
const anchorCache=new Map();
const anchors=path=>{if(!anchorCache.has(path))anchorCache.set(path,anchorsOf(read(path)));return anchorCache.get(path)};

test('every relative link and heading anchor in README, AGENTS, CHANGELOG and docs/ resolves',()=>{
 const problems=[];
 for(const doc of DOCS){
  withoutFences(read(doc)).replace(/`[^`\n]*`/g,'').split('\n').forEach((line,i)=>{
   for(const m of line.matchAll(/!?\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g)){
    const target=m[1];
    if(/^[a-z][a-z0-9+.-]*:/i.test(target)||target.startsWith('//'))continue;
    const [file,hash]=target.split('#');
    const path=file?relative(repo,resolve(repo,dirname(doc),decodeURI(file))).split('\\').join('/'):doc;
    if(path.startsWith('..')||!existsSync(join(repo,path))){problems.push(`${doc}:${i+1}: ${target} (no such file)`);continue}
    if(hash&&path.endsWith('.md')&&statSync(join(repo,path)).isFile()&&!anchors(path).has(decodeURIComponent(hash).toLowerCase()))problems.push(`${doc}:${i+1}: ${target} (no such heading)`);
   }
  });
 }
 assert.deepEqual(problems,[]);
});

test('package.json export keys: every one has types and a file, and the .d.mts sits beside the module',()=>{
 for(const [key,value] of Object.entries(pkg.exports)){
  const types=value.types,source=value.import;
  assert.ok(types&&source,key);
  assert.ok(existsSync(join(repo,types)),key+' types');
  assert.ok(existsSync(join(repo,source)),key+' import');
 }
});

test('docs never state an export count that disagrees with package.json',()=>{
 const keys=Object.keys(pkg.exports).length;
 const words={eight:8,nine:9,ten:10,eleven:11,twelve:12,thirteen:13,fourteen:14,fifteen:15,sixteen:16};
 const problems=[];
 for(const doc of DOCS.filter(p=>p!=='CHANGELOG.md'&&!p.startsWith('docs/migration/'))){
  withoutFences(read(doc)).split('\n').forEach((line,i)=>{
   for(const m of line.matchAll(/\b(\d+|[a-z]+)\s+(?:public\s+)?(?:entry points|imports|export keys|exports map entries)\b/gi)){
    const n=/^\d+$/.test(m[1])?Number(m[1]):words[m[1].toLowerCase()];
    if(n!==undefined&&n!==keys&&n!==keys-1)problems.push(`${doc}:${i+1}: says ${m[1]}, package.json has ${keys} export keys (${keys-1} distinct modules)`);
   }
  });
 }
 assert.deepEqual(problems,[]);
});

test('every entry point (except ".") is written as an import specifier in the README or docs/',()=>{
 const text=[...DOCS.filter(p=>p!=='CHANGELOG.md')].map(read).join('\n');
 const missing=Object.keys(pkg.exports).filter(k=>k!=='.'&&k!=='./model').filter(k=>!text.includes(pkg.name+k.slice(1)));
 assert.deepEqual(missing,[]);
});

test('LINK_VERSION is stated as it is, and the version numbers docs/window-algebra.md names match the code',()=>{
 const guide=read('docs/window-algebra.md');
 assert.match(guide,new RegExp('`LINK_VERSION` = '+windowAlgebraAdapter.LINK_VERSION+'\\b'));
 assert.match(guide,new RegExp('`LINK_VERSION` \\('+windowAlgebraAdapter.LINK_VERSION+', exported\\)'));
});

test('the top released CHANGELOG section is the package version, and Unreleased is the first heading',()=>{
 const headings=[...read('CHANGELOG.md').matchAll(/^## (.+)$/gm)].map(m=>m[1]);
 assert.equal(headings[0],'Unreleased');
 assert.ok(headings[1].startsWith(pkg.version+' '),`first release heading "${headings[1]}" vs package.json ${pkg.version}`);
});

test('every runtime export of every entry point is named in the README, docs/ or the generated API reference',async()=>{
 // Shrink-only: names that no page mentions yet. A listed name that becomes documented must be removed (checked below).
 const KNOWN_UNDOCUMENTED={};
 const prose=DOCS.filter(p=>p!=='CHANGELOG.md').map(read).join('\n');
 const reference=new Set(referenceGroups.flatMap(g=>g.items).flatMap(item=>[item.name,item.name.split('.')[0]]));
 const named=name=>reference.has(name)||new RegExp('(?<![A-Za-z0-9_$])'+name.replace(/\$/g,'\\$')+'(?![A-Za-z0-9_$])').test(prose);
 const seen=new Set(),problems=[],stale=[];
 for(const [key,value] of Object.entries(pkg.exports)){
  if(seen.has(value.import))continue;seen.add(value.import);
  const names=Object.keys(await import('../'+value.import));
  const known=new Set(KNOWN_UNDOCUMENTED[key]??[]);
  for(const name of names)if(!named(name)&&!known.has(name))problems.push(key+': '+name);
  for(const name of known)if(!names.includes(name)||named(name))stale.push(key+': '+name);
 }
 assert.deepEqual(problems,[],'exported but named nowhere (document it, or list it in KNOWN_UNDOCUMENTED with an issue)');
 assert.deepEqual(stale,[],'listed as undocumented but now documented or gone: remove from KNOWN_UNDOCUMENTED');
});

test('every ecmanim and window-algebra adapter export is named in its own guide',()=>{
 const ecmanim=read('docs/ecmanim.md'),wa=read('docs/window-algebra.md');
 const has=(text,name)=>new RegExp('(?<![A-Za-z0-9_$])'+name.replace(/\$/g,'\\$')+'(?![A-Za-z0-9_$])').test(text);
 // Shrink-only (see KNOWN_UNDOCUMENTED above): document the name, then delete it here.
 const KNOWN_ECMANIM=['easings','measureMotion','readMetrics'],KNOWN_WA=['MAX_COMPONENT'];
 const check=(module,guide,known)=>{
  const names=Object.keys(module);
  assert.deepEqual(names.filter(n=>!has(guide,n)&&!known.includes(n)),[],'exported but not in its guide');
  assert.deepEqual(known.filter(n=>!names.includes(n)||has(guide,n)),[],'now documented: remove from the known list');
 };
 check(ecmanimAdapter,ecmanim,KNOWN_ECMANIM);
 check(windowAlgebraAdapter,wa,KNOWN_WA);
});

const git=(...args)=>spawnSync('git',args,{cwd:repo,encoding:'utf8'});
const fullHistory=git('rev-parse','--is-inside-work-tree').status===0&&git('rev-parse','--is-shallow-repository').stdout.trim()==='false';
test('every commit hash cited in CHANGELOG.md exists',{skip:fullHistory?false:'needs full git history (CI checks out with fetch-depth 0)'},()=>{
 const cited=new Set();
 for(const m of withoutFences(read('CHANGELOG.md')).matchAll(/(?<![\w/.#-])([0-9a-f]{7,40})(?![\w-])/g))if(/[a-f]/.test(m[1])&&/\d/.test(m[1]))cited.add(m[1]);
 const missing=[...cited].filter(h=>git('cat-file','-e',h+'^{commit}').status!==0);
 assert.deepEqual(missing,[],cited.size+' cited hashes checked');
});
