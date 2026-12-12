export interface Span { offset: number; line: number; column: number }
export interface Diagnostic { code: string; message: string; span: Span; related?: string[] }
export type GeometryProperty = 'inline-start' | 'block-start' | 'inline-size' | 'block-size';
export interface Rect { inline_start: number; block_start: number; inline_size: number; block_size: number }
export interface Layout {
  selector: string;
  mode: 'flow' | 'positioned';
  bindings: Record<string, { selector: string; span: Span; kind?: 'one' | 'all' | 'optional' | 'variable' | 'input' | 'virtual'; value_type?: 'length' | 'signed_length' | 'number' | 'rect' }>;
  constraints: unknown[];
  blocks?: Array<{ kind: string; aliases: string[]; collections: string[]; name: string; enabled: boolean; constraints: unknown[]; access: unknown[]; span: Span }>;
  access?: Array<{ binding: string; property: GeometryProperty | 'inline-end' | 'block-end' | 'center-inline' | 'center-block'; output: boolean; css_variable?: string; span: Span }>;
  min_width?: number;
  span: Span;
}
export interface Program { version: 1 | 2 | 3 | 4; css: string; layouts: Layout[] }
export interface Solution {
  values: Record<string, {value: number; value_type: 'length' | 'signed_length' | 'number'}>;
  outputs: Array<{ binding: string; property: GeometryProperty; output: boolean; css_variable?: string; span: Span }>;
  constraints: Array<{ id: string; lhs: unknown; rhs: unknown; relation: string; strength: string; weight: number; span: Span }>;
  boxes: Record<string, Rect>;
  owned: Record<string, GeometryProperty[]>;
  violations: Array<{ constraint_id: string; strength: 'strong' | 'medium' | 'weak'; error: number; span: Span }>;
}
export interface Options {
  inputs?: Record<string, number> | ((root: HTMLElement, layout: Layout) => Record<string, number>);
  css?: boolean;
  nonce?: string;
  document?: Document;
  maxPasses?: number;
  signal?: AbortSignal;
  onDiagnostic?: (diagnostic: Diagnostic, root?: Element) => void;
  onLayout?: (solution: Solution, root: Element) => void;
}
export interface Controller {
  readonly root: HTMLElement;
  readonly layout: Layout;
  readonly ready: Promise<void>;
  readonly active: boolean;
  readonly lastSolution: Solution | null;
  readonly lastDiagnostic: Diagnostic | null;
  readonly inputs: Record<string, number>;
  setInputs(values: Record<string, number>): void;
  refresh(): void;
  setGroup(name: string, enabled: boolean): void;
  /** Run synchronous mutations before the next frame solve. */
  batch<T>(callback: () => T): T;
  inspect(): { inputs: Record<string, number>; virtuals: Record<string, Rect | null>; values: Solution['values']; active: boolean; groups: Record<string, boolean>; bindings: string[]; outputs: Array<{ binding: string; property: string; value: number; target: string }>; constraints: Solution['constraints']; violations: Solution['violations']; diagnostic: Diagnostic | null };
  dispose(): void;
}
export interface Registration {
  (): void;
  readonly ready: Promise<void>;
  readonly controllers: Controller[];
  refresh(): void;
}
export class LayoutError extends Error {
  readonly diagnostic: Diagnostic;
  readonly code: string;
  readonly span: Span;
  constructor(diagnostic: Diagnostic);
}
export const configure: (options?: { wasmUrl?: string | URL; moduleLoader?: () => Promise<unknown> }) => void;
export const compile: (source: string) => Promise<Program>;
export const mount: (root: HTMLElement, layout: Layout, options?: Options) => Promise<Controller>;
export const register: (program: Program, options?: Options) => Registration;
export const compileAndRegister: (source: string, options?: Options) => Promise<Registration>;

export interface Connection { readonly state: 'waiting' | 'connected' | 'stale' | 'disposed'; dispose(): void }
export const connect: (options: {from: Controller; output: string; to: Controller; input: string}) => Connection;
