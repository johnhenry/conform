import {createLayout,share,equal,atLeast,atMost,distribute} from '../../model/index.mjs';
import {fromSnapshot} from '../../model/layout.mjs';
export const TYPES={share:'Share equal values',equal:'Equal with offset',atLeast:'At least',atMost:'At most',distribute:'Distribute a total'};
export const clone=value=>structuredClone(value);
export const initialModel=()=>{
 const layout=createLayout({bounds:{width:760,height:420},objects:{a:{x:32,y:60,width:140,height:90},b:{x:196,y:60,width:140,height:90},c:{x:420,y:210,width:140,height:90}}});
 const a=layout.object('a'),b=layout.object('b');layout.add(equal(b.left,a.right.plus(24)),share([a.top,b.top]),share([a.width,b.width]));return layout.snapshot;
};
export const validate=model=>{fromSnapshot(model);};
export const verify=(model,nodes)=>{const expected=createLayout.from({...model,nodes}).values;for(const node of nodes)for(const key of ['x','y','width','height'])if(Math.abs(node[key]-expected[node.id][key])>1e-5)throw new Error('Geometry does not satisfy the model');};
export const acceptedModel=(model,nodes)=>({...clone(model),nodes:clone(nodes)});
export const labelExpression=e=>[...Object.entries(e.terms).filter(([,v])=>v).map(([key,n])=>`${n===1?'':`${n} × `}${key}`),...(e.constant||!Object.keys(e.terms).length?[String(e.constant)]:[])].join(' + ');
export const labelRule=rule=>(rule.disabled?'Paused · ':'')+(rule.name?rule.name+' · ':'')+formatRule(rule);
const formatRule=rule=>rule.type==='share'?rule.expressions.map(labelExpression).join(' = '):rule.type==='distribute'?`Distribute ${labelExpression(rule.total)} across ${rule.expressions.map(labelExpression).join(', ')} (${rule.ratio.join(':')})`:`${labelExpression(rule.expressions[0])} ${{equal:'=',atLeast:'≥',atMost:'≤'}[rule.type]} ${labelExpression(rule.expressions[1])}`;
export const formRule=(layout,{type,refs,amount,ratio})=>{
 const properties=refs.split(',').map(s=>s.trim()).filter(Boolean).map(path=>{const parts=path.split('.');if(parts.length!==2)throw new Error('Use properties such as a.width, b.right');const box=parts[0]==='container'?layout.container:layout.object(parts[0]);if(!Object.hasOwn(box,parts[1]))throw new Error('Unknown property: '+path);return box[parts[1]];});
 if(type==='share')return share(properties);
 if(type==='distribute')return distribute(properties,{total:amount,ratio:ratio.split(',').map(Number)});
 if(properties.length<1||properties.length>2)throw new Error('Use one property versus a number, or two properties with an offset');
 return {equal,atLeast,atMost}[type](properties[0],properties[1]?properties[1].plus(amount):amount);
};
