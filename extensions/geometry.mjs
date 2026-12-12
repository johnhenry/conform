import { createRunner } from './index.mjs';
/** Optional packing, quadratic and nonlinear models.
 * @example using runner = createGeometryRunner();
 * const result = await runner.run(model);
 */
export const createGeometryRunner = () => createRunner(() => new Worker(new URL('./geometry.worker.mjs', import.meta.url), { type: 'module' }));
