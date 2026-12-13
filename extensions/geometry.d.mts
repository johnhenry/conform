import type { Outcome, Runner } from './index.mjs';
export interface PackingModel { kind: 'packing'; width: number; height: number; gap: number; budget: number; items: { id: string; width: number; height: number }[] }
export interface QuadraticModel { kind: 'quadratic'; variables: number; targets: { coefficients: number[]; target: number; weight: number }[]; constraints: { coefficients: number[]; bound: number; equality: boolean }[] }
export interface NonlinearModel { kind: 'nonlinear'; points: { x: number; y: number; fixed: boolean; min: [number, number]; max: [number, number] }[]; distances: { a: number; b: number; length: number }[]; angles: { a: number; vertex: number; b: number; radians: number }[]; iterations: number; tolerance: number }
export interface GeometryOutcome extends Outcome { placements?: { id: string; x: number; y: number; width: number; height: number }[]; nodes?: number; values?: number[]; objective?: number; maxViolation?: number; points?: { x: number; y: number }[]; maxResidual?: number; iterations?: number }
/** Create an on-demand worker runner for packing, quadratic, or nonlinear models.
 * @example using runner = createGeometryRunner();
 */
export declare const createGeometryRunner: () => Runner<PackingModel | QuadraticModel | NonlinearModel, GeometryOutcome>;
