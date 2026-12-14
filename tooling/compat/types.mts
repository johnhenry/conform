// Declarations of the two cores against each other, compiled with `tsc --strict` inside a consumer that installed both packages.
// The @ts-expect-error lines must fail to compile; a line that compiles makes tsc report an unused directive. constrain#16.
import type {Rect as ConstrainRect,Point as ConstrainPoint,Size as ConstrainSize,Expression} from '@johnhenry/constrain';
import {createLayout} from '@johnhenry/constrain';
import type {Placement,Rect as WaRect,WindowManager} from '@johnhenry/window-algebra';
import {createWindowManager} from '@johnhenry/window-algebra';

// numeric rectangles go both ways, with no conversion
declare const constrainRect:ConstrainRect;
declare const waRect:WaRect;
const toWa:WaRect=constrainRect;
const toConstrain:ConstrainRect=waRect;
const placementFromConstrain:Placement=constrainRect;
const point:ConstrainPoint=waRect;
const size:ConstrainSize=waRect;
void [toWa,toConstrain,placementFromConstrain,point,size];

// a placement may be "center" or a CSS length; a Constrain rectangle is numbers only
declare const placement:Placement;
// @ts-expect-error a placement can hold a CSS coordinate, which numeric geometry rejects
const numeric:ConstrainRect=placement;
void numeric;

// symbolic references are expressions, never numbers: they do not go where a window's numbers go
const layout=createLayout({bounds:{width:100,height:100},objects:{a:{x:0,y:0,width:10,height:10}}});
const ref:ConstrainRect<Expression>=layout.refs.a;
// @ts-expect-error an expression rectangle is not a numeric rectangle
const asNumbers:WaRect=ref;
// @ts-expect-error nor the other way round
const asExpressions:ConstrainRect<Expression>=waRect;
void [asNumbers,asExpressions];

// handler inference: a subscriber's parameters are inferred from the manager, and a layout listener's from the layout
declare const wm:WindowManager;
wm.subscribe((state,events)=>{const count:number=events.length;const ids:string[]=Object.keys(state.windows);void [count,ids];});
layout.subscribe(values=>{const width:number=values.a.width;void width;});
layout.subscribe('a.width',value=>{const w:number|undefined=value;void w;});
// @ts-expect-error a subscriber takes a function
wm.subscribe(42);
// @ts-expect-error a listener's value is a number, not a string
layout.subscribe('a.width',(value:string)=>void value);
void createWindowManager;
