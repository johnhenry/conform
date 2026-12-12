export interface Expression {plus(value:Expression|number):Expression;times(scalar:number):Expression}
declare const tag:unique symbol;
export interface Constraint {readonly [tag]:true}
export interface Preference {strength?:'required'|'strong'|'medium'|'weak';weight?:number}
export const variable:(name:string)=>Expression;
export const equal:(a:Expression|number,b:Expression|number,options?:Preference)=>Constraint;
export const atLeast:typeof equal;
export const atMost:typeof equal;
export const solveAffine:(constraints:Constraint[],options?:AffineOptions)=>Promise<AffineResult>;
export type AffineBackend='javascript';
export interface AffineOptions {backend?:AffineBackend}
export const DEFAULT_AFFINE_BACKEND:'javascript';
export type AffineResult={ok:true;values:Record<string,number>;source:string;backend:AffineBackend}|{ok:false;reason:'invalid'|'conflict'|'error';message:string;values:Record<string,number>;backend?:AffineBackend};
export interface AffineSession {readonly values:Record<string,number>;readonly backend:AffineBackend;replace(constraints:Constraint[]):Promise<AffineResult>;dispose():void}
export const createAffineSession:(options?:AffineOptions)=>AffineSession;
