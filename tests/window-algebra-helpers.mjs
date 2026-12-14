// Shared setup for the Window Algebra adapter tests. Window Algebra is a dev dependency (and an optional peer): the tests
// import it by name, or from the checkout named by WINDOW_ALGEBRA while 0.2.0 is not yet installable.
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {floatingWindows} from '../extensions/window-algebra.mjs';

export const WA=await import('@johnhenry/window-algebra').catch(error=>{
 if(!process.env.WINDOW_ALGEBRA)throw error;
 return import(pathToFileURL(join(process.env.WINDOW_ALGEBRA,'src/index.mjs')).href);
});
export const STAGE={width:1000,height:600};
export const EPS=1e-6;
export const near=(a,b,message)=>assert.ok(Math.abs(a-b)<=1e-5,`${message??''} ${a} != ${b}`);
export const place=(wm,id)=>({...wm.getState().windows[id].placement});
/** A manager with floating windows, the policies and a connection. `windows` maps an id to a placement (and extra record fields). */
export const desk=({windows={earth:{x:20,y:40,width:300,height:200},mars:{x:400,y:70,width:300,height:200}},stage=STAGE,history=true,policies=[],floating:floatOptions={},config,link,manager={},connect={}}={})=>{
 const floating=floatingWindows({stage,...floatOptions});
 const wm=WA.createWindowManager({policies:[...policies,...floating.policies],extensionData:floating.extensionData,history,state:config?WA.createState({config}):undefined,...manager});
 for(const [id,spec] of Object.entries(windows)){
  wm.create({id,mode:'floating',...(spec.placement?spec:{placement:spec})});
 }
 const connection=floating.connect(wm,connect);
 if(link){const out=connection.add(link===true?{id:'pair',members:Object.keys(windows).slice(0,2),gap:24}:link);assert.ok(out.ok,JSON.stringify(out));}
 return {wm,floating,connection};
};
/** Every relation a link promises, for the default earth/mars pair. */
export const assertLinked=(wm,{a='earth',b='mars',gap=24,stage=STAGE}={})=>{
 const A=place(wm,a),B=place(wm,b);
 near(B.x,A.x+A.width+gap,'gap');near(A.width,B.width,'equal widths');near(A.y,B.y,'aligned tops');
 for(const r of [A,B]){assert.ok(r.x>=-EPS&&r.y>=-EPS&&r.x+r.width<=stage.width+EPS&&r.y+r.height<=stage.height+EPS,`inside the stage: ${JSON.stringify(r)}`);}
};
