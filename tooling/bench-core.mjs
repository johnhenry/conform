import {cpus} from 'node:os';
import assert from 'node:assert/strict';
import {createModel,equal} from '../model/index.mjs';
import {createState,reduce,portableRules} from '../model/core.mjs';

// Compare one edit on the live model with the same edit through the pure core, on the chain from bench-model.mjs.
console.log(process.version,process.platform,process.arch,cpus()[0].model);
const sample=(size,run)=>{
 const times=[];
 for(let i=-25;i<size;i++){
  const start=performance.now();
  run(i);if(i>=0)times.push(performance.now()-start);
 }
 times.sort((a,b)=>a-b);
 return [.5,.95].map(q=>times[Math.ceil(size*q)-1].toFixed(3)).join(' / ');
};
const values=count=>Object.fromEntries(Array.from({length:count},(_,i)=>['v'+i,i]));
const chain=(count,options={})=>{
 const model=createModel({values:values(count),...options}),refs=Object.values(model.refs);
 assert.ok(model.add(...refs.slice(1).map((v,i)=>equal(v,refs[i].plus(1)))).ok);
 return model;
};
for(const count of [2,16,64]){
 const live=chain(count),bare=chain(count,{history:false});
 let state=createState({kind:'scalars',values:values(count)}).state;
 const {rules}=portableRules(state,m=>Object.values(m.refs).slice(1).map((v,i)=>equal(v,Object.values(m.refs)[i].plus(1))));
 state=reduce(state,{type:'add',rules}).state;
 const last='v'+(count-1);
 const edits=n=>Array.from({length:n},(_,k)=>({type:'edit',target:'v0',value:k}));
 const row=[
  ['live edit',sample(500,i=>{assert.equal(live.edit('v0',i).values[last],i+count-1);})],
  ['live edit, history off',sample(500,i=>{assert.equal(bare.edit('v0',i).values[last],i+count-1);})],
  ['live gesture of 10 updates',sample(200,i=>{const g=live.beginEdit('v0');for(let k=0;k<10;k++)g.update(i+k);assert.ok(g.commit().ok);})],
  ['reduce one edit (restore + solve + read back)',sample(500,i=>{const r=reduce(state,{type:'edit',target:'v0',value:i});assert.equal(r.values[last],i+count-1);})],
  ['reduce a batch of 10 edits',sample(200,i=>{const r=reduce(state,{type:'batch',commands:edits(10)});assert.ok(r.ok);})],
  ['create state + add rules',sample(100,()=>{const s=createState({kind:'scalars',values:values(count)}).state;assert.ok(reduce(s,{type:'add',rules}).ok);})]
 ];
 console.log(count,'variables');
 for(const [label,time] of row)console.log('  ',label.padEnd(46),time);
}
