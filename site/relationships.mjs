import './products.mjs';
import {complementary} from '../model/recipes.mjs';
import {createLayout,constrain,createPalette,distribute,share,equal,sum,atLeast} from '../model/index.mjs';
const $=selector=>document.querySelector(selector);
const ids=['left','center','right'];let panels,axis='width';
const initial=()=>{panels=createLayout({bounds:{width:10000,height:10000},inset:0,minSize:1,objects:Object.fromEntries(ids.map((id,i)=>[id,{x:0,y:0,width:i?150:300,height:i?150:300}]))});panels.add(distribute(ids.map(id=>panels.refs[id][axis]),{total:600,min:80,ratio:[2,1,1]}));panels.clearHistory();};
const showPanels=(result,sync=false)=>{
 const rule=panels.snapshot.rules[0],sizes=Object.fromEntries(ids.map(id=>[id,panels.values[id][axis]])),total=Object.values(sizes).reduce((a,b)=>a+b,0);
 $('#panels').classList.toggle('vertical',axis==='height');
 $('#panels').style.cssText=`display:flex;flex-direction:${axis==='width'?'row':'column'};width:min(100%, ${axis==='width'?total:280}px);height:${axis==='height'?Math.min(total,330):160}px;min-height:0`;
 if(result.ok){$('#total').value=rule.total.constant;$('#ratio').value=rule.ratio.join(',');}$('#requested-width').max=total;if(sync)$('#requested-width').value=sizes[$('#selected-panel').value];$('#requested-label').textContent=`${$('#requested-width').value}px`;
 for(const [id,size]of Object.entries(sizes)){const el=$(`[data-panel="${id}"]`);el.style.width=axis==='width'?`${100*size/total}%`:'100%';el.style.height=axis==='height'?`${100*size/total}%`:'100%';el.querySelector('strong').textContent=`${Math.round(size)}px`;}
 $('#panel-undo').disabled=!panels.canUndo;$('#panel-status').dataset.error=String(!result.ok);$('#panel-status').textContent=result.ok?`Accepted · ${Object.values(sizes).map(n=>n.toFixed(1)).join(' + ')} = ${total.toFixed(1)}px`:result.message+' · accepted sizes retained';
 $('#panel-code').textContent=`const { left: a, center: b, right: c } = layout.refs;\nconst group = layout.add(distribute([a.${axis}, b.${axis}, c.${axis}], {\n  total: ${rule.total.constant}, min: 80, ratio: [${rule.ratio.join(', ')}],\n}));\n\n// Change one preferred size, preserving the required sum:\nlayout.edit(a.${axis}, 400);\n// Replace the whole group atomically with layout.replace(group.handle, …).`;
};
const configure=total=>{
 if(!Number.isFinite(total)||total>30000||total<0){
  showPanels({ok:false,message:'Enter a total from 0 to 30,000 px'});
  return;
 }
 showPanels(panels.replace(panels.snapshot.rules[0].id,distribute(ids.map(id=>panels.refs[id][axis]),{total,min:80,ratio:$('#ratio').value.split(',').map(Number)})),true);
};
initial();showPanels({ok:true},true);
$('#axis').onchange=()=>{axis=$('#axis').value;initial();showPanels({ok:true},true);};
const budget=()=>configure($('#total').valueAsNumber);
$('#total').oninput=budget;
$('#ratio').onchange=budget;
const slider=$('#requested-width');
let gesture;
slider.oninput=()=>{
 gesture??=panels.beginEdit(panels.refs[$('#selected-panel').value][axis]);
 showPanels(gesture.update(slider.valueAsNumber));
};
const finish=()=>{if(gesture){showPanels(gesture.commit());gesture=undefined;}};
slider.onchange=slider.onblur=finish;
$('#selected-panel').onchange=()=>{
 slider.value=panels.values[$('#selected-panel').value][axis];
 $('#requested-label').textContent=slider.value+'px';
};
$('#panel-undo').onclick=()=>showPanels(panels.undo(),true);$('#impossible').onclick=()=>configure(200);
const scalar=constrain({left:300,right:300},{bounds:{left:{min:80},right:{min:80}}});
scalar.add(equal(sum([scalar.variable('left'),scalar.variable('right')]),600));
const showScalar=({left,right})=>{
 $('#scalar-left').value=left;
 $('#scalar-right').value=right;
 $('#affine-status').textContent=`Left ${left} + right ${right} = ${left+right}`;
};
for(const side of ['left','right']){
 const slider=$('#scalar-'+side);
 slider.oninput=()=>showScalar(scalar.edit(scalar.refs[side],slider.valueAsNumber).values);
}
showScalar(scalar.values);
const palette=createPalette({colors:{brand:{lightness:.65,chroma:.08,hue:30},accent:{lightness:.65,chroma:.08,hue:210},muted:{lightness:.65,chroma:.03,hue:30}}});
const {brand,accent,muted}=palette.refs;
palette.add(share([brand.lightness,accent.lightness,muted.lightness]),share([brand.chroma,accent.chroma]),complementary(accent,brand),share([brand.hue,muted.hue]));
palette.clearHistory();
const paintPalette=result=>{
 for(const id of ['brand','accent','muted']){$(`[data-swatch="${id}"]`).style.background=palette.css(id);$(`[data-color-value="${id}"]`).textContent=palette.css(id);}
 $('#color-status').textContent=result.ok?'Accepted: shared lightness and complementary hue offset.':`${result.reason}: ${result.message}`;
 $('#color-undo').disabled=!palette.canUndo;
};
const hue=$('#color-hue'),chroma=$('#color-chroma');
const updateColor=()=>{
 if(!Number.isFinite(hue.valueAsNumber)||!Number.isFinite(chroma.valueAsNumber))return;
 paintPalette(palette.edit(brand,{hue:hue.valueAsNumber,chroma:chroma.valueAsNumber}));
};
hue.oninput=chroma.oninput=updateColor;
$('#color-invalid').onclick=()=>paintPalette(palette.add(equal(brand.chroma,.5)));
$('#color-undo').onclick=()=>{
 const result=palette.undo();
 hue.value=result.values.brand.hue;
 chroma.value=result.values.brand.chroma;
 paintPalette(result);
};
paintPalette({ok:true});
globalThis.apiDemo={get layout(){return panels;},get axis(){return axis;},scalar,palette};

const timeline=constrain({intro:{duration:5},outro:{start:5,duration:7}});
const {intro,outro}=timeline.refs;
timeline.add(equal(intro.duration,outro.start),equal(outro.start.plus(outro.duration),12),
 atLeast(intro.duration,1),atLeast(outro.duration,1));
const cut=()=>{
 const {intro,outro}=timeline.edit('outro.start',$('#cut-time').valueAsNumber).values;
 $('#clip-a').style.flex=intro.duration;
 $('#clip-b').style.flex=outro.duration;
 $('#clip-a').textContent='A';
 $('#clip-b').textContent='B';
 $('#cut-status').textContent=`A · ${intro.duration.toFixed(1)} s + B · ${outro.duration.toFixed(1)} s = 12 s`;
};
$('#cut-time').oninput=cut;
cut();
