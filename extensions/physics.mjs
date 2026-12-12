import { createRunner } from './index.mjs';
/** Run a bounded fixed-step Rapier simulation. Coordinates are meters, y points upward.
 * @example using runner = createPhysicsRunner();
 * const result = await runner.run({ bodies, gravity: { x: 0, y: -9.81 }, steps: 120, dt: 1/60 });
 */
export const createPhysicsRunner = () => createRunner(() => new Worker(new URL('./physics.worker.mjs', import.meta.url), { type: 'module' }));
