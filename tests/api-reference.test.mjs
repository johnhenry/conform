import {readFileSync} from 'node:fs';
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
 const types=readFileSync(new URL('../model/index.d.mts',import.meta.url),'utf8');
 const body=types.match(/interface Expression\s*\{([^}]+)\}/)[1];
 const entries=referenceGroups.flatMap(group=>group.items).filter(item=>item.name.startsWith('expression.'));
 const methods=[...body.matchAll(/(\w+)\(([^)]*)\):Expression/g)];
 assert.equal(methods.length,entries.length);
 for(const [,method,args] of methods){
  const entry=entries.find(item=>item.name==='expression.'+method);
  assert.equal(args,args?'value:Operand':'');
  assert.equal(entry.signature,entry.name+'('+(args?'value':'')+')');
  if(['times','dividedBy'].includes(method))assert.match(entry.arguments,/nonlinear\(\)/);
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
