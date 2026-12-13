import test from 'node:test';
import assert from 'node:assert/strict';
import * as api from '../model/index.mjs';
import {designCode,presetModel} from '../site/editor/presentation.mjs';
import {fromSnapshot} from '../model/layout.mjs';
for(const preset of ['related','chain','free','edges','budget'])test(`${preset} generated code recreates geometry and generic groups`,()=>{
 const snapshot=presetModel(preset),source=designCode(snapshot);
 const layout=new Function('api',source.replace(/import \{ (.*?) \} from .*?;/,'const { $1 } = api;').replace('console.log(layout.values);','return layout;'))(api);
 assert.equal(layout.snapshot.rules.length,snapshot.rules.length);const expected=fromSnapshot(snapshot).values;
 for(const [id,box]of Object.entries(expected))for(const key of ['x','y','width','height'])assert.ok(Math.abs(box[key]-layout.values[id][key])<1e-5);
 assert.match(source,/@johnhenry\/constrain\/model/);assert.doesNotMatch(source,/equalWidth|rightOf|shareWidth/);
});

test('generated code preserves an edit that overrides a preferred ratio',()=>{
 const layout=api.createLayout.from(presetModel('budget'));
 assert.ok(layout.edit(layout.refs.a.width,304).ok);
 const source=designCode(layout.snapshot);
 const copy=new Function('api',source.replace(/import \{ (.*?) \} from .*?;/,'const { $1 } = api;').replace('console.log(layout.values);','return layout;'))(api);
 assert.equal(copy.values.a.width,304);
 assert.deepEqual(copy.snapshot.rules,layout.snapshot.rules);
});
