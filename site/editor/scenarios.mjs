import {clone,initialModel} from './model.mjs';
import {fromSnapshot} from '../../model/layout.mjs';
import {share,equal} from '../../model/index.mjs';
const add=(model,make)=>{const layout=fromSnapshot(model),result=layout.add(make(layout));return result.ok?layout.snapshot:result.draft;};
export const scenarios=[
 {name:'Initial property relationships',apply:()=>initialModel()},
 {name:'Move A with its linked caption',edit:{id:'a',kind:'move'},apply:m=>{const d=clone(m);Object.assign(d.nodes[0],{x:100,y:110});return d;}},
 {name:'Resize B; widths remain shared',edit:{id:'b',kind:'resize'},apply:m=>{const d=clone(m);Object.assign(d.nodes[1],{width:180,height:120});return d;}},
 {name:'Share C and B top edges',apply:m=>add(m,l=>share([l.object('b').top,l.object('c').top]))},
 {name:'Replace gap with 40px',apply:m=>{const l=fromSnapshot(m);l.replace('r1',equal(l.object('b').left,l.object('a').right.plus(40)));return l.snapshot;}},
 {name:'Delete C and dependent rules',apply:m=>{const l=fromSnapshot(m);l.deleteObject('c');return l.snapshot;}},
 {name:'Contradict the positive gap',reject:true,apply:m=>add(m,l=>share([l.object('a').left,l.object('b').left]))},
 {name:'Remove the gap; share left edges',apply:m=>{const l=fromSnapshot(m);l.remove(l.snapshot.rules.find(r=>r.type==='equal').id);l.add(share([l.object('a').left,l.object('b').left]));return l.snapshot;}},
 {name:'Resize the container',apply:m=>({...clone(m),width:320})},
];
