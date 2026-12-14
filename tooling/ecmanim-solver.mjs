// The solver ecmanim's comparison example plugs into its top-left slot:
//   ECMANIM_CONSTRAIN_SOLVER=/abs/path/to/constrain/tooling/ecmanim-solver.mjs:solve node examples/measure-compare/run.ts
// It is the real `createTopLeftSolver`, nothing else.
import {createTopLeftSolver} from '../extensions/ecmanim.mjs';
export const solve=createTopLeftSolver();
export default solve;
