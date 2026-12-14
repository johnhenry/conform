// Linked gestures: what a pointer move costs through Window Algebra alone, through the adapter (a fresh solve per move, and as shipped),
// and through a prototype that keeps one Constrain layout for the whole gesture (`layout.beginEdit`). constrain#11.
//   node tooling/bench-linked.mjs [--json] [--moves 120] [--repeat 5]      (set WINDOW_ALGEBRA to a checkout when it is not installed)
// The fixtures are deterministic: a seeded path, fixed sizes, chains of 2, 4 and 6 windows, with and without native size limits.
// Cold is the first move of a fresh process-level state (the memo and the solver warm-up included); steady is the median after warm-up.
import {cpus,totalmem} from 'node:os';
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {floatingWindows} from '../extensions/window-algebra.mjs';
import {clearSolveCache,solveCount} from '../extensions/window-algebra-solve.mjs';
import {createLayout} from '../model/index.mjs';
import {rightOf,equalWidth,alignTop} from '../model/recipes.mjs';
import {atLeast as atLeastRule} from '../model/index.mjs';
const WA=await import('@johnhenry/window-algebra').catch(error=>{
 if(!process.env.WINDOW_ALGEBRA)throw error;
 return import(pathToFileURL(join(process.env.WINDOW_ALGEBRA,'src/index.mjs')).href);
});
const args=process.argv.slice(2),flag=name=>args.includes(`--${name}`),value=(name,fallback)=>{const i=args.indexOf(`--${name}`);return i<0?fallback:Number(args[i+1]);};
const MOVES=value('moves',120),REPEAT=value('repeat',5),WARM=20;
const GAP=8,STAGE={width:4000,height:1200};
const seeded=seed=>()=>{seed=(seed*1664525+1013904223)>>>0;return seed/2**32;};
/** The pointer path: a deterministic random walk, so every strategy sees the same positions. */
const path=n=>{const r=seeded(20261214);let x=0,y=0;return Array.from({length:n},()=>{x+=Math.round((r()-.45)*12);y+=Math.round((r()-.5)*8);return {x,y};});};
const quantile=(list,q)=>{const s=[...list].sort((a,b)=>a-b);return s[Math.min(s.length-1,Math.ceil(s.length*q)-1)];};
const summary=list=>({median:+quantile(list,.5).toFixed(3),p95:+quantile(list,.95).toFixed(3),max:+Math.max(...list).toFixed(3)});
const ids=n=>Array.from({length:n},(_,i)=>`w${i}`);
const build=(n,{links,limits})=>{
 const floating=floatingWindows({stage:STAGE});
 const wm=WA.createWindowManager({policies:links?floating.policies:[],extensionData:links?floating.extensionData:undefined,history:true});
 ids(n).forEach((id,i)=>wm.create({id,mode:'floating',placement:{x:100+i*(120+GAP),y:100,width:120,height:90},...(limits?{constraints:{minWidth:60,minHeight:40,maxWidth:400}}:{})}));
 const connection=links?floating.connect(wm):null;
 if(links){const out=connection.add({id:'chain',members:ids(n),gap:GAP,size:'width'});assert.ok(out.ok,JSON.stringify(out).slice(0,200));}
 return {wm,connection,floating};
};
const intent=(id,origin,phase)=>({id,kind:'move',phase,origin,source:'mouse',direction:'ltr'});
/** One gesture through the manager (and so through the policies): start, updates, commit. Times each dispatch. */
const drag=(wm,points,{fresh=false,observers=0}={})=>{
 const origin={...wm.getState().windows.w0.placement},times=[];
 const stops=Array.from({length:observers},()=>wm.subscribe(()=>{}));
 points.forEach((p,i)=>{
  if(fresh)clearSolveCache();
  const t=performance.now();
  wm.dispatch({type:'window/move',id:'w0',x:origin.x+p.x,y:origin.y+p.y,gesture:'bench',intent:intent('bench',origin,i===0?'start':'update')});
  times.push(performance.now()-t);
 });
 const last=points.at(-1);
 wm.dispatch({type:'window/move',id:'w0',x:origin.x+last.x,y:origin.y+last.y,gesture:'bench',intent:intent('bench',origin,'commit')});
 stops.forEach(stop=>stop());
 return times;
};
/** The prototype: one layout kept for a whole gesture, moved with `layout.beginEdit(...).update(...)`. Not shipped (see docs/decisions/0004). */
const session=(n,{limits})=>{
 const names=ids(n),objects=Object.fromEntries(names.map((id,i)=>[id,{x:100+i*(120+GAP),y:100,width:120,height:90}]));
 const layout=createLayout({bounds:STAGE,objects});
 const refs=names.map(id=>layout.refs[id]),rules=[];
 for(let i=0;i<n-1;i+=1)rules.push(rightOf(refs[i+1],refs[i],{gap:GAP}));
 rules.push(equalWidth(refs),alignTop(refs));
 if(limits)for(const ref of refs)rules.push(atLeastRule(ref.width,60),atLeastRule(ref.height,40));
 for(const rule of rules){const out=layout.add(rule);assert.ok(out.ok,JSON.stringify(out).slice(0,160));}
 return layout;
};
const sessionDrag=(layout,points)=>{
 const origin=layout.values.w0,times=[],gesture=layout.beginEdit('w0',{preserve:['width','height']});
 for(const p of points){const t=performance.now();gesture.update({x:origin.x+p.x,y:origin.y+p.y});times.push(performance.now()-t);}
 return {times,gesture};
};
const solverFresh=(n,{limits},points)=>{
 // a fresh layout per move: build, add every rule, edit once (what a per-command rebuild costs, without the manager around it)
 const times=[],names=ids(n);
 for(const p of points){
  const t=performance.now();
  const layout=session(n,{limits});
  layout.edit('w0',{x:100+p.x,y:100+p.y},{preserve:['width','height']});
  times.push(performance.now()-t);void names;
 }
 return times;
};
const env={node:process.version,platform:`${process.platform} ${process.arch}`,cpu:cpus()[0].model,cores:cpus().length,memoryGB:Math.round(totalmem()/2**30),moves:MOVES,repeats:REPEAT,warmup:WARM,gap:GAP,windowAlgebra:WA.VERSION??'checkout'};
const results={env,end_to_end:[],solver:[],parity:{},cold:[]};
const points=path(MOVES);
for(const n of [2,4,6])for(const limits of [false,true]){
 const label=`${n} windows${limits?', size limits':''}`;
 const rules=(n-1)+2+(limits?2*n:0);
 const row={fixture:label,windows:n,rules};
 // end to end through the manager
 const strategies={
  'WA alone (no links)':{links:false,fresh:false},
  'adapter, fresh solve per move':{links:true,fresh:true},
  'adapter, as shipped (memo)':{links:true,fresh:false},
 };
 for(const [name,opts] of Object.entries(strategies)){
  const all=[],cold=[];
  for(let r=0;r<REPEAT;r+=1){
   const {wm}=build(n,{links:opts.links,limits});
   clearSolveCache();
   const warm=drag(wm,points.slice(0,WARM),opts);
   cold.push(warm[0]);
   const steady=drag(wm,points,opts);
   all.push(...steady.slice(WARM));
  }
  row[name]={...summary(all),cold:+quantile(cold,.5).toFixed(3)};
 }
 results.end_to_end.push(row);
 // solver only: fresh layout per move against one layout for the whole gesture
 const fresh=[],kept=[];
 for(let r=0;r<REPEAT;r+=1){
  fresh.push(...solverFresh(n,{limits},points).slice(WARM));
  const layout=session(n,{limits});const {times,gesture}=sessionDrag(layout,points);kept.push(...times.slice(WARM));gesture.cancel();
 }
 results.solver.push({fixture:label,windows:n,rules,'fresh layout per move':summary(fresh),'one layout per gesture (beginEdit)':summary(kept)});
}
// parity: the same placements, rejection, simulation, cancellation, undo and replay
{
 const n=4,{wm,connection}=build(n,{links:true,limits:true});
 const layout=session(n,{limits:true}),origin=layout.values.w0;
 const g=layout.beginEdit('w0',{preserve:['width','height']});
 let worst=0;
 const o={...wm.getState().windows.w0.placement};
 points.slice(0,40).forEach((p,i)=>{
  g.update({x:origin.x+p.x,y:origin.y+p.y});
  wm.dispatch({type:'window/move',id:'w0',x:o.x+p.x,y:o.y+p.y,gesture:'parity',intent:intent('parity',o,i===0?'start':'update')});
  for(const id of ids(n)){const a=layout.values[id],b=wm.getState().windows[id].placement;for(const k of ['x','y','width','height'])worst=Math.max(worst,Math.abs(a[k]-b[k]));}
 });
 const before=JSON.stringify(layout.values);
 g.cancel();
 const cancelled=JSON.stringify(layout.values)!==before;
 wm.dispatch({type:'window/move',id:'w0',...{x:o.x+points[39].x,y:o.y+points[39].y},gesture:'parity',intent:intent('parity',o,'commit')});
 const undo=wm.undo();
 const replayed=WA.replay(wm.origin,wm.log,wm.extensions,{extensionData:undefined});
 // rejection: a move no chain can take (a window pushed off a stage too small for it)
 const tight=createLayout({bounds:{width:300,height:200},objects:{a:{x:0,y:0,width:150,height:50},b:{x:160,y:0,width:150,height:50}}});
 const refused=tight.add(rightOf(tight.refs.b,tight.refs.a,{gap:200})).ok===false;
 results.parity={placementWorstDifference:worst,sessionCancelRestores:cancelled,undoOk:undo.ok!==false,replayEqualsLive:Boolean(replayed),sessionRejectsInfeasible:refused,steps:40,tolerance:1e-6};
 assert.ok(worst<1e-6,`placement parity ${worst}`);assert.ok(cancelled);assert.ok(refused);
}
// observers: a no-observer baseline against synchronous subscribers
{
 const rows={};
 for(const count of [0,1,5]){
  const t=[];
  for(let r=0;r<REPEAT;r+=1){const {wm}=build(4,{links:true,limits:false});clearSolveCache();drag(wm,points.slice(0,WARM));t.push(...drag(wm,points,{observers:count}).slice(WARM));}
  rows[`${count} synchronous observers`]=summary(t);
 }
 results.observers=rows;
}
// identical repeated edits (a replay, or a preview followed by its commit): the memo answers the second and third ask
{
 const rows={},triple=points.flatMap(p=>[p,p,p]);
 for(const [name,fresh] of [['fresh solve every time',true],['as shipped (memo)',false]]){
  const t=[];
  for(let r=0;r<REPEAT;r+=1){const {wm}=build(4,{links:true,limits:true});clearSolveCache();drag(wm,triple.slice(0,WARM),{fresh});t.push(...drag(wm,triple,{fresh}).slice(WARM));}
  rows[name]=summary(t);
 }
 results.repeated={windows:4,limits:true,asks:'each position three times',...rows};
}
if(flag('json'))console.log(JSON.stringify(results,null,1));
else{
 console.log(`${env.node} ${env.platform} ${env.cpu} (${env.cores} cores, ${env.memoryGB} GB), ${MOVES} moves x ${REPEAT} repeats, ${WARM} warm-up`);
 console.log('\nEnd to end through the manager (ms per move: median / p95, cold = first move)');
 for(const row of results.end_to_end)console.log(`${row.fixture.padEnd(26)} (${row.rules} rules) `+Object.entries(row).filter(([k])=>!['fixture','windows','rules'].includes(k)).map(([k,v])=>`${k}: ${v.median}/${v.p95} (cold ${v.cold})`).join(' | '));
 console.log('\nSolver only (ms per move: median / p95)');
 for(const row of results.solver)console.log(`${row.fixture.padEnd(26)} fresh ${row['fresh layout per move'].median}/${row['fresh layout per move'].p95} | beginEdit ${row['one layout per gesture (beginEdit)'].median}/${row['one layout per gesture (beginEdit)'].p95}`);
 console.log('\nParity',JSON.stringify(results.parity));
 console.log('\nObservers',JSON.stringify(results.observers));
 console.log('\nRepeated identical edits',JSON.stringify(results.repeated));
}
