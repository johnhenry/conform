import test from 'node:test';
import assert from 'node:assert/strict';
import * as relationships from '../model/index.mjs';
import * as recipes from '../model/recipes.mjs';
import * as extensions from '../extensions/index.mjs';
import {referenceGroups,referenceMarkup} from '../tooling/api-reference.mjs';
test('current model and runner exports have complete reference entries',()=>{
 const entries=referenceGroups.flatMap(group=>group.items),names=new Set(entries.map(entry=>entry.name));
 assert.equal(entries.length,names.size);
 for(const name of ['nonlinear',...Object.keys(relationships),...Object.keys(extensions),...Object.keys(recipes)])assert.ok(names.has(name),`Missing reference for ${name}`);
 for(const entry of entries)for(const field of ['signature','description','arguments','returns','example'])assert.ok(entry[field]?.length,`${entry.name}: missing ${field}`);
 const html=referenceMarkup();assert.ok(html.includes('data-api-method="layout.beginEdit"'));assert.ok(html.includes('data-api-method="runner.run"'));
});
