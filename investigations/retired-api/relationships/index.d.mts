export interface Box { x:number; y:number; width:number; height:number }
export type ObjectTarget = string | Box;
export interface Rule { readonly type:'align-x'|'align-y'|'equal-width'|'equal-height'|'right-of'|'pin-x'; readonly from:ObjectTarget; readonly to?:ObjectTarget; readonly amount:number }
export type StoredRule = Omit<Rule,'from'|'to'> & {readonly from:string;readonly to?:string;id:string};
export interface Handle {readonly ids:readonly string[]}
export type Result<T=Record<string,Box>> = {ok:true;values:T;handle?:Handle}|{ok:false;reason:'invalid'|'conflict';message:string;values:T;conflicts?:StoredRule[]};
export type AddResult = {ok:true;values:Record<string,Box>;handle:Handle}|Extract<Result,{ok:false}>;
export type Edit = {x?:number;y?:number;width?:never;height?:never}|{width?:number;height?:number;x?:never;y?:never};
export interface Layout {
 readonly values:Record<string,Box>; readonly snapshot:{version:1;width:number;height:number;nodes:Array<Box & {id:string}>;rules:StoredRule[]};
 readonly canUndo:boolean; readonly canRedo:boolean;
 add(...rules:Rule[]):AddResult; remove(handle:Handle|string):Result; edit(id:ObjectTarget,patch:Edit):Result;
 resize(bounds:{width?:number;height?:number}):Result; addObject(id:string,box:Box):Result;deleteObject(id:ObjectTarget):Result;
 undo():Result;redo():Result;
 beginEdit(id:ObjectTarget):{update(patch:Edit):Result;commit():Result;cancel():Result};
}
export const createLayout:(options:{bounds:{width:number;height:number};objects:Record<string,Box>;priority?:ObjectTarget[]})=>Layout;
export const rightOf:(object:ObjectTarget,anchor:ObjectTarget,options?:{gap?:number})=>Rule;
export const alignTop:(a:ObjectTarget,b:ObjectTarget)=>Rule;
export const alignLeft:(a:ObjectTarget,b:ObjectTarget)=>Rule;
export const equalWidth:(a:ObjectTarget,b:ObjectTarget)=>Rule;
export const equalHeight:(a:ObjectTarget,b:ObjectTarget)=>Rule;
export const pinX:(object:ObjectTarget,x:number)=>Rule;
export interface WidthLayout {readonly configuration:{total:number;min:number[];preferredRatio:number[]};readonly values:Record<string,number>;readonly canUndo:boolean;readonly canRedo:boolean;edit(id:string,width:number):Result<Record<string,number>>;configure(options:{total?:number;min?:number[];preferredRatio?:number[]}):Result<Record<string,number>>;undo():Result<Record<string,number>>;redo():Result<Record<string,number>>}
export const shareWidth:(objects:[string,string,string],options:{total:number;min?:number[];preferredRatio?:number[]})=>WidthLayout;
