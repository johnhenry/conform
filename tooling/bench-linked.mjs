// Linked gestures: what a pointer move costs through Window Algebra alone, through the adapter (a fresh solve per move, and as shipped),
// and through a prototype that keeps one Constrain layout for the whole gesture (`layout.beginEdit`). constrain#11.
//   node tooling/bench-linked.mjs [--json] [--moves 120] [--repeat 5]      (set WINDOW_ALGEBRA to a checkout when it is not installed)
// The fixtures are deterministic: a seeded path, fixed sizes, chains of 2, 4 and 6 windows, with and without native size limits.
// The adapter and the prototype carry the same rules (a gap and an equal width and an aligned top per chain, and three limits per window: minWidth, minHeight, maxWidth),
// and the parity checks below hold the prototype to the manager's answers, drag, cancel, resize past a limit, an infeasible ask, undo and replay.
// Cold is the first move of a fresh process-level state (the memo and the solver warm-up included); steady is the median after warm-up.
import {cpus,totalmem} from 'node:os';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {floatingWindows} from '../extensions/window-algebra.mjs';
import {clearSolveCache,solveCount} from '../extensions/window-algebra-solve.mjs';
import {createLayout} from '../model/index.mjs';
import {rightOf,equalWidth,alignTop} from '../model/recipes.mjs';
import {atLeast as atLeastRule,atMost as atMostRule,createFrameScheduler} from '../model/index.mjs';
const WA=await import('@johnhenry/window-algebra').catch(error=>{
 if(!process.env.WINDOW_ALGEBRA)throw error;
 return import(pathToFileURL(join(process.env.WINDOW_ALGEBRA,'src/index.mjs')).href);
});
const args=process.argv.slice(2),flag=name=>args.includes(`--${name}`),value=(name,fallback)=>{const i=args.indexOf(`--${name}`);return i<0?fallback:Number(args[i+1]);};
const MOVES=value('moves',120),REPEAT=value('repeat',5),WARM=20,BURST=20;
const GAP=8,STAGE={width:4000,height:1200},LIMITS={minWidth:60,minHeight:40,maxWidth:400};
const seeded=seed=>()=>{seed=(seed*1664525+1013904223)>>>0;return seed/2**32;};
/** The pointer path: a deterministic random walk, so every strategy sees the same positions. */
const path=n=>{const r=seeded(20261214);let x=0,y=0;return Array.from({length:n},()=>{x+=Math.round((r()-.45)*12);y+=Math.round((r()-.5)*8);return {x,y};});};
const quantile=(list,q)=>{const s=[...list].sort((a,b)=>a-b);return s[Math.min(s.length-1,Math.ceil(s.length*q)-1)];};
const summary=list=>({median:+quantile(list,.5).toFixed(3),p95:+quantile(list,.95).toFixed(3),max:+Math.max(...list).toFixed(3)});
const ids=n=>Array.from({length:n},(_,i)=>`w${i}`);
const build=(n,{links,limits})=>{
 const floating=floatingWindows({stage:STAGE});
 const wm=WA.createWindowManager({policies:links?floating.policies:[],extensionData:links?floating.extensionData:undefined,history:true});
 ids(n).forEach((id,i)=>wm.create({id,mode:'floating',placement:{x:100+i*(120+GAP),y:100,width:120,height:90},...(limits?{constraints:{...LIMITS}}:{})}));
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
/** One gesture as an edit session (`wm.beginEdit`), which is what a pointer drag is: it ends in a commit or a cancel, and a cancel puts back every window a link moved. `times.end` is what the commit or the cancel cost. */
const editDrag=(wm,points,{end='commit',fresh=false}={})=>{
 const e=wm.beginEdit('w0',{kind:'move',source:'mouse'}),times=[];
 for(const p of points){if(fresh)clearSolveCache();const t=performance.now();e.update({dx:p.x,dy:p.y});times.push(performance.now()-t);}
 const t=performance.now();
 if(end==='cancel')e.cancel();else e.commit();
 times.end=performance.now()-t;
 return times;
};
/** The prototype: one layout kept for a whole gesture, moved with `layout.beginEdit(...).update(...)`. Not shipped (see docs/decisions/0004). */
const session=(n,{limits})=>{
 const names=ids(n),objects=Object.fromEntries(names.map((id,i)=>[id,{x:100+i*(120+GAP),y:100,width:120,height:90}]));
 const layout=createLayout({bounds:STAGE,objects});
 const refs=names.map(id=>layout.refs[id]),rules=[];
 for(let i=0;i<n-1;i+=1)rules.push(rightOf(refs[i+1],refs[i],{gap:GAP}));
 rules.push(equalWidth(refs),alignTop(refs));
 if(limits)for(const ref of refs)rules.push(atLeastRule(ref.width,LIMITS.minWidth),atLeastRule(ref.height,LIMITS.minHeight),atMostRule(ref.width,LIMITS.maxWidth));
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
const env={node:process.version,platform:`${process.platform} ${process.arch}`,cpu:cpus()[0].model,cores:cpus().length,memoryGB:Math.round(totalmem()/2**30),moves:MOVES,repeats:REPEAT,warmup:WARM,gap:GAP,windowAlgebra:await (async()=>{const {readFile}=await import('node:fs/promises');const dir=process.env.WINDOW_ALGEBRA??fileURLToPath(new URL('../node_modules/@johnhenry/window-algebra',import.meta.url));return JSON.parse(await readFile(join(dir,'package.json'),'utf8')).version;})()};
const results={env,end_to_end:[],solver:[],parity:{},cold:[]};
const points=path(MOVES);
for(const n of [2,4,6])for(const limits of [false,true]){
 const label=`${n} windows${limits?', size limits':''}`;
 const rules=(n-1)+2+(limits?3*n:0);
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
// parity: the prototype and the manager give the same answers, on the same fixture (4 windows, with size limits)
{
 const n=4,names=ids(n);
 const {wm,connection,floating}=build(n,{links:true,limits:true});
 const layout=session(n,{limits:true}),originValues=JSON.parse(JSON.stringify(layout.values)),origin=layout.values.w0;
 const rect=(placement)=>({x:placement.x,y:placement.y,width:placement.width,height:placement.height});
 const worstOf=()=>names.reduce((worst,id)=>Math.max(worst,...['x','y','width','height'].map(k=>Math.abs(layout.values[id][k]-wm.getState().windows[id].placement[k]))),0);
 // 1. a drag: every update agrees
 const g=layout.beginEdit('w0',{preserve:['width','height']});
 let worst=0;
 const o={...wm.getState().windows.w0.placement};
 const start=Object.fromEntries(names.map(id=>[id,rect(wm.getState().windows[id].placement)]));
 const e1=wm.beginEdit('w0',{kind:'move',source:'mouse'});
 points.slice(0,40).forEach(p=>{
  g.update({x:origin.x+p.x,y:origin.y+p.y});
  e1.update({dx:p.x,dy:p.y});
  worst=Math.max(worst,worstOf());
 });
 // 2. a cancel: both return every window to where the gesture began
 g.cancel();
 const sessionBack=names.every(id=>['x','y','width','height'].every(k=>Math.abs(layout.values[id][k]-originValues[id][k])<1e-9));
 e1.cancel();
 const managerBack=names.every(id=>['x','y','width','height'].every(k=>Math.abs(wm.getState().windows[id].placement[k]-start[id][k])<1e-6));
 // 3. a committed drag, then undo and replay: replay equals the live state, undo returns to the start
 const g2=layout.beginEdit('w0',{preserve:['width','height']});
 const e2=wm.beginEdit('w0',{kind:'move',source:'mouse'});
 points.slice(0,40).forEach(p=>{g2.update({x:origin.x+p.x,y:origin.y+p.y});e2.update({dx:p.x,dy:p.y});});
 e2.commit();
 const live=wm.getState();
 const replayed=WA.replay(wm.origin,wm.log,wm.extensions,{extensionData:floating.extensionData});
 const replayEqualsLive=JSON.stringify(replayed)===JSON.stringify(live);
 g2.cancel();
 wm.undo();
 const undoBack=names.every(id=>['x','y','width','height'].every(k=>Math.abs(wm.getState().windows[id].placement[k]-start[id][k])<1e-6));
 // 4. a resize past the largest width the limits allow: the same clamped answer
 const g3=layout.beginEdit('w0',{preserve:['height']});
 g3.update({x:origin.x,width:900});
 wm.dispatch({type:'window/resize',id:'w0',...rect(wm.getState().windows.w0.placement),width:900});
 const limitWorst=worstOf();
 g3.cancel();
 // 5. an infeasible ask on the same fixture: a gap no stage can hold, refused by both
 const refs=names.map(id=>layout.refs[id]),before5=wm.getState();
 const sessionRefuses=layout.add(rightOf(refs[1],refs[0],{gap:5000})).ok===false;
 const managerRefuses=(()=>{const out=connection.update('chain',{gap:5000});return out.ok===false&&out.category==='conflict';})();
 const untouched=JSON.stringify(wm.getState())===JSON.stringify(before5);
 results.parity={fixture:'4 windows, 13 rules (size limits)',steps:40,placementWorstDifference:worst,resizePastLimitWorstDifference:limitWorst,sessionCancelRestoresOrigin:sessionBack,managerCancelRestoresOrigin:managerBack,replayEqualsLive,sessionRefusesInfeasible:sessionRefuses,managerRefusesInfeasible:managerRefuses,undoReturnsToStart:undoBack,refusalChangedNothing:untouched,tolerance:1e-6};
 assert.ok(worst<1e-6,`placement parity ${worst}`);assert.ok(limitWorst<1e-6,`limit parity ${limitWorst}`);
 assert.ok(sessionBack,'a layout edit session cancel returns to the origin');assert.ok(managerBack,'a manager cancel returns to the origin: '+JSON.stringify(names.map(id=>[wm.getState().windows[id].placement,start[id]])));assert.ok(replayEqualsLive,'replay deep-equals the live state');
 assert.ok(sessionRefuses&&managerRefuses,'the same infeasible ask is refused by both');assert.ok(undoBack,'undo returns to the start');assert.ok(untouched,'a refusal changes nothing');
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
// cancelled gestures: the same drag as an edit session, ended by a commit and by a cancel (which puts back every window a link moved)
{
 const rows={};
 for(const [name,end] of [['committed','commit'],['cancelled','cancel']]){
  const moves=[],ends=[];
  for(let r=0;r<REPEAT;r+=1){
   const {wm}=build(4,{links:true,limits:true});clearSolveCache();editDrag(wm,points.slice(0,WARM));
   const times=editDrag(wm,points,{end});moves.push(...times.slice(WARM));ends.push(times.end);
  }
  rows[name]={'per move':summary(moves),'the commit or the cancel':summary(ends)};
 }
 results.cancelled={windows:4,limits:true,...rows};
}
// burst edits: BURST commands in one synchronous tick (no frame between them), each its own command and history step
{
 const rows={};
 for(const [name,links] of [['Window Algebra alone (no links)',false],['adapter, as shipped',true]]){
  const total=[],each=[];
  for(let r=0;r<REPEAT;r+=1){
   const {wm}=build(4,{links,limits:true});clearSolveCache();
   for(let round=0;round<8;round+=1){
    const o=wm.getState().windows.w0.placement,t=performance.now(),per=[];
    for(let i=0;i<BURST;i+=1){const p=points[(round*BURST+i)%points.length],t1=performance.now();wm.move('w0',{x:o.x+p.x,y:o.y+p.y});per.push(performance.now()-t1);}
    if(round>=2){total.push(performance.now()-t);each.push(...per);}
   }
  }
  rows[name]={[`burst of ${BURST} (ms total)`]:summary(total),'per command (ms)':summary(each)};
 }
 results.burst=rows;
}
// scheduled observers (constrain#23): observers of a live layout while it takes an edit per pointer move (an edit session's updates are not notified until it commits, so this is `layout.edit`). A scheduled observer runs once per frame (here: every second pointer move) with the latest value; a synchronous one runs inside every update.
{
 const rows={};
 for(const count of [0,1,5])for(const mode of ['synchronous','scheduled']){
  if(count===0&&mode==='scheduled')continue;
  const t=[];let deliveries=0,flushes=0;
  for(let r=0;r<REPEAT;r+=1){
   const layout=session(4,{limits:true}),queue=[];
   const schedule=task=>{queue.push(task);};
   const stops=Array.from({length:count},()=>mode==='scheduled'?layout.subscribe(()=>{deliveries+=1;},{schedule}):layout.subscribe(()=>{deliveries+=1;}));
   const origin={...layout.values.w0};
   points.forEach((p,i)=>{
    const t0=performance.now();layout.edit('w0',{x:origin.x+p.x,y:origin.y+p.y},{preserve:['width','height']});const dt=performance.now()-t0;
    if(i>=WARM)t.push(dt);
    if(i%2===1){const pending=queue.splice(0);flushes+=pending.length?1:0;for(const task of pending)task();}
   });
   for(const task of queue.splice(0))task();
   stops.forEach(stop=>stop());
  }
  rows[`${count} ${count===0?'':mode+' '}observers`.replace('  ',' ')]={...summary(t),'deliveries per observer per move':count?+(deliveries/count/REPEAT/points.length).toFixed(3):0};
 }
 results.scheduled={windows:4,limits:true,asks:'one live edit per pointer move, a frame every second move',...rows};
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
 console.log('\nCancelled gestures',JSON.stringify(results.cancelled));
 console.log('\nBurst edits',JSON.stringify(results.burst));
 console.log('\nScheduled observers (the prototype layout)',JSON.stringify(results.scheduled));
}
