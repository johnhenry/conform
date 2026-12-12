import { createRunner } from './index.mjs';
/** Optional ELK layered graph placement with orthogonal routes.
 * @example using runner = createDiagramRunner();
 * const result = await runner.run({ nodes, edges, direction: 'RIGHT' });
 */
export const createDiagramRunner = () => createRunner(() => new Worker(new URL('./diagram.worker.mjs', import.meta.url), { type: 'module' }));
