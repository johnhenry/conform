import {initialModel} from './model.mjs';
import {fromSnapshot} from '../../model/layout.mjs';
import {share,equal,distribute} from '../../model/index.mjs';
export const presetModel=kind=>{
 const base=initialModel();if(kind==='free')return {...base,rules:[]};
 const layout=fromSnapshot({...base,rules:kind==='chain'?base.rules:[]});const a=layout.object('a'),b=layout.object('b'),c=layout.object('c');
 if(kind==='chain')layout.add(equal(c.left,b.right.plus(24)),share([a.centerY,b.centerY,c.centerY]));
 else if(kind==='edges')layout.add(share([a.right,b.right,c.right]),equal(b.top,a.bottom.plus(12)),equal(c.top,b.bottom.plus(12)));
 else if(kind==='budget')layout.add(distribute([a.width,b.width,c.width],{total:600,min:80,ratio:[2,1,1]}),equal(b.left,a.right.plus(16)),equal(c.left,b.right.plus(16)),share([a.top,b.top,c.top]));
 else return base;
 return layout.snapshot;
};
export const expressionCode=e=>{
 const entries=Object.entries(e.terms).filter(([,v])=>v),ids=new Set(entries.map(([key])=>key.split('.')[0]));
 const base=id=>id==='$root'?'layout.container':`refs[${JSON.stringify(id)}]`;
 if(ids.size===1&&e.constant===0){const id=[...ids][0],terms=Object.fromEntries(entries.map(([key,v])=>[key.split('.')[1],v]));for(const [name,pattern]of Object.entries({right:{x:1,width:1},bottom:{y:1,height:1},centerX:{x:1,width:.5},centerY:{y:1,height:.5}}))if(Object.keys(terms).length===2&&Object.entries(pattern).every(([key,v])=>terms[key]===v))return `${base(id)}.${name}`;}
 const parts=entries.map(([key,n])=>{const [id,prop]=key.split('.');return `${base(id)}.${prop}${n===1?'':`.times(${n})`}`;});
 if(!parts.length)return String(e.constant);let text=parts.shift();for(const part of parts)text+=`.plus(${part})`;if(e.constant)text+=`.plus(${e.constant})`;return text;
};
export const ruleCode=rule=>{
 const expr=rule.expressions.map(expressionCode),options=!rule.name&&rule.strength==='required'&&rule.weight===1?'':`, ${JSON.stringify({name:rule.name,strength:rule.strength,weight:rule.weight})}`;
 if(rule.type==='share')return `share([${expr.join(', ')}]${options})`;
 if(rule.type==='distribute')return `distribute([${expr.join(', ')}], { total: ${expressionCode(rule.total)}, min: ${JSON.stringify(rule.min)}, ${rule.max?`max: ${JSON.stringify(rule.max)}, `:''}${rule.name?"name: "+JSON.stringify(rule.name)+", ":""}ratio: ${JSON.stringify(rule.ratio)}, strength: ${JSON.stringify(rule.strength)}, weight: ${rule.weight} })`;
 return `${rule.type}(${expr.join(', ')}${options})`;
};
/** Generate editable model code using only public operations.
 * @example designCode(presetModel('edges'))
 */
export const designCode=model=>model.rules.some(rule=>rule.disabled||rule.strength!=='required')?`import { createLayout } from "@johnhenry/constrain/model";\nconst layout = createLayout.from(${JSON.stringify(model,null,2)});\nconst { refs } = layout;\nconsole.log(layout.values);\n`:`import { ${['createLayout',...new Set(model.rules.map(r=>r.type))].join(', ')} } from "@johnhenry/constrain/model";\n\nconst layout = createLayout({\n  bounds: { width: ${model.width}, height: ${model.height} },\n  inset: ${model.inset}, minSize: ${model.minSize},\n  objects: ${JSON.stringify(Object.fromEntries(model.nodes.map(({id,...box})=>[id,box])),null,2)},\n});\nconst { refs } = layout;${model.rules.length?'\n\nlayout.add(\n  '+model.rules.map(ruleCode).join(',\n  ')+',\n);':''}\n\nconsole.log(layout.values);`;
