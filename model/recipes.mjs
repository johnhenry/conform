import {fixed,ruleOptions,share,equal,atLeast,atMost,read,checked} from './expressions.mjs';
import {min,max} from './relations.mjs';
const property=(item,key)=>{
 const value=item?.[key];
 if(value===undefined&&item&&typeof item==='object')throw new TypeError(`This item has no ${key} property; use references from the same model (a scalar model only has the properties of its values)`);
 if(typeof value==='number'||!read(value).owner)throw new TypeError('Use model-owned property references; resolve objects with layout.object() or palette.color()');
 return value;
};
const sharing=(items,key,options)=>{if(!Array.isArray(items))throw new TypeError('Provide an array of items');return share(items.map(item=>property(item,key)),options);};
/** Share widths. @example layout.add(equalWidth([photo,caption,sidebar])); */
export const equalWidth=fixed((items,options)=>sharing(items,'width',options));
/** Share heights. @example layout.add(equalHeight([photo,caption])); */
export const equalHeight=fixed((items,options)=>sharing(items,'height',options));
/** Align left edges. @example layout.add(alignLeft([photo,caption])); */
export const alignLeft=fixed((items,options)=>sharing(items,'left',options));
/** Align right edges. @example layout.add(alignRight([photo,caption])); */
export const alignRight=fixed((items,options)=>sharing(items,'right',options));
/** Align top edges. @example layout.add(alignTop([photo,caption])); */
export const alignTop=fixed((items,options)=>sharing(items,'top',options));
/** Align bottom edges. @example layout.add(alignBottom([photo,caption])); */
export const alignBottom=fixed((items,options)=>sharing(items,'bottom',options));
/** Align horizontal centers. @example layout.add(alignCenterX([photo,caption])); */
export const alignCenterX=fixed((items,options)=>sharing(items,'centerX',options));
/** Align vertical centers. @example layout.add(alignCenterY([photo,caption])); */
export const alignCenterY=fixed((items,options)=>sharing(items,'centerY',options));
/** Place an item's left edge after an anchor's right edge. @example layout.add(rightOf(caption,photo,{gap:24})); */
export const rightOf=fixed((item,anchor,options)=>{const {gap=0,...preference}=ruleOptions(options,['gap']);return equal(property(item,'left'),property(anchor,'right').plus(gap),preference);});
/** Place an item's right edge before an anchor's left edge. @example layout.add(leftOf(photo,caption,{gap:24})); */
export const leftOf=fixed((item,anchor,options)=>{const {gap=0,...preference}=ruleOptions(options,['gap']);return equal(property(item,'right'),property(anchor,'left').minus(gap),preference);});
/** Place an item's bottom edge above an anchor's top edge. @example layout.add(above(title,photo,{gap:12})); */
export const above=fixed((item,anchor,options)=>{const {gap=0,...preference}=ruleOptions(options,['gap']);return equal(property(item,'bottom'),property(anchor,'top').minus(gap),preference);});
/** Place an item's top edge below an anchor's bottom edge. @example layout.add(below(caption,photo,{gap:12})); */
export const below=fixed((item,anchor,options)=>{const {gap=0,...preference}=ruleOptions(options,['gap']);return equal(property(item,'top'),property(anchor,'bottom').plus(gap),preference);});
/** Share both dimensions as two ordinary rules. @example layout.add(equalSize([photo,caption])); */
export const equalSize=fixed((items,options)=>[equalWidth(items,options),equalHeight(items,options)]);
/** Center on both axes as two ordinary rules. @example layout.add(centerOn(photo,frame)); */
export const centerOn=fixed((item,anchor,options)=>[alignCenterX([item,anchor],options),alignCenterY([item,anchor],options)]);
/** Require an unwrapped OKLCH hue offset of 180 degrees. No contrast guarantee.
 * @example palette.add(complementary(accent,brand));
 */
export const complementary=fixed((accent,base,options)=>equal(property(accent,'hue'),property(base,'hue').plus(180),options));

// Parameterized geometry recipes. Each is a composition of the primitives above, so it returns ordinary affine
// rules (one handle through add/replace) except span's explicit "extrema" mode.
const EDGES=['left','right','top','bottom','centerX','centerY'];
const operand=value=>{try{read(value);return true;}catch{return false;}};
const choice=(value,allowed,label)=>{if(!allowed.includes(value))throw new TypeError(`${label} must be one of ${allowed.join(', ')}`);return value;};
/** Per-side spacing. A number or operand applies to every side; an object must name all four. */
const insetsOf=(inset=0)=>{
 if(operand(inset))return {top:inset,right:inset,bottom:inset,left:inset};
 if(inset&&typeof inset==='object'&&Object.getPrototypeOf(inset)===Object.prototype&&['top','right','bottom','left'].every(side=>operand(inset[side]))&&Object.keys(inset).length===4)return inset;
 throw new TypeError('inset must be a number, an expression or { top, right, bottom, left }');
};
const members=(items,label)=>{
 if(!Array.isArray(items)||items.length<2||items.length>16)throw new TypeError(`${label} needs 2–16 items in one array`);
 return items;
};

/** Share one edge or center of 2–16 items. The parameterized form of alignLeft, alignRight, alignTop, alignBottom, alignCenterX and alignCenterY.
 * @example layout.add(align([photo,caption,sidebar],'top'));
 */
export const align=fixed((items,edge,options)=>sharing(items,choice(edge,EDGES,'edge'),options));
/** Share width, height or both across 2–16 items. Always returns an array of rules.
 * @example layout.add(matchSize([photo,caption],{dimension:'width'}));
 */
export const matchSize=fixed((items,options)=>{
 const {dimension='both',...preference}=ruleOptions(options,['dimension']);
 choice(dimension,['width','height','both'],'dimension');
 return [...(dimension==='height'?[]:[equalWidth(items,preference)]),...(dimension==='width'?[]:[equalHeight(items,preference)])];
});
const PLACEMENTS={right:rightOf,left:leftOf,above,below};
const CROSS={horizontal:{start:'top',center:'centerY',end:'bottom'},vertical:{start:'left',center:'centerX',end:'right'}};
/** Place an item beside an anchor on one side, with an optional gap and cross-axis alignment. Returns one or two rules.
 * @example layout.add(adjacent(caption,photo,'right',{gap:24,align:'center'}));
 */
export const adjacent=fixed((item,anchor,side,options)=>{
 choice(side,Object.keys(PLACEMENTS),'side');
 const {align:cross,...placement}=ruleOptions(options,['gap','align']);
 if(cross!==undefined)choice(cross,['start','center','end'],'align');
 const {gap,...preference}=placement;
 const rules=[PLACEMENTS[side](item,anchor,placement)];
 if(cross!==undefined)rules.push(align([item,anchor],CROSS[side==='right'||side==='left'?'horizontal':'vertical'][cross],preference));
 return rules;
});
/** Keep an item within a container, optionally inset on each side. Returns four rules. It never shrinks the item
 * unless `shrink: true`: a required rule is refused when the container leaves less room than the item's current size.
 * @example layout.add(inside(photo,layout.container,{inset:{top:8,right:8,bottom:8,left:8}}));
 */
export const inside=fixed((item,container,options)=>{
 const {inset,shrink=false,...preference}=ruleOptions(options,['inset','shrink']);
 if(typeof shrink!=='boolean')throw new TypeError('shrink must be true or false');
 const pad=insetsOf(inset);
 // The solver would settle a container that is too small by shrinking the item. Unless shrink is true, a required inside
 // rule is refused when the item (at its current size) does not fit, so the item is never resized by the recipe.
 const fits=shrink?[]:[['width','left','right'],['height','top','bottom']].flatMap(([size,start,end])=>
  item?.[size]===undefined||container?.[size]===undefined?[]:[{
   low:property(item,size),high:property(container,size).minus(pad[start]).minus(pad[end]),
   message:(have,room)=>`inside needs room for the item at its current ${size}: it is ${have} and the container leaves ${room}. Enlarge the container, reduce the inset, or pass { shrink: true } to let the item shrink.`
  }]);
 const left=atLeast(property(item,'left'),property(container,'left').plus(pad.left),preference);
 return [
  fits.length?checked(left,fits):left,
  atMost(property(item,'right'),property(container,'right').minus(pad.right),preference),
  atLeast(property(item,'top'),property(container,'top').plus(pad.top),preference),
  atMost(property(item,'bottom'),property(container,'bottom').minus(pad.bottom),preference)
 ];
});
/** Center an item in a container on one or both axes. Always returns an array of rules.
 * @example layout.add(centerIn(photo,layout.container,{axis:'x'}));
 */
export const centerIn=fixed((item,container,options)=>{
 const {axis='both',...preference}=ruleOptions(options,['axis']);
 choice(axis,['x','y','both'],'axis');
 return [...(axis==='y'?[]:[alignCenterX([item,container],preference)]),...(axis==='x'?[]:[alignCenterY([item,container],preference)])];
});
/** Tie width to height: width = ratio * height. The ratio is a constant, so the rule stays affine and either side can be edited.
 * @example layout.add(aspectRatio(photo,16/9));
 */
export const aspectRatio=fixed((item,ratio,options)=>{
 if(typeof ratio!=='number'||!Number.isFinite(ratio)||ratio<=0||ratio>1e4)throw new TypeError('ratio must be a positive finite number (width divided by height)');
 return equal(property(item,'width'),property(item,'height').times(ratio),options);
});
/** Size an item to span a group of members. It never assumes which member is an extreme:
 * `order:'fixed'` (with `axis:'x'` or `axis:'y'`, required) takes the members as listed along the axis (first has the smallest start, last the largest end),
 * adds rules that keep them in that order, all affine, and refuses members that are not already in that order;
 * `order:'extrema'` uses min and max, which need a scalar model created with the nonlinear solver (layouts cannot).
 * @example layout.add(span(group,[first,middle,last],{order:'fixed',axis:'x',inset:8}));
 */
export const span=fixed((item,group,options)=>{
 const {order,axis,inset,...preference}=ruleOptions(options,['order','axis','inset']);
 if(order!=='fixed'&&order!=='extrema')throw new TypeError("span needs an explicit order: 'fixed' (members are listed along the axis and kept in that order) or 'extrema' (min/max, needs a nonlinear scalar model). It never assumes the first and last member are the extremes.");
 if(order==='fixed'&&axis!=='x'&&axis!=='y')throw new TypeError("span with order 'fixed' needs axis: 'x' or 'y'. The members are ordered along one axis, so 'both' would assume an order on the other as well.");
 const along=axis??'both';
 choice(along,['x','y','both'],'axis');
 members(group,'span');
 if(new Set(group).size!==group.length)throw new TypeError('span needs distinct members');
 const pad=insetsOf(inset),rules=[];
 const spans=[...(along==='y'?[]:[['left','right',pad.left,pad.right,'x']]),...(along==='x'?[]:[['top','bottom',pad.top,pad.bottom,'y']])];
 const at=(list,key)=>list.map(member=>property(member,key));
 for(const [start,end,before,after,name] of spans){
  for(const member of [item,...group])for(const key of [start,end])if(member?.[key]===undefined)throw new TypeError(`span along ${name} needs ${start} and ${end} on the item and every member; this model has no ${key}. Pass axis: '${name==='x'?'y':'x'}' if it has ${name==='x'?'top and bottom':'left and right'}`);
  const starts=at(group,start),ends=at(group,end);
  if(order==='fixed'){
   rules.push(equal(property(item,start),starts[0].minus(before),preference),equal(property(item,end),ends.at(-1).plus(after),preference));
   for(let i=0;i<group.length-1;i++){
    const message=(key,low,high)=>`span with order 'fixed' needs the members listed in their current order along ${name}: member ${i+2} has ${key} ${high} before member ${i+1}'s ${low}. List them in order, or use order 'extrema'.`;
    rules.push(
     checked(atMost(starts[i],starts[i+1],preference),[{low:starts[i],high:starts[i+1],message:(low,high)=>message(start,low,high)}]),
     checked(atMost(ends[i],ends[i+1],preference),[{low:ends[i],high:ends[i+1],message:(low,high)=>message(end,low,high)}])
    );
   }
  }else{
   let lower,upper;
   try{lower=min(starts);upper=max(ends);}catch(error){throw new TypeError('span with order "extrema" needs a scalar model created with solver: nonlinear() whose members have '+start+' and '+end+' values ('+error.message+')');}
   rules.push(equal(property(item,start),lower.minus(before),preference),equal(property(item,end),upper.plus(after),preference));
  }
 }
 return rules;
});
