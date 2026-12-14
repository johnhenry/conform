// The region linked windows may occupy (constrain#5, #7): a size, or a rectangle in the manager's placement coordinates.
//
// Window Algebra's state does not hold the stage size; the host's renderer does. The adapter asks the host through this
// object, never reads the DOM on its own (except in `observe`, which the host opts into), and never reinterprets a value
// it cannot resolve as pixels: a CSS length, a percentage or a non-finite number is `unresolved`, and linking waits.
const finite=v=>typeof v==='number'&&Number.isFinite(v);
const isObject=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const SPACES=['stage','output','viewport','desktop'];
/** Normalize one stage reading. A reading is `{ status: 'ready', rect, physical?, width? }`, or a status that says why there is none. */
export const normalizeStage=input=>{
 if(input===null||input===undefined)return {status:'unavailable'};
 if(!isObject(input))return {status:'unresolved',detail:{value:typeof input}};
 if(input.hidden===true)return {status:'hidden'};
 let shape=input,physical=false,width;
 if('rect' in input){
  shape=input.rect;
  const space=input.space??'stage';
  if(!SPACES.includes(space))return {status:'unresolved',detail:{space}};
  if(space!=='stage'){
   const spaces=input.spaces;
   if(!spaces||typeof spaces.convertRect!=='function')return {status:'unresolved',detail:{space,reason:'a space other than "stage" needs `spaces` (createCoordinateSpaces)'}};
   if(!isObject(shape)||![shape.x,shape.y,shape.width,shape.height].every(finite))return {status:'unresolved',detail:{space}};
   try{shape=spaces.convertRect(shape,space,'stage',input.output===undefined?undefined:{output:input.output});}
   catch(error){return {status:'unresolved',detail:{space,error:String(error?.message??error)}};}
   physical=true;
  }
  if(input.coordinates==='physical')physical=true;
  width=input.stageWidth;
 }
 if(!isObject(shape))return {status:'unresolved',detail:{value:typeof shape}};
 const x=shape.x??0,y=shape.y??0,w=shape.width,h=shape.height;
 if(![x,y,w,h].every(finite))return {status:'unresolved',detail:{fields:['x','y','width','height'].filter(k=>!finite(k==='x'?x:k==='y'?y:shape[k]))}};
 if(w<=0||h<=0)return {status:'zero-size',rect:{x,y,width:w,height:h}};
 return {status:'ready',rect:{x,y,width:w,height:h},physical,...(width===undefined?{}:{width})};
};
const logicalRect=(reading,direction)=>{
 if(!reading.physical||direction!=='rtl')return reading.rect;
 if(!finite(reading.width)||reading.width<reading.rect.x+reading.rect.width-1e-9)return null;
 return {x:reading.width-(reading.rect.x+reading.rect.width),y:reading.rect.y,width:reading.rect.width,height:reading.rect.height};
};
/** Create the stage control a set of floating windows shares. `source` is a reading, or a function returning one each time. */
export const createStage=source=>{
 const polled=typeof source==='function';
 let reading=polled?null:normalizeStage(source);
 const listeners=new Set();
 let observer=null,watching=null,last;
 const notify=()=>{for(const listener of [...listeners])listener(stage.read());};
 // A function source is asked every time the stage is read (a policy evaluation, a status), so a change nobody announced is
 // still seen at the next edit. It is announced to subscribers from a microtask, never inside the evaluation that noticed it.
 const current=()=>{
  if(reading!==null||!polled)return reading;
  const now=normalizeStage(source()),key=JSON.stringify(now);
  if(last!==undefined&&key!==last)queueMicrotask(notify);
  last=key;
  return now;
 };
 const read=(direction='ltr')=>{
  const now=current();
  if(now.status!=='ready')return {ok:false,reason:`stage-${now.status}`,...(now.detail?{detail:now.detail}:{})};
  const rect=logicalRect(now,direction);
  if(!rect)return {ok:false,reason:'stage-unresolved',detail:{reason:'a physical rectangle under rtl needs `stageWidth`'}};
  return {ok:true,rect:Object.freeze({...rect})};
 };
 const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const stage={
  /** The current region, or why there is none (`stage-hidden`, `stage-zero-size`, `stage-unresolved`, `stage-unavailable`). */
  read,
  get status(){return current().status;},
  /** Replace the reading (a size, a rectangle, `{ rect, space, spaces }`, `{ hidden: true }` or `null`). Returns whether it changed. */
  set(input){
   const next=normalizeStage(input);
   if(reading&&same(reading,next))return false;
   reading=next;
   notify();
   return true;
  },
  /** Call `listener(read())` when the reading changes. Returns an unsubscribe function. */
  subscribe(listener){
   if(typeof listener!=='function')throw new TypeError('stage.subscribe takes a function');
   listeners.add(listener);
   return()=>{listeners.delete(listener);};
  },
  /** Follow an element's content box (clientWidth and clientHeight: stage units, unaffected by a CSS zoom transform). Hidden, detached and zero-sized elements are reported as such. */
  observe(element,{ResizeObserver:RO=globalThis.ResizeObserver}={}){
   if(!element||typeof RO!=='function')throw new TypeError('stage.observe needs an element and a ResizeObserver');
   if(watching)watching();
   const measure=()=>{
    if(!element.isConnected||element.checkVisibility?.()===false)return stage.set({hidden:true});
    return stage.set({width:element.clientWidth,height:element.clientHeight});
   };
   observer=new RO(()=>measure());
   observer.observe(element);
   measure();
   const stop=()=>{if(watching!==stop)return;watching=null;observer?.disconnect();observer=null;};
   watching=stop;
   return Object.assign(()=>stop(),{dispose:stop,[Symbol.dispose]:stop,get closed(){return watching!==stop;}});
  },
 };
 return stage;
};
