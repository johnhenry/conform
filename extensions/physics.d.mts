import type { Outcome, Runner } from './index.mjs';
interface Vector { x: number; y: number }
export interface Body extends Vector { id: string; width: number; height: number; fixed: boolean; velocity?: Vector; impulse?: Vector; force?: Vector }
export interface PhysicsModel { gravity: Vector; steps: number; dt: number; bodies: Body[]; record?: boolean }
export interface PhysicsFrame { step: number; seconds: number; bodies: (Body & { angle: number; velocity: Vector })[] }
export interface PhysicsOutcome extends Outcome { frames?: PhysicsFrame[]; seconds?: number; bodies?: (Body & { angle: number; velocity: Vector })[] }
export declare const createPhysicsRunner: () => Runner<PhysicsModel, PhysicsOutcome>;
