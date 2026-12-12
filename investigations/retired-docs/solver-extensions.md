# Optional solver extensions

GSS core still solves affine relationships with lexicographic absolute-error priorities. The extensions below use separate explicit models and worker entry points. They do not add nonlinear syntax to `.gss`, reinterpret `==`, or automatically switch solvers.

## Implemented support

| Problem | Implementation | Result contract / limits |
| --- | --- | --- |
| Rectangle packing | Rust bounded backtracking over candidate corners | Fixed orientation, up to 20 rectangles. `feasible` arrangement; `infeasible` only for an oversized item or excessive total area; otherwise `unknown` on failed/budgeted search. No optimality claim or complete search. |
| Diagrams and connector routing | ELK Layered, orthogonal routing | Flat graphs, up to 200 nodes / 500 edges. `feasible` means ELK returned a layout, not globally optimal readability. Ports and compound graphs are not exposed by this adapter. |
| Smooth quadratic preferences | Clarabel in a separate Rust/Wasm crate | Convex weighted affine least squares, up to 64 variables, 256 residuals and 256 linear constraints. Numerical `optimal`, `feasible`, `infeasible`, or `unknown`. No GSS strength tiers. |
| Distances and signed angles | Rust projected finite-difference gradient descent with backtracking | Up to 32 bounded 2D points and 128 distance/angle residuals. Local fitting only: `feasible` within supplied tolerance or `unknown`. Not Ipopt, arbitrary nonlinear inequalities, or global optimization. |
| Moving bodies, contacts, forces | Rapier 2D / Rust-Wasm | Up to 100 rectangular rigid bodies, gravity, initial velocity, impulse, persistent force, fixed timestep, up to 3600 steps. Returns `simulated`, never static feasibility or optimal packing. |

The original shelf planner remains available in the constraint studio. The new packing search is a separate option. OSQP and Ipopt are **not** dependencies: Clarabel handles the exposed convex quadratic model; the local fitter handles only the documented geometry residuals.

## Installation and build

From this checkout:

```sh
npm ci
npm run build
npm run build:extensions
npm run dev
# Open http://127.0.0.1:4173/extensions.html
```

A packed package includes the prebuilt geometry Wasm. Consumers do not need Rust. The ELK and Rapier dependencies are optional peers; install only engines you use:

```sh
npm install elkjs                    # diagram adapter only
npm install @dimforge/rapier2d-compat # physics adapter only
```

The adapters use module workers and `new URL(..., import.meta.url)`. Vite development and production builds are tested. An installed tarball is also tested under a nested deployment path and the explicit CSP below. Other bundlers, other CSP configurations, raw unbundled browser import maps, and server-side execution of these browser adapters are not validated. Importing the common protocol does not load any engine. Importing core GSS never imports these extensions. Separate workers are created per run and terminated on completion; repeated calls incur cold-start costs. This is a bounded task API, not a persistent real-time physics loop.

## Common API

```js
import { createGeometryRunner } from '@gss/layout/extensions/geometry';
import { commitInputs } from '@gss/layout/extensions';

const runner = createGeometryRunner();
let revision = 0;

const update = async model => {
  const requestedRevision = ++revision;
  const result = await runner.run(model, {
    revision: requestedRevision,
    timeoutMs: 5000,
    // signal: abortController.signal,
  });
  commitInputs(controller, result, {
    revision, // CURRENT revision: stale work cannot overwrite newer inputs
    map: r => ({ targetX: r.placements[0].x, targetY: r.placements[0].y }),
  });
};
// On unmount:
runner.dispose();
```

`run` resolves an envelope containing `status`, caller `revision`, wall-clock `elapsedMs` (including worker startup/loading), optional `message`, and model-specific output. A new run on the same runner cancels its predecessor. `cancel()`, `dispose()` and AbortSignal terminate workers; disposed runners resolve `cancelled`. Invalid revision/time-budget options throw synchronously. Worker exceptions or cloning failures resolve `error`. Deadline expiry resolves `unknown`. Startup/import failure is not mathematical infeasibility.

`commitInputs` accepts only `optimal` or `feasible` from the current revision. It validates mapped values are finite and calls the existing controller's atomic `setInputs()` once. Invalid maps and controller validation failures throw. Simulation results require an explicit `allowSimulation: true`. Unknown/error/cancelled/infeasible and stale outcomes return false without mapping or writing. The caller must increment its revision whenever measurements or requirements change, even if it does not launch another solve immediately.

The helper does not prove that the mapped GSS model is feasible or that rendered geometry matches the external model. Listen to the controller's normal diagnostics, preserve selected separation choices if refining a packing result, and validate actual measured sizes after reconciliation. Only the GSS adapter should write its owned DOM properties. The laboratory renders SVG routes separately and carries physical rotation through GSS numeric exports into CSS. The SVG reference preview has its own property ownership.

## Packing model

```js
const result = await runner.run({
  kind: 'packing', width: 400, height: 240, gap: 8, budget: 100000,
  items: [
    { id: 'photo', width: 180, height: 120 },
    { id: 'caption', width: 140, height: 80 },
  ],
});
// result.placements = [{ id, x, y, width, height }, ...]
```

IDs are unique application identifiers, not selectors. Coordinates start at the container's top-left. No rotation or padding is implicit. Dimensions must be positive and gap nonnegative. The search orders items by descending area and explores positions formed by existing right/bottom edges. `budget` counts tested candidate positions (1–1,000,000); the worker deadline independently bounds elapsed time. Search incompleteness means exhaustion is `unknown`, even when the finite candidate set was exhausted. Infeasibility checks ignore gap area, so they are conservative.

## Quadratic model

Minimize `Σ weight * (dot(coefficients, x) - target)²`, subject to affine constraints. Positive weights guarantee a positive-semidefinite Hessian; users cannot accidentally submit an indefinite quadratic matrix.

```js
const result = await runner.run({
  kind: 'quadratic', variables: 2,
  targets: [
    { coefficients: [1, 0], target: 180, weight: 1 },
    { coefficients: [0, 1], target: 120, weight: 2 },
  ],
  constraints: [
    { coefficients: [1, 1], bound: 240, equality: true },
    { coefficients: [-1, 0], bound: -40, equality: false },
    { coefficients: [0, -1], bound: -40, equality: false },
  ],
});
// values: [140, 100], objective: 2400, maxViolation approximately 0
```

`equality: false` means `dot(coefficients, x) <= bound`; express a lower bound by negating both sides. Variables have no implicit nonnegative bound. `optimal` is the numerical solver's solved status plus an independent absolute constraint residual check at `1e-5`, not exact arithmetic. Almost-solved outcomes passing that check are `feasible`. Numerical difficulty or iteration limits produce `unknown`. Values attached to unknown/infeasible outcomes are diagnostic only and must not be applied.

## Nonlinear model

```js
const result = await runner.run({
  kind: 'nonlinear',
  points: [
    { x: 0, y: 0, fixed: true, min: [0, 0], max: [0, 0] },
    { x: 3, y: 1, fixed: false, min: [-10, -10], max: [10, 10] },
    { x: 1, y: 3, fixed: false, min: [-10, -10], max: [10, 10] },
  ],
  distances: [{ a: 0, b: 1, length: 4 }, { a: 0, b: 2, length: 3 }],
  angles: [{ a: 1, vertex: 0, b: 2, radians: Math.PI / 2 }],
  iterations: 10000, tolerance: 0.001,
});
// points, maxResidual, iterations
```

Indices refer to points. Initial coordinates must lie inside finite bounds. Angles are signed from ray `vertex → a` to ray `vertex → b`, wrapped to ±π. Distance residuals use model units; angular residuals use radians. They currently have equal objective weight, so normalize geometry sensibly. One tolerance applies to both kinds of residual; its allowed range is `(0, 0.1]`. A zero-length angle ray cannot be accepted as feasible. Coincident initial points, constrained bounds, and local stationary points can prevent convergence even when a solution exists. This small local solver intentionally does not claim general nonlinear-programming support.

## Diagram model

```js
import { createDiagramRunner } from '@gss/layout/extensions/diagram';
const diagrams = createDiagramRunner();
const result = await diagrams.run({
  direction: 'RIGHT', // RIGHT, LEFT, UP, DOWN
  nodes: [{ id: 'a', width: 100, height: 50 }, { id: 'b', width: 100, height: 50 }],
  edges: [{ id: 'ab', source: 'a', target: 'b' }],
});
// result.graph.children: positioned nodes
// result.graph.edges[].sections: startPoint, bendPoints?, endPoint
```

All node/edge IDs are unique; `__gss_graph_root__` is reserved. Render routes from the returned sections, not merely a straight line between centers. The lab renders SVG. The existing studio's relationship curves remain inspector annotations, not ELK routes.

## Physics model

```js
import { createPhysicsRunner } from '@gss/layout/extensions/physics';
const physics = createPhysicsRunner();
const result = await physics.run({
  gravity: { x: 0, y: -9.81 }, steps: 180, dt: 1 / 60,
  bodies: [
    { id: 'floor', x: 0, y: -0.5, width: 10, height: 1, fixed: true },
    { id: 'box', x: 0, y: 3, width: 1, height: 1, fixed: false,
      impulse: { x: 1, y: 0 }, force: { x: 0, y: 0 }, velocity: { x: 0, y: 0 } },
  ],
});
// result.status === 'simulated'; bodies: positions, angles, velocities; seconds
```

Positions are body centers in meters, y upward; angles are radians. The demo converts these to screen pixels and reverses the displayed rotation sign. Width/height are full extents. Default Rapier material and integration settings apply. Forces persist during the run; impulses are applied once. This adapter exposes rectangles only, no joints, arbitrary shapes, contact events, or stateful step stream. Each run starts from the submitted initial state. A sleeping/settled body is not proof of an exact layout constraint.

## Cost, verification and references

The verified production build has these payloads (decimal KB, gzip; JavaScript loaders and page assets are additional):

| Asset | Raw bytes | Gzip bytes |
| --- | ---: | ---: |
| Existing core Wasm | 926,426 | 316,967 |
| Optional geometry Wasm | 532,411 | 185,521 |
| Optional ELK worker | 1,477,941 | 449,980 |
| Optional Rapier worker, including its embedded Wasm | 3,406,235 | 1,290,794 |

These are a build snapshot, not permanent size guarantees. Neither ELK nor Rapier is a small default dependency.

The geometry crate builds separately under `extensions/rust/` and does not change core Wasm dependencies. `dist/geometry/metrics.json` records raw/gzip size; production asset sizes and all cold-start overhead are additional to core GSS. ELK and Rapier are sizeable optional downloads. The demo's elapsed time includes first-load costs and is not a controlled benchmark.

`npm run test:extensions` runs Rust analytic/invalid-model cases, worker lifecycle/commit guards, and all five engines in Chromium, Firefox and WebKit. After `npm run build:example`, run `GSS_TEST_PRODUCTION=1 npm run test:extensions` for the bundled worker/Wasm paths. These checks are smoke/conformance tests, not numerical certification, independent review, exhaustive accessibility testing, or proof that the algorithms suit large production workloads.

Upstream: [Clarabel](https://clarabel.org/stable/), [ELK Layered](https://eclipse.dev/elk/reference/algorithms/org-eclipse-elk-layered.html), [Rapier](https://rapier.rs/docs/). Their notices are included in `THIRD_PARTY_NOTICES.md`. In particular, ELK's declared licensing differs from this repository's MIT license; consult the included upstream notices before distributing it.

## End-to-end GSS scenes and failure recovery

The laboratory now integrates **all five** families through `site/extension-scene.mjs`. This is application-level example code, not an additional public package API. The low-level `commitInputs` helper remains the public input boundary.

Every accepted candidate is independently checked against its submitted model before rendering: packing membership, dimensions, bounds and gaps; graph membership, dimensions and orthogonal route coordinates; quadratic constraints; nonlinear bounds, fixed points, distances and signed-angle residuals; physics identity, extents, fixed bodies and simulated duration. These checks detect malformed results but do not certify global optimality or physical accuracy.

The example then generates one GSS program containing typed inputs and virtual rectangles. Position and size exports become CSS custom properties inherited by the scene's DOM objects. Rotation travels through a numeric input and output; CSS converts it to radians. Packing additionally retains its chosen pairwise separation inequalities and container bounds as required GSS constraints. Graph paths use the same coordinates as the pinned GSS nodes. The integration deliberately pins candidates: moving nodes independently after routing or nonlinear fitting would invalidate the specialized result.

A candidate scene is attached with hidden visibility, mounted, and updated through `commitInputs`. It must finish GSS reconciliation without diagnostics, match the solved virtual geometry, and pass computed-style, rotation-matrix, and rendered bounding-box checks. Only then does it replace the accepted scene. The previous controller and its styles are released after replacement. Cancellation, changed requirements, a GSS contradiction, CSS interference, and a reconciliation deadline dispose the candidate and preserve the accepted scene. Reconciliation has a five-second asynchronous wait limit; this cannot preempt a synchronous core Wasm solve on the main thread. The worker budget applies to the external engine only.

Try **Require the first object's width ≤ 1 px** to make the GSS stage reject an otherwise successful solver result. The original engine status is not mistaken for successful integration. The generated GSS source is visible below the scene. Engine and total pipeline times are reported separately.

Quadratic visualization supports signed values and changing variable counts. The interactive scene is limited to 32 objects and 20,000-pixel positive extents, independently of each engine's model limits. Large scenes scroll within the preview; the demo does not automatically replan for viewport changes or changing text measurements. Physics remains a bounded snapshot, not a continuous simulation. SVG paths are owned by the example renderer; the GSS controller owns its exported geometry values. The scene is a noninteractive illustration and uses no keyboard-focusable candidate elements.

### Hardening evidence

The extension suites now include 100 analytic one-variable quadratic cases, 80 seeded packing models with independent geometry assertions, and 40 local distance-fitting cases, alongside the original examples. JavaScript tests corrupt accepted outputs and verify rejection, including falsely reported zero residuals. Worker tests reject unknown status strings and late messages after cancellation.

Three-browser integration tests verify each family's actual GSS exports and painted sizes, GSS contradiction recovery, CSS interference, stale results before and after mounting, cancellation, repeated scene replacement and style release, signed one-variable quadratic models, changed membership, narrow viewports, and worker timeouts. `test-results/extension-integration-timings.json` records engine and whole-pipeline timings for the exercised models. These are smoke measurements, not statistical performance bounds or heap-leak proofs. Development and production worker builds must both pass.


### Installed-package and CSP verification

`npm run test:package:extensions` creates a temporary app from the real npm tarball, installs exact locally tested peer versions, builds through package imports, and executes all five solver families under `/nested/solvers/` in Chromium, Firefox, and WebKit. It applies this HTTP policy to the page and worker assets:

```text
default-src 'none'; script-src 'self' 'wasm-unsafe-eval';
worker-src 'self'; connect-src 'self'; img-src 'self'
```

This engine-only fixture requires no inline scripts, blob workers, or JavaScript `unsafe-eval`. `img-src 'self'` permits the browser's favicon request. The fixture does not render the full demo's inline styles or exercise nonce-based GSS stylesheet injection, so it is not a CSP certification of every application integration. The existing core-only package test remains separate, ensuring that applications using only core do not require optional peers. Both package tests use npm's populated local cache. CI includes the extension package test and uploads its JSON report.
