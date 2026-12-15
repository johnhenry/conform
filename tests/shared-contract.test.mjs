import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {constrain,equal,atMost} from '../model/index.mjs';
import {CATEGORY} from '../model/outcome.mjs';
import {categoryOf as adapterCategoryOf,CATEGORY as ECMANIM_CATEGORY,toContainerRect,fromContainerRect} from '../extensions/ecmanim-scene.mjs';
import {categoryOf as windowCategoryOf,CATEGORY as WINDOW_CATEGORY} from '../extensions/window-algebra-links.mjs';
import {categoryOf as coreCategoryOf} from '../model/outcome.mjs';

const root=new URL('../',import.meta.url);
const contract=JSON.parse(readFileSync(new URL('docs/shared-contract.json',root),'utf8'));
const page=readFileSync(new URL('docs/shared-contract.md',root),'utf8');

test('the failure categories are the closed set of the shared contract',()=>{
 const allowed=new Set(contract.categories);
 assert.equal(allowed.size,4);
 for(const [reason,category] of Object.entries(CATEGORY))assert.ok(allowed.has(category),`${reason} -> ${category}`);
 assert.deepEqual(new Set(Object.values(CATEGORY)),allowed,'every category is used by the core');
 for(const reason of ['invalid-input','unknown-target','infeasible','unresolved','space-mismatch','stale-measurement','solver-threw','plan-rejected'])assert.ok(allowed.has(adapterCategoryOf(reason)),reason);
});

test('a rejection has the shared failure fields and no code',()=>{
 const model=constrain({a:0,b:10});
 const failures=[model.edit('nope',1),model.edit('a',Number.NaN)];
 for(const result of failures){
  assert.equal(result.ok,false);
  assert.equal(result.outcome,'rejected');
  for(const key of contract.failure.required)assert.ok(key in result,key);
  for(const key of Object.keys(result))assert.ok(!contract.failure.forbidden.includes(key),`${key} is not part of the contract`);
  assert.ok(contract.categories.includes(result.category));
 }
});

test('accepted outcomes come from the shared set',()=>{
 const model=constrain({start:0,end:10,duration:10});
 const {start,end,duration}=model.refs;
 model.add(equal(duration,end.minus(start)));
 model.add(atMost(duration,30));
 const seen=new Set([model.edit(duration,12).outcome,model.edit(duration,45).outcome,model.edit(duration,30).outcome]);
 for(const outcome of seen)assert.ok(contract.outcomes.includes(outcome),outcome);
 assert.ok(seen.has('applied')&&seen.has('adjusted')&&seen.has('unchanged'));
});

test('rectangles convert between a Y-up minimum corner and the container',()=>{
 const frame={x:-7,y:-4,width:14,height:8},rect={x:-3,y:-3.5,width:6,height:1};
 const inside=toContainerRect(rect,frame);
 assert.deepEqual(Object.keys(inside),contract.rect.keys);
 assert.deepEqual(inside,{x:4,y:6.5,width:6,height:1});
 assert.deepEqual(fromContainerRect(inside,frame),rect);
});

test('the page names every category, outcome and space of the contract',()=>{
 for(const word of [...contract.categories,...contract.outcomes])assert.ok(page.includes(`\`${word}\``),word);
 for(const names of Object.values(contract.spaces))for(const name of names)assert.ok(page.includes(`\`${name}\``),name);
});

test('every runnable example in docs/shared-contract.md runs against the source',async()=>{
 const blocks=[...page.matchAll(/```js\n\/\/ runnable\n([\s\S]*?)```/g)].map(m=>m[1]);
 assert.ok(blocks.length>=1);
 const map={'@johnhenry/constrain/ecmanim':'extensions/ecmanim.mjs','@johnhenry/constrain':'model/index.mjs'};
 const dir=mkdtempSync(join(tmpdir(),'constrain-contract-'));
 try{
  for(const [i,code] of blocks.entries()){
   const source=code.replace(/from '(@johnhenry\/constrain[^']*)'/g,(_,name)=>`from '${pathToFileURL(new URL(map[name],root).pathname).href}'`);
   const file=join(dir,`example-${i}.mjs`),lines=[],log=console.log;
   writeFileSync(file,source);
   console.log=(...args)=>lines.push(args);
   try{await import(pathToFileURL(file).href);}finally{console.log=log;}
   assert.ok(lines.length>0,`example ${i} printed nothing`);
   for(const args of lines)assert.ok(!args.some(a=>a===false),`example ${i} printed false`);
  }
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test('shared reasons map to one category in the core and in every adapter',()=>{
 const shared=Object.entries(contract.reasons);
 assert.ok(shared.length>=10);
 for(const [reason,category] of shared){
  assert.ok(contract.categories.includes(category),reason);
  assert.equal(CATEGORY[reason]??category,category,`core ${reason}`);
  assert.equal(ECMANIM_CATEGORY[reason]??category,category,`ecmanim adapter ${reason}`);
  assert.equal(WINDOW_CATEGORY[reason]??category,category,`window adapter ${reason}`);
 }
 for(const reason of ['limit-exceeded','duplicate-id'])assert.equal(contract.reasons[reason],'conflict');
 assert.equal(ECMANIM_CATEGORY['duplicate-id'],'conflict');
 assert.equal(CATEGORY['duplicate-id'],'conflict');
});

test('a reason that is not listed is a conflict, in the core and in both adapters',()=>{
 assert.equal(contract.defaultCategory,'conflict');
 for(const fn of [coreCategoryOf,adapterCategoryOf,windowCategoryOf])assert.equal(fn('some-extension-reason'),'conflict');
});

test('the page states the aligned rules and no longer lists the fixed differences',()=>{
 assert.ok(page.includes('An unlisted reason is `conflict`'));
 assert.ok(!page.includes('`limit-exceeded` is `invalid`'));
 assert.ok(!page.includes('Geometry failures carry `category`'));
 assert.ok(!/Core: `invalid`/.test(page));
});

test('a repeated measurement id is a conflict in the ecmanim adapter',()=>{
 const reason='duplicate-id';
 assert.equal(adapterCategoryOf(reason),'conflict');
});
