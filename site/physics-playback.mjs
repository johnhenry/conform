/** Play a validated recording without rerunning its solver.
 * @example const player=createPlayback({draw,changed}); player.load(frames); player.play();
 */
export const createPlayback=({draw,changed})=>{
 let frames=[],time=0,playing=false,request,last;
 const notify=()=>changed({ready:!!frames.length,playing,time,duration:frames.at(-1)?.seconds??0});
 const render=()=>{if(frames.length){let index=0;while(index+1<frames.length&&frames[index+1].seconds<=time)index++;draw(frames[index]);}notify();};
 const pause=()=>{playing=false;cancelAnimationFrame(request);last=undefined;notify();};
 const tick=now=>{if(!playing)return;if(last!==undefined)time=Math.min(frames.at(-1).seconds,time+(now-last)/1000);last=now;render();if(time>=frames.at(-1).seconds)pause();else request=requestAnimationFrame(tick);};
 return {
  get ready(){return !!frames.length;},get playing(){return playing;},
  clear:()=>{pause();frames=[];time=0;notify();},
  load:recording=>{pause();frames=recording;time=0;render();},
  play:()=>{if(!frames.length||playing)return;if(time>=frames.at(-1).seconds)time=0;playing=true;last=undefined;render();request=requestAnimationFrame(tick);},
  pause,
  seek:seconds=>{pause();time=Math.max(0,Math.min(frames.at(-1)?.seconds??0,seconds));render();},
 };
};
