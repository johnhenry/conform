import type {Expression,Rule,Preference,Operand} from './index.mjs';
/** The four sides of a box, one value per side. Used for insets: `{top,right,bottom,left}`. */
export interface Insets<T=number> {top:T;right:T;bottom:T;left:T}
/** An edge or center that `align` can share. */
export type AlignEdge='left'|'right'|'top'|'bottom'|'centerX'|'centerY';
/** The side of an anchor that `adjacent` places an item on. `right` puts the item to the right of the anchor. */
export type AdjacentSide='right'|'left'|'above'|'below';
/** How `adjacent` lines the item up on the other axis: its start edge (left or top), its center or its end edge (right or bottom). */
export type CrossAlign='start'|'center'|'end';
/** Which axes a recipe works on. */
export type RecipeAxis='x'|'y'|'both';
/** How `span` finds its extremes: `fixed` takes the members in the order listed and keeps them in it (affine); `extrema` uses min and max (needs the nonlinear solver). */
export type SpanOrder='fixed'|'extrema';
type Box={readonly left:Expression;readonly right:Expression;readonly top:Expression;readonly bottom:Expression};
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
/** Share one edge or center of 2–16 items. The parameterized form of alignLeft, alignRight, alignTop, alignBottom, alignCenterX and alignCenterY.
 * @example layout.add(align([photo,caption,sidebar],'top'));
 */
export const align:(items:ReadonlyArray<{readonly left:Expression;readonly right:Expression;readonly top:Expression;readonly bottom:Expression;readonly centerX:Expression;readonly centerY:Expression}>,edge:AlignEdge,options?:Preference)=>Rule;
/** Share width, height or both across 2–16 items. Always an array of rules, one per dimension.
 * @example layout.add(matchSize([photo,caption],{dimension:'width'}));
 */
export const matchSize:(items:ReadonlyArray<{readonly width:Expression;readonly height:Expression}>,options?:Preference&{dimension?:'width'|'height'|'both'})=>Rule[];
/** Place an item beside an anchor on one side with an optional gap and cross-axis alignment. One rule, or two with `align`.
 * @example layout.add(adjacent(caption,photo,'right',{gap:24,align:'center'}));
 */
export const adjacent:(item:Box&{readonly centerX:Expression;readonly centerY:Expression},anchor:Box&{readonly centerX:Expression;readonly centerY:Expression},side:AdjacentSide,options?:Preference&{gap?:Operand;align?:CrossAlign})=>Rule[];
/** Keep an item within a container, optionally inset on each side. Four rules. It never shrinks the item: a required rule is refused (`infeasible`) when the container leaves less room than the item's current size, unless `shrink` is `true`.
 * @example layout.add(inside(photo,layout.container,{inset:{top:8,right:8,bottom:8,left:8}}));
 */
export const inside:(item:Box,container:Box,options?:Preference&{inset?:Operand|Insets<Operand>;shrink?:boolean})=>Rule[];
/** Center an item in a container on one or both axes. One or two rules.
 * @example layout.add(centerIn(photo,layout.container,{axis:'x'}));
 */
export const centerIn:(item:{readonly centerX:Expression;readonly centerY:Expression},container:{readonly centerX:Expression;readonly centerY:Expression},options?:Preference&{axis?:RecipeAxis})=>Rule[];
/** Tie width to height: width = ratio × height. The ratio is a constant, so the rule is affine and either dimension can be edited.
 * @example layout.add(aspectRatio(photo,16/9));
 */
export const aspectRatio:(item:{readonly width:Expression;readonly height:Expression},ratio:number,options?:Preference)=>Rule;
/** Size an item to span a group of members, with optional padding. `order` is required. `fixed` needs `axis` `'x'` or `'y'`, keeps the members in the listed order so the first and last are the extremes (affine, adds ordering rules) and refuses members that are not already in that order; `extrema` uses min and max and needs a scalar model with the nonlinear solver. Never assumes extrema are affine.
 * @example layout.add(span(group,[first,middle,last],{order:'fixed',axis:'x',inset:8}));
 */
export const span:(item:Box,members:ReadonlyArray<Box>,options:Preference&{inset?:Operand|Insets<Operand>}&({order:'fixed';axis:'x'|'y'}|{order:'extrema';axis?:RecipeAxis}))=>Rule[];
