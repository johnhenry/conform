import type { Outcome, Runner } from './index.mjs';
import type { Point } from '../model/index.mjs';
export interface DiagramModel { direction?: 'RIGHT' | 'LEFT' | 'UP' | 'DOWN'; nodes: { id: string; width: number; height: number }[]; edges: { id: string; source: string; target: string }[] }
export interface DiagramOutcome extends Outcome { graph?: { width: number; height: number; children: (Point & { id: string; width: number; height: number })[]; edges: { id: string; sections?: { startPoint: Point; endPoint: Point; bendPoints?: Point[] }[] }[] } }
/** Create an on-demand worker runner for ELK node/edge models.
 * @example using runner = createDiagramRunner();
 */
export declare const createDiagramRunner: () => Runner<DiagramModel, DiagramOutcome>;
