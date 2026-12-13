/// <reference lib="esnext.disposable" />
export interface Box {x:number;y:number;width:number;height:number}
export interface Expression {plus(value:Operand):Expression;negated():Expression;squared():Expression;sqrt():Expression;abs():Expression;times(value:Operand):Expression;minus(value:Operand):Expression;dividedBy(value:Operand):Expression}
export interface ObjectReference {readonly x:Expression;readonly y:Expression;readonly width:Expression;readonly height:Expression;readonly left:Expression;readonly top:Expression;readonly right:Expression;readonly bottom:Expression;readonly centerX:Expression;readonly centerY:Expression}
export type Target=string|Box|ObjectReference;
export type Strength='required'|'strong'|'medium'|'weak';
export interface Preference {name?:string;strength?:Strength;weight?:number}
declare const descriptor:unique symbol;
export interface Rule {readonly [descriptor]:true}
export type RuleGroup=Rule|readonly RuleGroup[];
export interface Handle {readonly ids:readonly string[]}
export interface ExpressionTree {op:string;args:(ExpressionTree|SerializedExpression)[]}
export interface SerializedExpression {tree?:ExpressionTree;constant:number;terms:Record<string,number>}
export interface StoredRule {name?:string;disabled?:boolean;id:string;type:'share'|'distribute'|'equal'|'atLeast'|'atMost';expressions:SerializedExpression[];strength:Strength;weight:number;total?:SerializedExpression;min?:number[];max?:number[]|null;ratio?:number[]}
export interface Snapshot {version:2;width:number;height:number;inset:number;minSize:number;nodes:Array<Box&{id:string}>;rules:StoredRule[]}
export type Result={ok:true;values:Record<string,Box>;handle?:Handle}|{ok:false;reason:'invalid'|'conflict';message:string;values:Record<string,Box>;draft?:Snapshot};
export type AddResult=Extract<Result,{ok:true}>&{handle:Handle}|Extract<Result,{ok:false}>;
export interface Gesture<P=Partial<Box>,R=Result> {[Symbol.dispose]():void;update(patch:P):R;commit():R;cancel():R}
export type PathGesture<S extends string,P,R>=string extends S?Gesture<number,R>|Gesture<P,R>:S extends `${string}.${string}`?Gesture<number,R>:Gesture<P,R>;
export interface InspectedRule extends StoredRule {residual:number|null;active:boolean;satisfied:boolean|null}
export interface Lifecycle<V,R,M> {
 readonly rules:StoredRule[];readonly canReset:boolean;readonly undoLabel:string|null;readonly redoLabel:string|null;
 inspect(target:string|Expression):{value:number;constraints:InspectedRule[]};
 rulesFor(target:string|Expression):InspectedRule[];
 variables(paths:readonly string[]):Expression[];
 has(handle:Handle|string):boolean;toggle(handle:Handle|string):R;clear():R;clearHistory():void;
 subscribe(listener:(values:V)=>void):()=>void;
 subscribe(target:string|Expression,listener:(value:number|undefined)=>void):()=>void;
 observe(listener:(values:V)=>void):Disposable;
 observe(target:string|Expression,listener:(value:number|undefined)=>void):Disposable;
 transaction(fn:(model:M)=>unknown,options?:{name?:string}):R;preview(fn:(model:M)=>unknown):R;
 enable(handle:Handle|string):R;disable(handle:Handle|string):R;reset():R;clone():M;
 explain(target:string|Expression):{requested:number|null;accepted:number;limitedBy:string[]};
}
export interface Layout extends Lifecycle<Record<string,Box>,Result,Layout> {
 readonly refs:Readonly<Record<string,ObjectReference>>;
 variable(path:string):Expression;value(target:Expression|number|string):number;
 object(target:Target):ObjectReference;
 readonly container:ObjectReference;readonly values:Record<string,Box>;readonly snapshot:Snapshot;readonly canUndo:boolean;readonly canRedo:boolean;
 add(...rules:RuleGroup[]):AddResult;remove(handle:Handle|string):Result;replace(handle:Handle|string,...rules:RuleGroup[]):AddResult;
 edit(target:Target,patch:Partial<Box>):Result;edit(target:Expression|string,value:number):Result;
 resize(bounds:{width?:number;height?:number}):Result;addObject(name:string,box:Box):Result;deleteObject(target:Target):Result;
 beginEdit(target:Expression):Gesture<number>;beginEdit<S extends string>(target:S):PathGesture<S,Partial<Box>,Result>;beginEdit(target:Box|ObjectReference):Gesture<Partial<Box>>;undo():Result;redo():Result;
}
export const createLayout:((options:{bounds:{width:number;height:number};objects:Record<string,Box>;inset?:number;minSize?:number})=>Layout) & {from:(snapshot:Snapshot)=>Layout};
export const share:(values:Inputs,options?:Preference)=>Rule;
export const distribute:(values:Inputs,options:{name?:string;total:Expression|number;min?:number|readonly number[];max?:number|readonly number[];ratio?:readonly number[];strength?:Exclude<Strength,'required'>;weight?:number})=>Rule;
export const equal:(a:Expression|number,b:Expression|number,options?:Preference)=>Rule;
export const atLeast:typeof equal;
export const atMost:typeof equal;

export type NumericValues = {[key:string]:number|NumericValues};
export type ScalarResult<T=NumericValues>={ok:true;values:T;handle?:Handle}|{ok:false;reason:'invalid'|'conflict'|'domain'|'unresolved';message:string;values:T};
export type ScalarAddResult<T=NumericValues>=Extract<ScalarResult<T>,{ok:true}>&{handle:Handle}|Extract<ScalarResult<T>,{ok:false}>;
export interface ScalarGesture<T=NumericValues> extends Gesture<number,ScalarResult<T>> {}
export type References<T> = T extends number ? Expression : {readonly [K in keyof T]-?:References<T[K]>};
export interface ScalarModel<T=NumericValues> extends Lifecycle<T,ScalarResult<T>,ScalarModel<T>>{
 readonly refs:References<T>;
 variable(path:string):Expression;value(target:string|Expression|number):number;
 readonly values:T;readonly snapshot:{version:1;kind:'scalars';solver?:'nonlinear';values:T;bounds:Record<string,{min?:number;max?:number}>;rules:StoredRule[]};readonly canUndo:boolean;readonly canRedo:boolean;
 add(...rules:RuleGroup[]):ScalarAddResult<T>;remove(handle:Handle|string):ScalarResult<T>;replace(handle:Handle|string,...rules:RuleGroup[]):ScalarAddResult<T>;
 edit(target:string|Expression,value:number):ScalarResult<T>;beginEdit(target:string|Expression):ScalarGesture<T>;undo():ScalarResult<T>;redo():ScalarResult<T>;
}
export interface ModelOptions {solver?:NonlinearSolver;bounds?:Record<string,{min?:number;max?:number}>}
export const createModel:(<T extends NumericValues>(options:ModelOptions&{values:T})=>ScalarModel<T>) & {from:<T extends NumericValues>(snapshot:ScalarModel<T>['snapshot'],options?:{solver?:NonlinearSolver})=>ScalarModel<T>};
export const constrain:(<T extends NumericValues>(values:T,options?:ModelOptions)=>ScalarModel<T>) & {from:typeof createModel.from};
export const sum:(values:ReadonlyArray<Expression|number>)=>Expression;
export interface OKLCH {lightness:number;chroma:number;hue:number;alpha?:number}
export interface ColorReference {readonly lightness:Expression;readonly chroma:Expression;readonly hue:Expression;readonly alpha:Expression}
export type PaletteValues=Record<string,Required<OKLCH>>;
export type ColorTarget=string|OKLCH|ColorReference;
export interface Palette extends Omit<ScalarModel<PaletteValues>,'edit'|'beginEdit'|'snapshot'|keyof Lifecycle<unknown,unknown,unknown>>, Lifecycle<PaletteValues,ScalarResult<PaletteValues>,Palette>{
 readonly snapshot:Omit<ScalarModel<PaletteValues>['snapshot'],'kind'>&{kind:'palette';gamut:'srgb'|'css'};
 edit(target:string|Expression,value:number):ScalarResult<PaletteValues>;
 edit(target:ColorTarget,patch:Partial<OKLCH>):ScalarResult<PaletteValues>;
 beginEdit(target:Expression):ScalarGesture<PaletteValues>;
 beginEdit<S extends string>(target:S):PathGesture<S,Partial<OKLCH>,ScalarResult<PaletteValues>>;
 beginEdit(target:OKLCH|ColorReference):Gesture<Partial<OKLCH>,ScalarResult<PaletteValues>>;
 color(target:string|OKLCH|ColorReference):ColorReference;
 css(target:string|OKLCH|ColorReference):string;
 readonly gamut:'srgb'|'css';
}
export const createPalette:((options:{colors:Record<string,OKLCH>;gamut?:'srgb'|'css'})=>Palette) & {from:(snapshot:Palette['snapshot'])=>Palette};

declare const backend:unique symbol;
export interface NonlinearSolver {readonly kind:'nonlinear';readonly [backend]:true}
type Operand=Expression|number;
type Inputs=readonly Operand[];
export const average:(values:Inputs)=>Expression;
export const product:typeof average;
export const min:typeof average;
export const max:typeof average;
export const hypot:typeof average;
export const clamp:(value:Operand,lo:Operand,hi:Operand)=>Expression;
export const weightedSum:(values:Inputs,weights:readonly number[])=>Expression;
export const weightedAverage:typeof weightedSum;
export const lerp:(a:Operand,b:Operand,t:number)=>Expression;
export const between:(value:Operand,lo:Operand,hi:Operand,options?:Preference)=>Rule[];
export const within:(a:Operand,b:Operand,tolerance:number,options?:Preference)=>Rule[];
export const ordered:(values:Inputs,options?:Preference&{gap?:number})=>Rule[];
export const spaced:(values:Inputs,gap:Operand,options?:Preference)=>Rule[];
export const evenlySpaced:(values:Inputs,options?:Preference)=>Rule;
export const proportional:(values:Inputs,ratios:readonly number[],options?:Preference)=>Rule[];
export const mirror:(a:Operand,b:Operand,center:Operand,options?:Preference)=>Rule;
export const total:(values:Inputs,amount:Operand,options?:Preference)=>Rule;
export type SoftPreference=Omit<Preference,'strength'>&{strength?:Exclude<Strength,'required'>};
export const prefer:{
 <T extends RuleGroup>(rule:T,options?:SoftPreference):T extends Rule?Rule:Rule[];
 (first:RuleGroup,second:RuleGroup,...rest:RuleGroup[]|[...RuleGroup[],SoftPreference|undefined]):Rule[];
 <T extends RuleGroup[]>(...rules:T extends []?never:T):Rule|Rule[];
 <T extends RuleGroup[]>(...args:T extends []?never:[...T,SoftPreference]):Rule|Rule[];
};
type Project<T,P extends string>=P extends keyof T?T[P]:P extends `${infer K}.${infer Rest}`?K extends keyof T?Project<T[K],Rest>:never:never;
export const select:<T,P extends string>(items:readonly T[],path:P)=>Project<T,P>[];
