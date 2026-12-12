import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import init from '../dist/wasm/gss_layout.js';
import {solve as javascript} from '../investigations/retired-site/editor/engines/javascript.mjs';
import {solve as gss} from '../investigations/retired-site/editor/engines/gss.mjs';
import {initialModel,clone,verify,validate,sameGeometry,acceptedModel} from '../investigations/retired-api/relationships/model.mjs';
import {scenarios} from '../investigations/retired-site/editor/scenarios.mjs';
await init({module_or_path:await readFile(new URL('../dist/wasm/gss_layout_bg.wasm',import.meta.url))});
test('both implementations satisfy all requirement changes and preserve rejected transactions',async()=>{
 const results={};
 for(const [name,solve]of Object.entries({javascript,gss})){
 let accepted=initialModel();results[name]=[];
 for(const step of scenarios){const draft=step.apply(accepted);validate(draft,step.edit);
 if(step.reject){await assert.rejects(()=>solve(draft,step.edit),error=>error.code==='infeasible');}
 else{const result=await solve(draft,step.edit);verify(draft,result.nodes);accepted=acceptedModel(draft,result.nodes);}
 results[name].push(clone(accepted));}
 }
 results.javascript.forEach((model,i)=>assert.ok(sameGeometry(model.nodes,results.gss[i].nodes),scenarios[i].name));
});
test('seeded gestures match geometry and do not snap back after release',async()=>{
 let state=initialModel();
 for(let i=0;i<100;i++){
 const draft=clone(state),selected=i%draft.nodes.length,edit={id:draft.nodes[selected].id,kind:i%3?'move':'resize'};
 if(edit.kind==='move'){draft.nodes[selected].x=(i*37)%900-60;draft.nodes[selected].y=(i*29)%500-30;}
 else{draft.nodes[selected].width=48+(i*17)%200;draft.nodes[selected].height=48+(i*11)%160;}
 let a,b,errorA,errorB;try{a=await javascript(draft,edit);}catch(error){errorA=error.code;}try{b=await gss(draft,edit);}catch(error){errorB=error.code;}
 assert.equal(errorA,errorB);if(errorA)continue;verify(draft,a.nodes);verify(draft,b.nodes);assert.ok(sameGeometry(a.nodes,b.nodes),`gesture ${i}`);
 state=acceptedModel(draft,a.nodes);assert.ok(sameGeometry(state.nodes,(await javascript(state)).nodes));assert.ok(sameGeometry(state.nodes,(await gss(state)).nodes));
 }
});
test('consistent cycles, conflicting cycles and pin bounds have the same semantics',async()=>{
 for(const solve of [javascript,gss]){
 const model=initialModel();model.rules=[{id:'r1',type:'right-of',from:'a',to:'b',amount:24},{id:'r2',type:'right-of',from:'b',to:'c',amount:24},{id:'r3',type:'pin-x',from:'a',amount:32}];
 verify(model,(await solve(model)).nodes);
 await assert.rejects(()=>solve({...model,rules:[...model.rules,{id:'r4',type:'align-x',from:'a',to:'c',amount:0}]}),e=>e.code==='infeasible');
 await assert.rejects(()=>solve({...model,rules:[{id:'r5',type:'pin-x',from:'a',amount:0}]}),e=>e.code==='infeasible');
 }
});
test('conflict reduction rechecks earlier candidates after size-policy changes',async()=>{
 const {serve}=await import('../site/editor/worker-service.mjs');
 const previous=globalThis.self;let response;
 globalThis.self={postMessage:value=>{response=value;}};
 try{
  const model=initialModel();
  serve(async draft=>{
   const ids=draft.rules.map(rule=>rule.id).join(',');
   if(['r1,r2,r3','r1,r3','r3'].includes(ids)){const error=new Error('infeasible');error.code='conflict';throw error;}
   return {nodes:draft.nodes};
  });
  await self.onmessage({data:{id:1,model}});
  assert.equal(response.status,'rejected');assert.equal(response.explanationComplete,true);assert.deepEqual(response.conflicts,['r3']);
 }finally{globalThis.self=previous;}
});
