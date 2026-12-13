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

const code=name=>"import { constrain, equal, atLeast, total, prefer } from '@johnhenry/constrain';\n\n"+
 source.split('export const '+name+' = () => {')[1].split('  return model;')[0].trim().replaceAll('\n  ','\n');
const controls=(name,root,maxima,unit,minima=[])=>{
 const model=examples[name]();
 model.clearHistory();
 const fields=Object.keys(model.refs).map((key,i)=>{
  const label=document.createElement('label'),number=document.createElement('span'),input=document.createElement('input');
  label.append(number,key,input);root.append(label);
  input.type='range';input.min=minima[i]??0;input.max=maxima[i];input.step='any';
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
  return values=>{input.value=values[key];number.textContent=round(values[key])+unit;};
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
for(const [name,title,hint,maxima,unit,minima] of [
 ['timeline','Video trim','Fit the clip inside one minute. Leave at least one second.',[59,60,60],' s',[0,1,1]],
 ['envelope','Audio envelope','Divide a one-second sound into attack, hold and release.',[1000,1000,1000],' ms'],
 ['crop','Image crop','Resize either dimension of a 16∶9 crop.',[1280,720],' px',[160,90]],
 ['typography','Responsive type','Pick a heading size to find the matching preview width.',[1600,56],' px',[320,24]],
 ['tokens','Spacing tokens','Change padding to infer the base unit and gap.',[16,48,96],' px'],
 ['pricing','Price calculator','Work backwards from a total including 20% tax. Floating-point illustration only.',[200,40,240],'']
]){
 const card=document.createElement('article');
 card.innerHTML='<h3></h3><p></p><div></div><details><summary>View model</summary><pre></pre></details>';
 card.querySelector('h3').textContent=title;card.querySelector('p').textContent=hint;
 controls(name,card.querySelector('div'),maxima,unit,minima);
 card.querySelector('pre').textContent=code(name);byId('cards').append(card);
}

// Direct links from the reference can point into a collapsed example group.
const revealExample=()=>{
 const item=document.getElementById(location.hash.slice(1));
 if(!item?.matches('[data-example]'))return;
 item.closest('details').open=true;
 item.scrollIntoView();
};
window.addEventListener('hashchange',revealExample);
revealExample();
