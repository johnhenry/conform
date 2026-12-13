import { constrain, createLayout, equal, atLeast } from '../model/index.mjs';
import './visuals.css';

const get=id=>document.getElementById(id);
const snippet=(id,source)=>get(id).querySelector('pre').textContent=source;
const frame=get('crop-box'), stage=frame.parentElement, ratio=get('crop-ratio');
const layout=createLayout({
 bounds:{width:1000,height:1000},inset:0,minSize:160,
 objects:{crop:{x:100,y:250,width:800,height:450}}
});
const {crop}=layout.refs;
let lock,aspect,drag;
const drawCrop=()=>{
 const {x,y,width,height}=layout.values.crop;
 Object.assign(frame.style,{left:x/10+'%',top:y/10+'%',width:width/10+'%',height:height/10+'%'});
 get('crop-size').textContent=`${Math.round(width)} × ${Math.round(height)} px · x ${Math.round(x)}, y ${Math.round(y)}`;
};
const setRatio=()=>{
 end(true);
 if(lock)layout.remove(lock);
 const [w,h]=ratio.value.split(':').map(Number);
 aspect=h?w/h:null;
 lock=aspect?layout.add(equal(crop.width,crop.height.times(aspect))).handle:null;
 snippet('crop',`import { createLayout, equal } from '@johnhenry/constrain';

const layout = createLayout({
  bounds: { width: 1000, height: 1000 },
  inset: 0, minSize: 160,
  objects: { crop: {
    x: 100, y: 250, width: 800, height: 450
  } }
});
const { crop } = layout.refs;
${aspect?'layout.add(equal(crop.width, crop.height.times('+w+' / '+h+')));':'// Free aspect ratio'}
layout.edit(crop, { x: 50, y: 100 });`);
 drawCrop();
};
ratio.onchange=setRatio;

// Pin the opposite corner during a resize, or the dimensions during a move.
const begin=(corner,x,y)=>{
 const box=layout.values.crop;
 const west=corner.includes('w'),north=corner.includes('n');
 const anchors=corner
  ? [equal(west?crop.right:crop.left,box.x+(west?box.width:0)),
     equal(north?crop.bottom:crop.top,box.y+(north?box.height:0))]
  : [equal(crop.width,box.width),equal(crop.height,box.height)];
 const pin=layout.add(anchors);
 if(!pin.ok)return;
 drag={box,corner,west,north,x,y,pin:pin.handle,gesture:layout.beginEdit(crop)};
};
const update=(dx,dy)=>{
 const {box,corner,west,north,gesture}=drag;
 const width=box.width+(west?-dx:dx),height=box.height+(north?-dy:dy);
 if(!corner)gesture.update({x:box.x+dx,y:box.y+dy});
 else if(!aspect)gesture.update({width,height});
 else {
  // Project onto the locked aspect line so diagonal drags stay continuous.
  const projected=(aspect*width+height)/(aspect*aspect+1);
  gesture.update({height:projected});
 }
 drawCrop();
};
const end=cancel=>{
 if(!drag)return;
 if(cancel)drag.gesture.cancel();else drag.gesture.commit();
 layout.remove(drag.pin);
 layout.clearHistory();
 drag=null;
 drawCrop();
};
setRatio();
frame.onpointerdown=e=>{
 if(drag||e.button!==0)return;
 e.preventDefault();
 frame.focus({preventScroll:true});
 begin(e.target.dataset.corner||'',e.clientX,e.clientY);
 if(drag){drag.id=e.pointerId;e.target.setPointerCapture(e.pointerId);}
};
const moveCrop=e=>{
 if(drag?.id!==e.pointerId)return;
 const scale=1000/stage.getBoundingClientRect().width;
 update((e.clientX-drag.x)*scale,(e.clientY-drag.y)*scale);
};
frame.onpointermove=moveCrop;
frame.onpointerup=e=>{
 if(drag?.id!==e.pointerId)return;
 moveCrop(e);
 end(false);
};
frame.onpointercancel=frame.onlostpointercapture=e=>{if(drag?.id===e.pointerId)end(true);};
frame.onkeydown=e=>{
 if(e.key==='Escape')return end(true);
 const delta={ArrowLeft:[-10,0],ArrowRight:[10,0],ArrowUp:[0,-10],ArrowDown:[0,10]}[e.key];
 if(!delta||drag)return;
 e.preventDefault();
 begin(e.shiftKey?'se':'',0,0);
 if(drag){
  const [dx,dy]=delta;
  if(e.shiftKey&&aspect)update(dx||dy*aspect,dy||dx/aspect);
  else update(dx,dy);
  end(false);
 }
};

const type=constrain({viewport:800,heading:36},{bounds:{viewport:{min:320,max:1280}}});
const {viewport,heading}=type.refs;
type.add(equal(heading,viewport.dividedBy(40).plus(16)));
const widthInput=get('type-width'),sizeInput=get('type-size'),page=get('type-page');
const drawType=()=>{
 const {viewport,heading}=type.values;
 page.style.width=(45+55*(viewport-320)/960)+'%';
 page.querySelector('strong').style.fontSize=heading+'px';
 widthInput.value=viewport;
 if(document.activeElement!==sizeInput)sizeInput.value=heading;
 get('type-status').textContent=`${+viewport.toFixed(2)} px viewport · ${+heading.toFixed(3)} px type`;
};
widthInput.oninput=()=>{type.edit(viewport,widthInput.valueAsNumber);drawType();};
sizeInput.oninput=()=>{if(Number.isFinite(sizeInput.valueAsNumber)){type.edit(heading,sizeInput.valueAsNumber);drawType();}};
sizeInput.onblur=()=>{sizeInput.value=type.values.heading;};

drawType();
snippet('typography',`import { constrain, equal } from '@johnhenry/constrain';

const type = constrain({ viewport: 800, heading: 36 }, {
  bounds: { viewport: { min: 320, max: 1280 } }
});
const { viewport, heading } = type.refs;
type.add(equal(heading, viewport.dividedBy(40).plus(16)));
type.edit(heading, 40); // viewport becomes 960`);

const timeline=constrain({intro:{duration:5},outro:{start:5,duration:7}});
const {intro,outro}=timeline.refs;
timeline.add(equal(intro.duration,outro.start),atLeast(intro.duration,1),atLeast(outro.duration,1));
const cut=get('cut-time'),head=get('playhead'),locked=get('lock-length');
let durationLock;
const scrub=()=>{
 const time=head.valueAsNumber,{intro,outro}=timeline.values;
 const first=time<Number(cut.value);
 const progress=first?time/intro.duration:(time-outro.start)/outro.duration;
 const preview=get('frame-preview');
 const [earth,mars]=preview.querySelectorAll('img');
 earth.hidden=!first;
 mars.hidden=first;
 preview.querySelector('span').textContent=`${first?'A · Earthrise':'B · Mars'} · ${time.toFixed(1)} s`;
 (first?earth:mars).style.objectPosition=`50% ${first?20+progress*32:20+progress*60}%`;
 head.setAttribute('aria-valuetext',preview.querySelector('span').textContent);
 get('play-marker').style.left=time/Number(head.max)*100+'%';
};
const renderTimeline=()=>{
 const {intro,outro}=timeline.values;
 const length=intro.duration+outro.duration;
 cut.value=outro.start;
 head.max=length.toFixed(1);
 const track=cut.parentElement;
 track.style.setProperty('--cut',outro.start/length*100+'%');
 cut.setAttribute('aria-valuetext',outro.start.toFixed(1)+' seconds');
 get('cut-status').textContent=`A · ${intro.duration.toFixed(1)} s + B · ${outro.duration.toFixed(1)} s = ${length.toFixed(1)} s`;
 scrub();
};
const setLock=()=>{
 const duration=timeline.values.outro.duration;
 const rule=locked.checked?equal(outro.start.plus(outro.duration),12):equal(outro.duration,duration);
 const result=durationLock?timeline.replace(durationLock,rule):timeline.add(rule);
 durationLock=result.handle;
 get('timeline-code').textContent=`import { constrain, equal, atLeast } from '@johnhenry/constrain';

const timeline = constrain({
  intro: { duration: 5 },
  outro: { start: 5, duration: 7 }
});
const { intro, outro } = timeline.refs;
timeline.add(
  equal(intro.duration, outro.start),
  atLeast(intro.duration, 1),
  atLeast(outro.duration, 1)
);
const lock = timeline.add(
  ${locked.checked?'equal(outro.start.plus(outro.duration), 12)':'equal(outro.duration, '+duration.toFixed(1)+')'}
);
timeline.edit(outro.start, 8);`;
 renderTimeline();
};
cut.oninput=()=>{timeline.edit(outro.start,cut.valueAsNumber);renderTimeline();};
// When B is pinned, the cut fraction f equals A / (A + B).
const trim=e=>{
 const rect=cut.getBoundingClientRect();
 const f=Math.max(0,Math.min(.999,(e.clientX-rect.left)/rect.width));
 const seconds=locked.checked?12*f:timeline.values.outro.duration*f/(1-f);
 cut.value=String(Math.round(seconds*10)/10);
 cut.oninput();
};
cut.onpointerdown=e=>{
 if(e.button!==0||!e.isPrimary)return;
 e.preventDefault();
 cut.focus({preventScroll:true});
 cut.setPointerCapture(e.pointerId);
 trim(e);
};
cut.onpointermove=e=>{if(cut.hasPointerCapture(e.pointerId))trim(e);};
locked.onchange=setLock;
get('before-cut').onclick=()=>{head.value=(cut.valueAsNumber-0.1).toFixed(1);scrub();};
get('after-cut').onclick=()=>{head.value=cut.value;scrub();};
head.oninput=scrub;
setLock();
