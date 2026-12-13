# Specialized solvers

Run each example independently in a browser module with a worker-aware bundler. Follow [setup](packaging.md) first. The geometry worker needs `npm run build:extensions` in a source checkout. Diagram and physics require `elkjs` and `@dimforge/rapier2d-compat` respectively. These imports are optional for ordinary models.

All responses include [status, revision, elapsed time and optional message](runners.md#contract). Fields below describe successful results. Check the status and validate returned data against the request before rendering. Inputs are plain data. Numbers are finite. Geometry inputs have magnitude at most 1,000,000. Array indices and counts are integers. Fields marked `?` are optional.

## Packing

Place axis-aligned rectangles in a container with a minimum gap. Useful for a sheet of labels. Bounded corner search tries candidate positions without rotation. It seeks any fit.

```js
import { createGeometryRunner } from '@johnhenry/constrain/extensions/geometry';
const runner = createGeometryRunner();
try {
  const result = await runner.run({
    kind: 'packing', width: 100, height: 50, gap: 4, budget: 1000,
    items: [{ id: 'a', width: 40, height: 40 }, { id: 'b', width: 50, height: 40 }]
  });
  if (result.status === 'feasible') console.table(result.placements);
  else console.warn(result.status, result.message);
} finally { runner.dispose(); }
```

- Input requires positive `width` and `height`, nonnegative `gap`, a candidate `budget` of 1–1,000,000 and 1–20 `items` with unique nonempty string IDs and positive dimensions.
- Output includes `placements: {id,x,y,width,height}[]` with top-left coordinates and `nodes` tried. Match by ID. A single oversized item or excessive combined area yields `infeasible`. Search exhaustion yields `unknown` even when a fit might exist. Increase the candidate budget separately from the worker timeout.

## Diagram routing

Lay out a dependency graph with ELK's layered algorithm and orthogonal connectors. Routes can cross. The method does not guarantee a global readability optimum.

```js
import { createDiagramRunner } from '@johnhenry/constrain/extensions/diagram';
const runner = createDiagramRunner();
try {
  const result = await runner.run({
    direction: 'RIGHT',
    nodes: [{ id: 'a', width: 80, height: 40 }, { id: 'b', width: 80, height: 40 }],
    edges: [{ id: 'flow', source: 'a', target: 'b' }]
  });
  if (result.status === 'feasible') console.log(result.graph);
  else console.warn(result.status, result.message);
} finally { runner.dispose(); }
```

- `direction?` defaults to `RIGHT` and also accepts `LEFT`, `UP` or `DOWN`. Supply 1–200 nodes with positive dimensions up to 10,000 and 0–500 edges referencing existing node IDs. IDs must be nonempty strings unique across both lists. `__constrain_graph_root__` is reserved. Bad endpoints yield `invalid-model`.
- `graph` has `width`, `height`, `children: {id,x,y,width,height}[]` and `edges: {id,sections?}[]`. Each section has `startPoint`, optional `bendPoints[]` and `endPoint`, each point shaped `{x,y}`. Draw these in order. Handle missing sections explicitly.

## Quadratic preferences

Fit two desired sizes into a fixed budget. Clarabel minimizes Σ weight × (coefficients · values − target)². The larger weight makes a deviation more expensive. Equalities and upper bounds are hard constraints.

```js
import { createGeometryRunner } from '@johnhenry/constrain/extensions/geometry';
const runner = createGeometryRunner();
try {
  const result = await runner.run({
    kind: 'quadratic', variables: 2,
    targets: [
      { coefficients: [1, 0], target: 180, weight: 1 },
      { coefficients: [0, 1], target: 120, weight: 2 }
    ],
    constraints: [{ coefficients: [1, 1], bound: 240, equality: true }]
  });
  if (['optimal', 'feasible'].includes(result.status)) console.log(result.values); // ≈ [140, 100]
  else console.warn(result.status, result.message);
} finally { runner.dispose(); }
```

- `variables` is 1–64. Supply 1–256 targets with positive weights and 0–256 constraints. Every coefficient array has one number per variable. `equality: false` means dot product ≤ bound. Negate both sides for ≥. Add nonnegativity explicitly if required.
- `values: number[]` follows variable order. `objective` is the weighted error and `maxViolation` measures the largest hard constraint violation. Successful candidates must have finite values and violation ≤ 0.00001. A near solution can be `feasible`. Primal infeasibility yields `infeasible`. Other inconclusive runs yield `unknown`.

## Nonlinear geometry

Fit a linkage to distances and signed angles. The geometry worker minimizes residuals locally with bounded point coordinates. For scalar equations during editing see [nonlinear expressions](expressions.md#nonlinear-edits).

```js
import { createGeometryRunner } from '@johnhenry/constrain/extensions/geometry';
const runner = createGeometryRunner();
try {
  const result = await runner.run({
    kind: 'nonlinear',
    points: [
      { x: 0, y: 0, fixed: true, min: [0,0], max: [0,0] },
      { x: 3, y: 1, fixed: false, min: [-10,-10], max: [10,10] },
      { x: 1, y: 3, fixed: false, min: [-10,-10], max: [10,10] }
    ],
    distances: [{ a: 0, b: 1, length: 4 }, { a: 0, b: 2, length: 3 }],
    angles: [{ a: 1, vertex: 0, b: 2, radians: Math.PI / 2 }],
    iterations: 10000, tolerance: 0.001
  });
  if (result.status === 'feasible') console.table(result.points);
  else console.warn(result.status, result.maxResidual, result.message);
} finally { runner.dispose(); }
```

- Supply 1–32 initial points within inclusive `min` and `max` coordinate pairs. Fixed points remain stationary. Include both relation arrays with 1–128 relations combined. Each relation uses distinct zero-based point indices. Lengths are positive. Measure the signed angle from vertex→a to vertex→b in radians.
- Allow 1–10,000 iterations and 0 < tolerance ≤ 0.1. The same tolerance applies to distance and wrapped angle residuals. Scale coordinates accordingly.
- `points: {x,y}[]` follows input order. `iterations` counts work and `maxResidual` is the largest absolute error. Undefined angles or missed tolerance give `unknown`. Try a better seed. Candidate coordinates on failure are diagnostic only.

## Physics

Simulate rectangular rigid bodies with Rapier. Use fixed timesteps for a playback preview. Contacts have numerical tolerances and a final snapshot may still be moving.

```js
import { createPhysicsRunner } from '@johnhenry/constrain/extensions/physics';
const runner = createPhysicsRunner();
try {
  const result = await runner.run({
    gravity: { x: 0, y: -9.81 }, steps: 120, dt: 1 / 60, record: true,
    bodies: [
      { id: 'floor', x: 0, y: 0, width: 12, height: 1, fixed: true },
      { id: 'box', x: 0, y: 4, width: 1, height: 1, fixed: false }
    ]
  });
  if (result.status === 'simulated') console.log(result.seconds, result.frames);
  else console.warn(result.status, result.message);
} finally { runner.dispose(); }
```

- `gravity` is a vector. Use 1–3,600 steps and 0 < `dt` ≤ 1/30 seconds. `record?` defaults to false. Supply 1–100 bodies with unique nonempty string IDs, center `x,y`, positive full dimensions up to 1,000 and boolean `fixed`. Optional `velocity`, `impulse` and `force` set initial motion, a one-time impulse and a sustained force. All vectors are `{x,y}` with component magnitudes ≤ 10,000, including positions.
- Output has `seconds` and `bodies: {id,x,y,width,height,fixed,angle,velocity}[]`. Angles use radians. Recording adds `frames: {step,seconds,bodies}[]` with the same body shape, including the initial and final states and at most 241 frames. Use timestamps for playback. Invalid steps produce `invalid-model`. A nonfinite final state produces `error`.

[Geometry types](../extensions/geometry.d.mts) · [Diagram types](../extensions/diagram.d.mts) · [Physics types](../extensions/physics.d.mts) · [Interactive lab](solver-lab.md)
