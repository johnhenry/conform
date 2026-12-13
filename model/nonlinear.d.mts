import type {NonlinearSolver} from './index.mjs';
/** Use up to 40 local linearizations on at most 32 scalar variables. Initial values affect the selected branch. No global optimum guarantee.
 * @example createModel({values:{x:2,y:4},solver:nonlinear()})
 */
export const nonlinear:()=>NonlinearSolver;
