import {createModel,equal,product,proportional} from '../model/index.mjs';
import {nonlinear} from '../model/nonlinear.mjs';

const rectangle=createModel({
 values:{width:12,height:6,area:72},
 bounds:{width:{min:1,max:30},height:{min:1,max:30}},
 solver:nonlinear()
});
const {width,height,area}=rectangle.refs;
rectangle.add(equal(area,product([width,height]),{name:'Area'}));
const ratio=rectangle.add(proportional([width,height],[2,1],{name:'Ratio'}));
rectangle.clearHistory();

const field=id=>document.getElementById('product-'+id);
const box=field('preview').firstElementChild;
const round=v=>Number(v.toFixed(3));
const render=(result,editing)=>{
 const values=rectangle.values;
 for(const [key,value] of Object.entries(values)){
  if(key!==editing||key!=='area')field(key).value=round(value);
 }
 box.style.width=values.width*6+'px';
 box.style.height=values.height*6+'px';
 const rules=rectangle.inspect(width).constraints;
 field('toggle').setAttribute('aria-pressed',String(!rules[1].disabled));
 for(const key of ['undo','redo']){
  const label=rectangle[key+'Label'];
  field(key).disabled=key==='undo'?!rectangle.canUndo:!rectangle.canRedo;
  field(key).textContent=(key==='undo'?'Undo':'Redo')+(label?' '+label:'');
 }
 field('result').textContent=(result?.ok===false?result.message+' ':'')+
  round(values.width)+' × '+round(values.height)+' = '+round(values.area)+' square units. '+
  rules.map(r=>r.name+' '+(r.disabled?'paused':r.satisfied?'satisfied':'missed')).join(' · ');
};
for(const key of Object.keys(rectangle.refs)){
 const input=field(key);
 if(input.type==='range'){
  let gesture;
  input.oninput=()=>{
   gesture??=rectangle.beginEdit(key);
   render(gesture.update(input.valueAsNumber),key);
  };
  input.onchange=input.onblur=()=>{
   if(!gesture)return;
   const result=gesture.commit();
   gesture=undefined;
   render(result);
  };
  continue;
 }
 input.oninput=()=>{
  if(!Number.isFinite(input.valueAsNumber))return;
  const result=rectangle.transaction(m=>m.edit(key,input.valueAsNumber),{name:key});
  render(result,key);
 };
 input.onblur=()=>render();
}
field('toggle').onclick=()=>render(rectangle.transaction(m=>m.toggle(ratio.handle),{name:'ratio'}));
field('undo').onclick=()=>render(rectangle.undo());
field('redo').onclick=()=>render(rectangle.redo());
render();
