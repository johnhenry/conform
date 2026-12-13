import {typeReference} from '../tooling/type-reference.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as relationships from '../model/index.mjs';
import * as recipes from '../model/recipes.mjs';
import * as extensions from '../extensions/index.mjs';
import {referenceGroups,referenceMarkup,exampleMarkup} from '../tooling/api-reference.mjs';
test('current model and runner exports have complete reference entries',()=>{
 const entries=referenceGroups.flatMap(group=>group.items),names=new Set(entries.map(entry=>entry.name));
 assert.equal(entries.length,names.size);
 for(const name of ['nonlinear',...Object.keys(relationships),...Object.keys(extensions),...Object.keys(recipes)])assert.ok(names.has(name),`Missing reference for ${name}`);
 for(const entry of entries)for(const field of ['signature','description','arguments','returns','example'])assert.ok(entry[field]?.length,`${entry.name}: missing ${field}`);
 const html=referenceMarkup();assert.ok(html.includes('data-api-method="layout.beginEdit"'));assert.ok(html.includes('data-api-method="runner.run"'));
});

test('expression signatures match the public types and identify solver requirements',()=>{
 const {rows}=typeReference();
 for(const entry of referenceGroups.flatMap(group=>group.items)){
  const signatures=rows(entry.name);
  assert.ok(signatures.length,entry.name);
  for(const signature of signatures)assert.doesNotMatch(signature,/\bany\b|import\(/);
  if(!entry.name.startsWith('expression.'))continue;
  const args=entry.signature.slice(entry.name.length);
  for(const row of signatures)assert.ok(row.includes(args==='()'?'()':'(value:'),row);
  if(['expression.times','expression.dividedBy'].includes(entry.name)){
   assert.match(entry.arguments,/nonlinear\(\)/);
   assert.equal(signatures.length,2);
  }
 }
});

test('every public entry point declares exactly its runtime exports',async()=>{
 for(const [name,declared] of typeReference().exportsByPackage){
  const runtime=await import(name);
  assert.deepEqual(declared,Object.keys(runtime).sort(),name);
 }
});

test('every API entry and Start example link to each other exactly once',()=>{
 const api=referenceMarkup(),start=exampleMarkup();
 assert.doesNotMatch(api,/<pre\b/);
 const anchors=(html,pattern)=>[...html.matchAll(pattern)].map(match=>match[1]).sort();
 const methods=anchors(api,/id="method-([^"]+)"/g);
 assert.equal(new Set(methods).size,referenceGroups.flatMap(group=>group.items).length);
 assert.deepEqual(anchors(start,/id="example-([^"]+)"/g),methods);
 assert.deepEqual(anchors(api,/href="\.\/#example-([^"]+)"/g),methods);
 assert.deepEqual(anchors(start,/href="\.\/api\.html#method-([^"]+)"/g),methods);
});

test('type entries explain public shapes, opaque factories and private helpers',()=>{
 const html=referenceMarkup();
 const {definitions}=typeReference();
 const ids=[...html.matchAll(/id="type-([^"]+)"/g)].map(match=>match[1]);
 assert.deepEqual(ids.sort(),[...definitions.keys()].sort());
 assert.deepEqual([...definitions].filter(([,item])=>item.opaque).map(([key])=>key).sort(),['NonlinearSolver','Rule']);
 assert.doesNotMatch(html,/\[(descriptor|backend)\]/);
 assert.match(definitions.get('Runner').shape,/Symbol\.dispose/);
 for(const [name,item] of definitions){
  const entry=html.split('id="type-'+name+'"')[1].split('</details>')[0];
  assert.ok(item.description&&item.title&&item.methods.length,name);
  assert.equal(entry.includes('class="type-import"'),item.packages.length>0,name);
  assert.equal(entry.includes('class="type-definition"'),!!item.packages.length&&!item.opaque,name);
  assert.ok(!entry.includes('href="#type-'+name+'"'),name);
 }
 for(const [,target] of html.matchAll(/href="#((?:type|method)-[^"]+)"/g)){
  assert.ok(html.includes('id="'+target+'"'),target);
 }
});

test('a rule is an opaque input, distinct from its handle and inspection data',()=>{
 const model=relationships.constrain({x:1});
 const rule=relationships.equal(model.refs.x,2);
 assert.equal(model.add({...rule}).ok,false);
 const added=model.add(rule);
 assert.ok(added.ok);
 assert.equal(added.handle.ids[0],model.rules[0].id);
 assert.equal(model.inspect('x').constraints[0].satisfied,true);
 assert.ok(model.remove(added.handle).ok);
});
