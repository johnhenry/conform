import {createLayout,createPalette,createModel,equal,type RuleGroup} from '../model/index.mjs';
import {equalWidth,centerOn,rightOf} from '../model/recipes.mjs';
const layout=createLayout({bounds:{width:600,height:400},objects:{photo:{x:20,y:20,width:100,height:100}}});
const photo=layout.object('photo');
const group:RuleGroup=[centerOn(photo,layout.container),[equalWidth([photo,layout.container],{strength:'weak'})]];
layout.add(group);rightOf(photo,layout.container,{gap:20,strength:'weak'});
// @ts-expect-error Collection recipes take an array.
equalWidth(photo,layout.container);
// @ts-expect-error Gap belongs in the options object.
rightOf(photo,layout.container,20);
const scalar=layout.beginEdit('photo.width');scalar.update(120);
// @ts-expect-error Scalar gestures reject object patches.
scalar.update({width:120});
const object=layout.beginEdit('photo');object.update({width:120});
// @ts-expect-error Object gestures reject scalar updates.
object.update(120);
layout.beginEdit(photo).update({x:30});layout.beginEdit(photo.width).update(120);
const palette=createPalette({colors:{brand:{lightness:.65,chroma:.08,hue:30}}});
palette.edit('brand',{hue:70,chroma:.06});palette.edit(palette.color('brand'),{alpha:.5});
palette.beginEdit('brand').update({hue:90});palette.beginEdit(palette.color('brand')).update({hue:90});palette.beginEdit('brand.hue').update(90);
// @ts-expect-error A channel gesture rejects a color patch.
palette.beginEdit('brand.hue').update({hue:90});
// @ts-expect-error A color gesture rejects a scalar.
palette.beginEdit('brand').update(90);
// @ts-expect-error A color patch cannot target a scalar expression.
palette.edit(palette.color('brand').hue,{hue:40});
const model=createModel({values:{a:1,b:2}});model.add([[equal(model.variable('a'),model.variable('b'))]]);model.beginEdit('a').update(3);

import {createGeometryRunner} from '../extensions/geometry.mjs';
const solveScoped=async()=>{
 using runner=createGeometryRunner();
 return await runner.run({kind:'packing',width:100,height:100,gap:0,budget:100,items:[]});
};

layout.edit(layout.refs.photo.width,120);
palette.edit(palette.refs.brand,{hue:60});
model.edit(model.refs.a,3);

const restored=createLayout.from(layout.snapshot);
restored.transaction(m=>m.add(equal(m.refs.photo.width,90,{name:'Portrait'})));
using watch=restored.observe(values=>values.photo.width);
using move=restored.beginEdit(restored.refs.photo.x);
move.update(12);
const cloned=createModel.from(createModel({values:{count:3}}).snapshot).clone();
cloned.subscribe(v=>v.count.toFixed());
createPalette.from(createPalette({colors:{ink:{lightness:0,chroma:0,hue:0}}}).snapshot).clone().css('ink');

import {nonlinear} from '../model/nonlinear.mjs';
import {select,prefer,proportional,product,ordered,average} from '../model/index.mjs';
const areas=createModel({values:{width:2,height:3,area:6},solver:nonlinear()});
const dims=areas.variables(['width','height']);
areas.transaction(m=>m.add(equal(m.refs.area,product(dims)),prefer(proportional(dims,[2,3]))),{name:'Aspect'});
createModel.from(areas.snapshot,{solver:nonlinear()}).inspect('area').constraints.map(r=>r.residual);
const widths=select([photo,photo],'width');
layout.add(ordered(widths),equal(average(widths),100));

import {constrain} from '@johnhenry/constrain';
const image=constrain({size:{width:100,height:50}},{bounds:{'size.height':{min:1}}});
image.add(equal(image.refs.size.width,image.refs.size.height.times(2)));
constrain.from(image.snapshot).values.size.width.toFixed();
// @ts-expect-error A model only accepts numeric leaves.
constrain({width:'auto'});

import {type Rule,distribute} from '../model/index.mjs';
const first=equal(photo.width,100),second=equal(photo.height,50);
const single:Rule=prefer(first,{weight:2});
const multiple:Rule[]=prefer(first,second);
const nested:Rule[]=prefer([first,[second]] as const,{strength:'weak'});
const mixed:Rule[]=prefer(first,[second],first,{name:'Size',strength:'medium'});
layout.add(single,multiple,nested,mixed);
distribute(widths,{total:500,ratio:[1,2] as const});
// @ts-expect-error Options must come last.
prefer(first,{weight:2},second);
// @ts-expect-error Preferences cannot be required.
prefer(first,second,{strength:'required'});
// @ts-expect-error Collections require an array.
average(photo.width,photo.height);

const batch:RuleGroup[]=[first,second];
layout.add(prefer(...batch),prefer(...batch,{strength:'strong'}));
// @ts-expect-error A preference needs a rule.
prefer();
// @ts-expect-error Options alone are not a rule.
prefer({weight:2});
