import type { Outcome, Runner } from './index.mjs';
export interface DiagramModel { direction?: 'RIGHT' | 'LEFT' | 'UP' | 'DOWN'; nodes: { id: string; width: number; height: number }[]; edges: { id: string; source: string; target: string }[] }
interface Point { x: number; y: number }
export interface DiagramOutcome extends Outcome { graph?: { width: number; height: number; children: (Point & { id: string; width: number; height: number })[]; edges: { id: string; sections?: { startPoint: Point; endPoint: Point; bendPoints?: Point[] }[] }[] } }
export declare const createDiagramRunner: () => Runner<DiagramModel, DiagramOutcome>;
