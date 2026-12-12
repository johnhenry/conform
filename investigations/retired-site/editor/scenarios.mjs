import {clone,initialModel} from '../../retired-api/relationships/model.mjs';
export const scenarios=[
 {name:'Initial related cards',apply:()=>initialModel()},
 {name:'Drag A; B follows',edit:{id:'a',kind:'move'},apply:model=>{const m=clone(model);Object.assign(m.nodes[0],{x:100,y:110});return m;}},
 {name:'Resize B; equal width persists',edit:{id:'b',kind:'resize'},apply:model=>{const m=clone(model);Object.assign(m.nodes[1],{width:180,height:120});return m;}},
 {name:'Add C top alignment',apply:model=>({...clone(model),rules:[...clone(model.rules),{id:'r4',type:'align-y',from:'b',to:'c',amount:0}]})},
 {name:'Change required gap to 40',apply:model=>({...clone(model),rules:model.rules.map(r=>r.id==='r1'?{...r,amount:40}:clone(r))})},
 {name:'Remove C and its relationships',apply:model=>({...clone(model),nodes:model.nodes.filter(n=>n.id!=='c'),rules:model.rules.filter(r=>r.from!=='c'&&r.to!=='c')})},
 {name:'Introduce contradictory left alignment',reject:true,apply:model=>({...clone(model),rules:[...clone(model.rules),{id:'r5',type:'align-x',from:'a',to:'b',amount:0}]})},
 {name:'Recover by removing the fixed-gap relationship',apply:model=>({...clone(model),rules:[...model.rules.filter(r=>r.id!=='r1'),{id:'r5',type:'align-x',from:'a',to:'b',amount:0}]})},
 {name:'Resize canvas to 320px',apply:model=>({...clone(model),width:320})},
];
