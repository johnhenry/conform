import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

const root=new URL('../',import.meta.url);
// The guide and the README's "Measured 2D compositions" example both run.
const blocks=['docs/ecmanim.md','README.md'].flatMap(file=>[...readFileSync(new URL(file,root),'utf8').matchAll(/```js\n\/\/ runnable\n([\s\S]*?)```/g)].map(m=>m[1]));
const map={'@johnhenry/constrain/ecmanim':'extensions/ecmanim.mjs','@johnhenry/constrain/recipes':'model/recipes.mjs','@johnhenry/constrain':'model/index.mjs'};

test('every runnable example in docs/ecmanim.md and the README runs against the source',async()=>{
 assert.ok(blocks.length>=5,'the guide keeps its runnable examples');
 const dir=mkdtempSync(join(tmpdir(),'constrain-docs-'));
 try{
  for(const [i,code] of blocks.entries()){
   const source=code.replace(/from '(@johnhenry\/constrain[^']*)'/g,(_,name)=>`from '${pathToFileURL(new URL(map[name],root).pathname).href}'`);
   const file=join(dir,`example-${i}.mjs`),lines=[],log=console.log;
   writeFileSync(file,source);
   console.log=(...args)=>lines.push(args);
   try{await import(pathToFileURL(file).href);}finally{console.log=log;}
   assert.ok(lines.length>0,`example ${i} printed nothing`);
   for(const args of lines)assert.ok(!args.some(a=>a===false),`example ${i} printed false: ${JSON.stringify(args)}`);
  }
 }finally{rmSync(dir,{recursive:true,force:true});}
});
