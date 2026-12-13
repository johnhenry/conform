import './visuals.mjs';
import './relationships.mjs';
import {constrain,equal} from '../model/index.mjs';
import * as examples from './scenarios.mjs';
import source from './scenarios.mjs?raw';

const byId=id=>document.getElementById(id);
const round=value=>Number(value.toFixed(3));
const temperature=constrain({celsius:20,fahrenheit:68});
const {celsius,fahrenheit}=temperature.refs;
temperature.add(equal(fahrenheit,celsius.times(9).dividedBy(5).plus(32)));
const render=values=>{
 for(const [key,value] of Object.entries(values)){
  const field=byId(key);
  if(field!==document.activeElement)field.value=round(value);
 }
 byId('conversion').textContent=round(values.celsius)+'°C = '+round(values.fahrenheit)+'°F';
};
temperature.subscribe(render);
render(temperature.values);
for(const key of Object.keys(temperature.refs)){
 const field=byId(key);
 field.oninput=()=>{
  if(!Number.isFinite(field.valueAsNumber))return;
  const answer=temperature.edit(key,field.valueAsNumber);
  if(!answer.ok)byId('conversion').textContent=answer.message;
 };
 field.onblur=()=>{field.value=round(temperature.values[key]);render(temperature.values);};
}

const imports={funds:'constrain, atLeast, total, prefer, equal',envelope:'constrain, atLeast, total',tokens:'constrain, equal'};
const code=name=>"import { "+imports[name]+" } from '@johnhenry/constrain';\n\n"+
 source.split('export const '+name+' = () => {')[1].split('  return model;')[0].trim().replaceAll('\n  ','\n');
const controls=(name,root,maxima,unit)=>{
 const model=examples[name]();
 model.clearHistory();
 const fields=Object.keys(model.refs).map((key,i)=>{
  const label=document.createElement('label'),number=document.createElement('span'),input=document.createElement('input');
  number.ariaHidden="true";label.append(number,key,input);root.append(label);
  input.type='range';input.min=0;input.max=maxima[i];input.step='any';
  let gesture;
  input.oninput=()=>{
   gesture??=model.beginEdit(key);
   const answer=gesture.update(input.valueAsNumber);
   draw(model.values);
   if(name==='funds'){
    const {requested,accepted,limitedBy}=model.explain(key);
    byId('decision').textContent=answer.ok?
     'Requested '+round(requested)+'%, accepted '+round(accepted)+'%.'+
     (limitedBy.length?' Removing any one of these rules gets closer — '+limitedBy.join(', '):''):answer.message;
   }
  };
  input.onchange=input.onblur=()=>{
   if(!gesture)return;
   gesture.commit();gesture=undefined;
   if(name==='funds')byId('undo').disabled=!model.canUndo;
  };
  return values=>{input.value=values[key];number.textContent=round(values[key])+unit;input.setAttribute('aria-valuetext',number.textContent);};
 });
 const draw=values=>fields.forEach(update=>update(values));
 draw(model.values);model.subscribe(draw);return model;
};
const funds=controls('funds',byId('funds'),[100,100,100],'%');
byId('undo').disabled=true;
byId('allocation-code').textContent=code('funds');
byId('contradiction').onclick=()=>{
 const result=funds.add(equal(funds.refs.stocks,95));
 if(!result.ok)byId('decision').textContent='95% stocks plus 10% cash exceeds 100%. Previous split retained. Try 90% stocks.';
};
byId('undo').onclick=()=>{
 const available=funds.canUndo;
 funds.undo();byId('undo').disabled=!funds.canUndo;byId('decision').textContent=available?'Restored the previous edit.':'No earlier edits.';
};
const preview=(name,maxima,unit,render)=>{
 const card=byId(name);
 const model=controls(name,card.querySelector('.sliders'),maxima,unit);
 card.querySelector('pre').textContent=code(name);
 render(model.values);
 model.subscribe(render);
};

const chart=byId('envelope').querySelector('svg');
preview('envelope',[1000,1000,1000],' ms',({attack,hold})=>{
 const peak=attack*0.4,fade=(attack+hold)*0.4;
 const points=`0,110 ${peak},10 ${fade},10 400,110`;
 chart.querySelector('polygon').setAttribute('points',points);
 chart.querySelector('polyline').setAttribute('points',points);
 chart.querySelectorAll('circle').forEach((dot,i)=>dot.setAttribute('cx',i?fade:peak));
});

const sample=byId('tokens').querySelector('.spacing-sample');
preview('tokens',[16,48,96],' px',({unit,gap,padding})=>{
 sample.style.setProperty('--unit',unit+'px');
 sample.style.gap=gap+'px';
 sample.style.padding=padding+'px';
});

// Direct links from the reference can point into a collapsed example group.
const revealExample=()=>{
 const item=document.getElementById(location.hash.slice(1));
 if(!item?.matches('[data-example]'))return;
 item.closest('details').open=true;
 item.scrollIntoView();
};
window.addEventListener('hashchange',revealExample);
revealExample();
