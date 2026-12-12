/// <reference lib="esnext.disposable" />
export type Status = 'optimal' | 'feasible' | 'infeasible' | 'unknown' | 'invalid-model' | 'simulated' | 'cancelled' | 'error';
export interface Outcome { status: Status; revision: number; elapsedMs: number; message?: string }
export interface RunOptions { revision?: number; signal?: AbortSignal; timeoutMs?: number }
export interface Runner<Model = unknown, Result extends Outcome = Outcome> {
  run(model: Model, options?: RunOptions): Promise<Result>;
  cancel(): void;
  dispose(): void;
  [Symbol.dispose](): void;
}
export declare const createRunner: (factory: () => Worker) => Runner;
