// @johnhenry/constrain/ecmanim: an optional adapter for measured 2D compositions.
// Structural only: nothing here imports ecmanim, and the core never imports this file.
export {createScene,applyPlan,toContainerRect,fromContainerRect} from './ecmanim-scene.mjs';
export {equalGaps,distributeCenters} from './ecmanim-rules.mjs';
export {placeAround,checkPlacements,createPlacementSolver} from './ecmanim-placement.mjs';
export {createLabelPlacer,createLabelSolver,createTopLeftSolver} from './ecmanim-labels.mjs';
export {createComposition} from './ecmanim-repairs.mjs';
export {createVariantSelector,createVariantScene,readMetrics} from './ecmanim-variants.mjs';
export {createBinding} from './ecmanim-binding.mjs';
export {createTrack,createTimeline,easings} from './ecmanim-timeline.mjs';
export {planLabelMotion,measureMotion,checkClearance,motionPaths} from './ecmanim-motion.mjs';
export {bakePlacements,checkBake,migrateBake,createBakedTrack,mergeBakes,editBake,unbake,rebake,compareBake,createBakeStore,bakeBinding,restoreBinding} from './ecmanim-bake.mjs';
