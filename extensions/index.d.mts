/// <reference lib="esnext.disposable" />
export type Status = 'optimal' | 'feasible' | 'infeasible' | 'unknown' | 'invalid-model' | 'simulated' | 'cancelled' | 'error';
export interface Outcome { status: Status; revision: number; elapsedMs: number; message?: string }
export interface RunOptions { revision?: number; signal?: AbortSignal; timeoutMs?: number }
export interface Runner<Model = unknown, Response extends Outcome = Outcome> {
  /** Start a worker. A new request cancels the previous one on this runner. */
  run(model: Model, options?: RunOptions): Promise<Response>;
  /** Stop pending work while keeping the runner reusable. */
  cancel(): void;
  /** Cancel work and permanently close the runner. */
  dispose(): void;
  [Symbol.dispose](): void;
}
/** Build a cancellable latest-request-wins adapter for a custom worker. Built-in engine factories use this same lifecycle. */
export declare const createRunner: (factory: () => Worker) => Runner;
