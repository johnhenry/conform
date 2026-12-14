// Spacing rules over layout references (constrain#31). They return ordinary rule descriptors, like the recipes.
import {share} from '../model/index.mjs';
const need=(refs,message)=>{if(!Array.isArray(refs)||refs.length<3)throw new TypeError(message);};
const axisOf=axis=>{if(axis!=='x'&&axis!=='y')throw new TypeError('axis accepts x or y');return axis;};
/** Make every gap between consecutive items equal along an axis. The items stay in the order given.
 * On screen, `x` runs left to right and `y` runs top to bottom, whatever space the measurements came from.
 * @example scene.add(equalGaps([a,b,c],{axis:'x'}));
 */
export const equalGaps=(refs,{axis='x',...options}={})=>{
 need(refs,'equalGaps needs at least three references');
 const x=axisOf(axis)==='x';
 return share(refs.slice(1).map((r,i)=>(x?r.left.minus(refs[i].right):r.top.minus(refs[i].bottom))),options);
};
/** Space centers evenly along an axis. Items stay in the order given.
 * @example scene.add(distributeCenters([a,b,c],{axis:'y'}));
 */
export const distributeCenters=(refs,{axis='x',...options}={})=>{
 need(refs,'distributeCenters needs at least three references');
 const x=axisOf(axis)==='x';
 return share(refs.slice(1).map((r,i)=>(x?r.centerX.minus(refs[i].centerX):r.centerY.minus(refs[i].centerY))),options);
};
