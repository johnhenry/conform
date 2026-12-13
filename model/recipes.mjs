import {share,equal,read} from './expressions.mjs';
const property=(item,key)=>{
 const value=item?.[key];
 if(typeof value==='number'||!read(value).owner)throw new TypeError('Use model-owned property references; resolve objects with layout.object() or palette.color()');
 return value;
};
const sharing=(items,key,options)=>{if(!Array.isArray(items))throw new TypeError('Provide an array of items');return share(items.map(item=>property(item,key)),options);};
const gapOptions=options=>{if(!options||Object.getPrototypeOf(options)!==Object.prototype||Object.keys(options).some(key=>!['name','gap','strength','weight'].includes(key)))throw new TypeError('Provide an options object');return options;};
/** Share widths. @example layout.add(equalWidth([photo,caption,sidebar])); */
export const equalWidth=(items,options)=>sharing(items,'width',options);
/** Share heights. @example layout.add(equalHeight([photo,caption])); */
export const equalHeight=(items,options)=>sharing(items,'height',options);
/** Align left edges. @example layout.add(alignLeft([photo,caption])); */
export const alignLeft=(items,options)=>sharing(items,'left',options);
/** Align right edges. @example layout.add(alignRight([photo,caption])); */
export const alignRight=(items,options)=>sharing(items,'right',options);
/** Align top edges. @example layout.add(alignTop([photo,caption])); */
export const alignTop=(items,options)=>sharing(items,'top',options);
/** Align bottom edges. @example layout.add(alignBottom([photo,caption])); */
export const alignBottom=(items,options)=>sharing(items,'bottom',options);
/** Align horizontal centers. @example layout.add(alignCenterX([photo,caption])); */
export const alignCenterX=(items,options)=>sharing(items,'centerX',options);
/** Align vertical centers. @example layout.add(alignCenterY([photo,caption])); */
export const alignCenterY=(items,options)=>sharing(items,'centerY',options);
/** Place an item's left edge after an anchor's right edge. @example layout.add(rightOf(caption,photo,{gap:24})); */
export const rightOf=(item,anchor,options={})=>{const {gap=0,...preference}=gapOptions(options);return equal(property(item,'left'),property(anchor,'right').plus(gap),preference);};
/** Place an item's right edge before an anchor's left edge. @example layout.add(leftOf(photo,caption,{gap:24})); */
export const leftOf=(item,anchor,options={})=>{const {gap=0,...preference}=gapOptions(options);return equal(property(item,'right'),property(anchor,'left').minus(gap),preference);};
/** Place an item's bottom edge above an anchor's top edge. @example layout.add(above(title,photo,{gap:12})); */
export const above=(item,anchor,options={})=>{const {gap=0,...preference}=gapOptions(options);return equal(property(item,'bottom'),property(anchor,'top').minus(gap),preference);};
/** Place an item's top edge below an anchor's bottom edge. @example layout.add(below(caption,photo,{gap:12})); */
export const below=(item,anchor,options={})=>{const {gap=0,...preference}=gapOptions(options);return equal(property(item,'top'),property(anchor,'bottom').plus(gap),preference);};
/** Share both dimensions as two ordinary rules. @example layout.add(equalSize([photo,caption])); */
export const equalSize=(items,options)=>[equalWidth(items,options),equalHeight(items,options)];
/** Center on both axes as two ordinary rules. @example layout.add(centerOn(photo,frame)); */
export const centerOn=(item,anchor,options)=>[alignCenterX([item,anchor],options),alignCenterY([item,anchor],options)];
/** Require an unwrapped OKLCH hue offset of 180 degrees. No contrast guarantee.
 * @example palette.add(complementary(accent,brand));
 */
export const complementary=(accent,base,options)=>equal(property(accent,'hue'),property(base,'hue').plus(180),options);
