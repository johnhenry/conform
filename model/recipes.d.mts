import type {Expression,Rule,Preference} from './index.mjs';
/** Require equal width expressions by composing share. No solve occurs until added to a model.
 * @example layout.add(equalWidth([photo,caption], {strength:"strong"}));
 */
export const equalWidth:(items:ReadonlyArray<{readonly width:Expression}>,options?:Preference)=>Rule;
/** Require equal height expressions by composing share. No solve occurs until added to a model.
 * @example layout.add(equalHeight([photo,caption], {strength:"strong"}));
 */
export const equalHeight:(items:ReadonlyArray<{readonly height:Expression}>,options?:Preference)=>Rule;
/** Require equal left expressions by composing share. No solve occurs until added to a model.
 * @example layout.add(alignLeft([photo,caption], {strength:"strong"}));
 */
export const alignLeft:(items:ReadonlyArray<{readonly left:Expression}>,options?:Preference)=>Rule;
/** Require equal right expressions by composing share. No solve occurs until added to a model.
 * @example layout.add(alignRight([photo,caption], {strength:"strong"}));
 */
export const alignRight:(items:ReadonlyArray<{readonly right:Expression}>,options?:Preference)=>Rule;
/** Require equal top expressions by composing share. No solve occurs until added to a model.
 * @example layout.add(alignTop([photo,caption], {strength:"strong"}));
 */
export const alignTop:(items:ReadonlyArray<{readonly top:Expression}>,options?:Preference)=>Rule;
/** Require equal bottom expressions by composing share. No solve occurs until added to a model.
 * @example layout.add(alignBottom([photo,caption], {strength:"strong"}));
 */
export const alignBottom:(items:ReadonlyArray<{readonly bottom:Expression}>,options?:Preference)=>Rule;
/** Require equal centerX expressions by composing share. No solve occurs until added to a model.
 * @example layout.add(alignCenterX([photo,caption], {strength:"strong"}));
 */
export const alignCenterX:(items:ReadonlyArray<{readonly centerX:Expression}>,options?:Preference)=>Rule;
/** Require equal centerY expressions by composing share. No solve occurs until added to a model.
 * @example layout.add(alignCenterY([photo,caption], {strength:"strong"}));
 */
export const alignCenterY:(items:ReadonlyArray<{readonly centerY:Expression}>,options?:Preference)=>Rule;
/** Require item.left = anchor.right + gap. This is a coupled equality, not a one-way assignment.
 * @example layout.add(rightOf(caption,photo,{gap:24,strength:"strong"}));
 */
export const rightOf:(item:{readonly left:Expression},anchor:{readonly right:Expression},options?:Preference&{gap?:Expression|number})=>Rule;
/** Require item.right = anchor.left − gap. This is a coupled equality, not a one-way assignment.
 * @example layout.add(leftOf(caption,photo,{gap:24,strength:"strong"}));
 */
export const leftOf:(item:{readonly right:Expression},anchor:{readonly left:Expression},options?:Preference&{gap?:Expression|number})=>Rule;
/** Require item.bottom = anchor.top − gap. This is a coupled equality, not a one-way assignment.
 * @example layout.add(above(caption,photo,{gap:24,strength:"strong"}));
 */
export const above:(item:{readonly bottom:Expression},anchor:{readonly top:Expression},options?:Preference&{gap?:Expression|number})=>Rule;
/** Require item.top = anchor.bottom + gap. This is a coupled equality, not a one-way assignment.
 * @example layout.add(below(caption,photo,{gap:24,strength:"strong"}));
 */
export const below:(item:{readonly top:Expression},anchor:{readonly bottom:Expression},options?:Preference&{gap?:Expression|number})=>Rule;
/** Share width and height separately for 2–16 objects.
 * @example layout.add(equalSize([photo,caption], {strength:"strong"}));
 */
export const equalSize:(items:ReadonlyArray<{readonly width:Expression;readonly height:Expression}>,options?:Preference)=>[Rule,Rule];
/** Share both center coordinates. Does not constrain dimensions or containment.
 * @example layout.add(centerOn(photo,layout.container));
 */
export const centerOn:(item:{readonly centerX:Expression;readonly centerY:Expression},anchor:{readonly centerX:Expression;readonly centerY:Expression},options?:Preference)=>[Rule,Rule];
/** Require accent.hue = base.hue + 180 using equal. Hues remain unwrapped OKLCH coordinates. this is not a contrast or harmony guarantee.
 * @example palette.add(complementary(accent,brand,{strength:"weak"}));
 */
export const complementary:(accent:{readonly hue:Expression},base:{readonly hue:Expression},options?:Preference)=>Rule;
