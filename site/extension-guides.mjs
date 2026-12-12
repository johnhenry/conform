/** Explanations describe the shipped presets and the adapters' actual limits.
 * @example renderGuide(document.querySelector('#family-guide'), 'packing');
 */
const guides = {
  packing: {
    title: 'Can these rectangles fit without overlapping?',
    scenario: 'Imagine arranging fixed-size cards on a canvas. You know each card’s size and the canvas boundary, but have not decided which card goes beside or below another.',
    preset: 'Five rectangles must fit inside 480 × 300 pixels with at least 8 pixels between every pair. Their orientation is fixed: this search does not rotate them.',
    fields: [
      ['width / height', 'The container dimensions, in pixels.'],
      ['items', 'Unique application IDs and fixed pixel sizes. “A” is an identifier in this model, not a DOM ID or CSS selector.'],
      ['gap', 'Minimum horizontal or vertical separation between rectangles. No outer padding is added.'],
      ['budget', 'Maximum candidate positions tested. This search budget is separate from the worker’s elapsed-time limit.'],
    ],
    algorithm: 'The search sorts rectangles by area, tries positions formed by existing rectangle edges, and backtracks when a placement blocks later items. Each successful candidate must pass independent containment and overlap checks.',
    result: 'Each rectangle gets x/y coordinates measured from the container’s top-left. Feasible means this arrangement works. Unknown means the limited search found no arrangement; it does not prove that no arrangement exists. Infeasible is used only for simple proofs such as an item wider than the container or excessive total area.',
    css: 'Use Grid or Flexbox for ordinary rows and grids. This extension is useful when choosing an irregular arrangement is itself the problem. Absolute positioning can display the answer, but the search is a separate step.',
    experiment: 'Change width from 480 to 360 and run again. The arrangement may change. Then lower budget to 1 to see an unknown result rather than a false impossibility claim.',
    difficult: '“Try a difficult case” sets the container width to 100. The 180-pixel-wide item cannot fit without rotation, so this preset is provably infeasible.',
  },
  diagram: {
    title: 'Where should connected nodes go—and how should edges reach them?',
    scenario: 'Imagine a workflow editor. Nodes represent stages and edges represent connections. You want the structure to read clearly without hand-positioning every stage and connector.',
    preset: 'Six stages form an input → parse → validate → solve → render workflow, with a report branch. ELK assigns positions and returns right-angle connector routes.',
    fields: [
      ['nodes', 'Unique IDs and measured or application-supplied width/height in pixels.'],
      ['edges', 'A unique edge ID plus source and target node IDs. These are model references, not selectors.'],
      ['direction', 'RIGHT, LEFT, UP, or DOWN: the main flow direction.'],
    ],
    algorithm: 'ELK’s layered layout arranges nodes into a directional graph drawing and computes orthogonal routes. The adapter exposes flat graphs; ports and compound graphs are not exposed here.',
    result: 'graph.children contains positioned nodes. graph.edges[].sections contains route start/end points and optional bend points. The blue lines draw those returned sections. Feasible means a drawing was returned and accepted, not that it is the globally most readable drawing.',
    css: 'Use CSS for node appearance and surrounding controls. A fixed diagram can be hand-authored. This engine becomes useful when connections or node counts change and the drawing needs to reorganize automatically.',
    experiment: 'Change direction from RIGHT to DOWN. Then add an edge with a new ID from Parse to Report and run again. Watch both node placement and connector bends.',
    difficult: '“Try a difficult case” points an edge at a missing node. That is an invalid model, not an impossible graph-layout problem.',
  },
  quadratic: {
    title: 'How should a limited budget be shared when everyone has a preference?',
    scenario: 'Imagine three panels that prefer different widths, but must share a fixed total. You want large deviations to become progressively more expensive, and some preferences to matter more than others.',
    preset: 'Three values prefer 180, 150, and 100. Their sum must be 360, and each must be at least 40. The middle preference has weight 2. The solution is approximately 152, 136, and 72: the middle value moves less.',
    fields: [
      ['variables', 'How many unknown values are being solved. Array indices identify them.'],
      ['targets', 'Each row contributes weight × (dot(coefficients, values) − target)² to the objective. [1, 0, 0] selects the first value.'],
      ['constraints', 'With equality: true, dot(coefficients, values) must equal bound. Otherwise it must be ≤ bound. [-1, 0, 0] with bound -40 means the first value is ≥ 40.'],
      ['weight', 'A positive multiplier on squared error. This is not a affine strong/medium/weak priority tier.'],
    ],
    algorithm: 'Clarabel solves a convex quadratic model compiled from the weighted squared residuals. The adapter independently checks the returned linear-constraint residuals before accepting the result.',
    result: 'values contains the answer; objective is the total weighted squared error; maxViolation measures the worst hard-constraint error. Optimal is a numerical solver result within tolerances, not exact arithmetic. Bars show magnitude; negative values extend left of the shared zero axis. Zero gets a thin visible mark.',
    css: 'Flexbox is usually enough for ordinary proportional panel widths. Use this model when you explicitly need a squared-error objective together with shared affine constraints. This preset demonstrates that objective, not proof that three panels always need a solver.',
    experiment: 'Change the middle target’s weight from 2 to 10. It should stay closer to 150 while the other values absorb more of the shortfall. Change the sum bound from 360 to 430 to make every original target attainable.',
    difficult: '“Try a difficult case” requires the same sum to equal both 360 and 100. Those hard equalities contradict each other, so the model is infeasible.',
  },
  nonlinear: {
    title: 'Can points satisfy lengths and an angle at the same time?',
    scenario: 'Imagine a geometric sketch with one anchored point and two movable points. You specify relationships between them rather than their final coordinates.',
    preset: 'Point 0 is fixed at the origin. Point 1 must be 4 units away, point 2 must be 3 units away, and the signed angle from ray 0→1 to ray 0→2 must be π/2 radians (90°). Many rotations satisfy these relationships.',
    fields: [
      ['points', 'Initial x/y coordinates, a fixed flag, and finite min/max coordinate bounds. Indices identify points.'],
      ['distances', 'Point indices a/b and the desired length in model units.'],
      ['angles', 'Ray endpoints a/b, a vertex index, and a signed angle in radians.'],
      ['iterations / tolerance', 'The local iteration limit and maximum accepted residual. One tolerance applies to both distance units and radians.'],
    ],
    algorithm: 'The local fitter estimates gradients, takes a step that reduces squared residuals, and clamps movable points to their bounds. It starts from your supplied coordinates. It can get stuck at a local stationary point; it is not a general nonlinear optimizer.',
    result: 'points contains final coordinates; maxResidual is the largest distance or angular error. Feasible means all tested residuals meet tolerance. Unknown means this attempt did not establish a valid fit. The preview maps one model unit to 30 pixels, flips y upward, and adds an offset so points are visible. Blue lines show distance relationships.',
    css: 'CSS can place a known triangle, rotate elements, and evaluate authored formulas. The additional problem here is finding coordinates that simultaneously satisfy changing geometric relationships from an initial guess.',
    experiment: 'Change radians from 1.5707963267948966 to 1.0471975511965976 (60°). Then change the initial coordinates while keeping the same constraints. Different valid orientations are possible.',
    difficult: '“Try a difficult case” requests a distance of 100 while the movable point stays within ±10 on each axis. This fitter still returns unknown: it does not implement a general infeasibility proof.',
  },
  physics: {
    title: 'Where do bodies end up after gravity, collisions, and an impulse?',
    scenario: 'Imagine dropping a stack of boxes onto a floor while another box receives a sideways push. Their positions come from motion and contact response rather than static layout constraints.',
    preset: 'Rapier advances six movable boxes and a fixed floor through 180 steps of 1/60 second: three simulated seconds. One box receives a horizontal impulse at the start. Run shows the final snapshot. Play records the trajectory and lets you pause, restart, or scrub through simulated time.',
    fields: [
      ['bodies', 'Unique IDs, center positions in meters, full width/height, and whether each body is fixed. The adapter exposes rectangles.'],
      ['gravity', 'Acceleration vector. Negative y points downward in this model because physical y points upward.'],
      ['velocity / impulse / force', 'Optional initial velocity, a one-time impulse, and a force applied throughout the run. These have different effects.'],
      ['steps / dt', 'Number of simulation steps and seconds per step. Their product is simulated duration, not wall-clock runtime. Every run starts from the submitted initial state.'],
    ],
    algorithm: 'Rapier performs fixed-step rigid-body simulation with contacts. It computes positions, rotations, and velocities. The adapter frees the simulation world after returning the result. Playback uses a bounded recording of that same run; it does not rerun the solver for each displayed frame.',
    result: 'Simulated means those steps completed; it does not mean the bodies are fully settled or satisfy exact UI constraints. bodies contains center positions, angle in radians, and velocity. The preview uses 35 pixels per meter, flips y to screen coordinates, and converts centers to top-left coordinates.',
    css: 'CSS animations can play a prescribed motion. A physics engine is useful when motion must respond to forces and contacts. Use normal CSS layout for a static panel or card arrangement; simulated settling is not an exact packing algorithm.',
    experiment: 'Change steps from 180 to 30 to inspect the state after half a second. Then increase the moving box’s impulse.x from 2 to 5. These are fresh simulations from the same starting scene.',
    difficult: '“Try a difficult case” sets dt to 1 second, above this adapter’s 1/30-second limit. The model is rejected before simulation; this is not a collision failure.',
  },
};

export const renderGuide = (host, family) => {
  const guide=guides[family];
  const document=host.ownerDocument;
  host.replaceChildren();
  host.dataset.family=family;
  const add=(parent,tag,text)=>{const node=document.createElement(tag);node.textContent=text;parent.append(node);return node;};
  add(host,'h3',guide.title);
  add(host,'p',guide.scenario);
  const preset=add(host,'p',guide.preset);preset.className='guide-preset';
  const details=add(host,'details','');
  add(details,'summary','Understand this model and try a change');
  add(details,'h4','Read the inputs');
  const fields=add(details,'dl','');
  for(const [name,description]of guide.fields){add(fields,'dt',name);add(fields,'dd',description);}
  for(const [key,title]of [['algorithm','What the engine does'],['result','How to read the result'],['css','When CSS is enough'],['experiment','Try this change'],['difficult','What the difficult-case button does']]){add(details,'h4',title);add(details,'p',guide[key]);}
};
