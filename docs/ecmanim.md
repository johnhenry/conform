# Measured 2D compositions (ecmanim adapter)

`@johnhenry/constrain/ecmanim` turns measured rectangles into accepted geometry before anything is applied. It reads measurements structurally, so it does not import [ecmanim](https://github.com/johnhenry/ecmanim) and ecmanim does not import it. Install neither as a dependency of the other; the entry is not a peer dependency. The core never imports this entry.

```js
// runnable
import { createScene, applyPlan } from '@johnhenry/constrain/ecmanim';
import { above } from '@johnhenry/constrain/recipes';

const frame = { x: -7.111, y: -4, width: 14.222, height: 8 }; // Y up, centered
const scene = createScene({ frame, items: [
  { id: 'Title#1', rect: { x: -3, y: -3.5, width: 6, height: 1 } },
  { id: 'Chart#2', rect: { x: -3, y: 0, width: 6, height: 3 } },
] });
const answer = scene.add(above(scene.ref('Chart#2'), scene.ref('Title#1'), { gap: 0.25 }));
if (!answer.ok) throw new Error(answer.message);

const world = new Map(Object.entries(scene.measured)); // stands in for the live scene
const result = applyPlan(scene.plan(), {
  measure: id => world.get(id),            // re-measure: refuse if anything moved since
  write: (id, rect) => world.set(id, rect), // move one object, once
});
console.log(result.ok, result.applied);
```

The adapter owns the conversion, the pinned sizes, the solve and the report. You own measuring and writing.

## Coordinates

ecmanim measures in a Y-up space, centered on the scene, where a rectangle's `x` and `y` are its minimum corner (the bottom-left). A layout is the `container` space: origin at the top-left, y down. `createScene` converts explicitly with the safe region as the container, and converts every result back:

| | Scene (ecmanim `camera`) | Container (layout) |
| --- | --- | --- |
| Origin | center of the frame | top-left of the safe region |
| y grows | up | down |
| `Rect.x`, `Rect.y` | minimum (bottom-left) corner | minimum (top-left) corner |
| Units | scene units, no pixel default | the same numbers |

`toContainerRect(rect, frame)` and `fromContainerRect(rect, frame)` are the pure conversions, with the same formulas as ecmanim's `toTopLeftYDown`. Rules are written in screen terms: `above(a, b)` puts `a` higher on screen, which is a larger scene `y`. The tests check this with asymmetric rectangles.

A measurement may carry the `CoordinateSpace` label ecmanim stamps on it. A label that differs from the scene's space is rejected with `space-mismatch`; a missing label is trusted. Default space: `{ name: 'camera', units: 'scene', origin: 'center', yAxis: 'up' }`. Pass `space` for another Y-up space such as `world`. Nothing here converts between scene and camera, projects 3D or measures text: that stays in ecmanim.

Small scene units work. The layout's default inset (16) and minimum size (48) are pixel-era defaults, so the adapter sets inset to 0 and the minimum size to 1e-6 scene units.

## Pinned sizes and the safe region

Every movable item's measured width and height are **required**. Two `distribute` rules pin up to 16 widths and 16 heights exactly (minimum equals maximum), so a rule that fights a size is infeasible and says so (`size:width` or `size:height` in the explanation) instead of resizing the label. Items outside the safe region are moved in, never shrunk. An item larger than the safe region makes `createScene` throw `infeasible`.

Z, rotation and scale ride along untouched on the plan item. Groups are written once: an item with `children` reports them in `carries`, and a scene that holds both a group and one of its descendants as movable items is rejected with `nested-targets`, so nothing moves twice. Fixed items (`movable: false`) are obstacles with plain container numbers, `scene.fixed(id)`; they have no solvable reference.

## Solve, simulate, apply, restore

| Step | Call | Mutates the scene? |
| --- | --- | --- |
| Try | `scene.simulate(fn)` | no, never |
| Solve | `scene.add(...)`, `scene.pin(...)`, `scene.edit(...)` | the model only, atomically |
| Report | `scene.plan()` | no: an immutable plan with `from`, `to`, `delta`, `moved`, `diagnostics` |
| Apply | `applyPlan(plan, { measure, write })` | the scene, all or nothing |

`applyPlan` re-measures every object first. A rectangle that differs from the plan's `from` by more than 1e-6 returns `stale-measurement` (category `missing`) with the changed ids and writes nothing. An object that cannot be measured returns `unknown-target`. If a write throws, every earlier write and the failing one are written back to the measured rectangle and the result is `apply-failed` (category `failed`) with `detail.restored` saying whether the rollback itself worked. An infeasible scene never produced a plan, so there is nothing to apply, and `applyPlan` refuses a rejected result. Rejections use `{ ok: false, outcome: 'rejected', reason, category, message, detail? }`, and an infeasible one carries `conflict`, the core's `explainConflict()` result with your rule names.

Removing an item (`scene.delete`) drops the rules that mention it and keeps old references invalid, even if the id is reused. A reference from another scene is rejected when the rule is built. Failed `insert` and `delete` leave the scene as it was.

## Plugging into ecmanim's placement stage

ecmanim's placement stage (`planPlacement`, from `@johnhenry/ecmanim/measure`) takes a plain solver function over camera-space rectangles (centered, Y up, `x`/`y` the minimum corner): `(problem) => { ok: true, placements: [{ id, rect }] } | { ok: false, reason, detail? }`. ecmanim also documents a second slot for solvers that work in a top-left, Y-down container, wrapped by `adaptTopLeftSolver`, which converts the problem and the answer for you (`container`, `safe`, `items`, and `rules` with `gap`, `pins` and `anchors`, all top-left). Three factories fit these slots:

```js
import { planPlacement, adaptTopLeftSolver } from '@johnhenry/ecmanim/measure';
import { createTopLeftSolver, createLabelSolver, createPlacementSolver } from '@johnhenry/constrain/ecmanim';

// the top-left slot: ecmanim converts, constrain solves
planPlacement(labels, { solver: adaptTopLeftSolver(createTopLeftSolver(), { rules: { gap: 0.1, anchors, pins } }) });
// the camera-space slot
planPlacement(labels, { solver: createLabelSolver({ anchors, gap: 0.12, pins }) });
planPlacement(targets, { solver: createPlacementSolver({ clearance: 0.1 }) });
```

| Factory | Slot | Reads | Does |
| --- | --- | --- | --- |
| `createTopLeftSolver(options)` | `adaptTopLeftSolver` | `rules.gap`, `rules.pins` (exact top-left corners), `rules.anchors`, `safe`, fixed items | with anchors: each label keeps its x, aims its vertical center at its anchor, in anchor order, with the gap kept; without: moves as little as collisions require. Contradictory pins: `infeasible`, `detail.conflict.rules` names them |
| `createLabelSolver(options)` | camera space | `anchors` (map or function), `pins`, `gap`, `offset`, `sides` | places labels beside their anchors; anchors carry a space (below) |
| `createPlacementSolver(options)` | camera space | the problem's items | collision-free placement with minimum movement; fixed items are obstacles |

All three put a `fingerprint` on the solver, always: sorted JSON of the options with every function replaced by its source text, prefixed `constrain-top-left`, `constrain-labels` or `constrain-placement` (so a rules or anchors function changes the key, and nothing is ever the bare word `fn`). A function's source does not see values it closed over: pass your own `fingerprint` string when a function reads state that changes between runs. Options go in the factory; failures keep their `reason`, `category` and `detail`.

**Anchor spaces.** `createLabelSolver` reads anchors in the problem's space (camera). A measurement from `measureAnchors` is in **world** space, and a panned or zoomed camera makes the two differ (a camera at `frameCenter` `[2, 1]` shifts every point by that). Say so: `anchorSpace` (or a `space` on the anchor) names the space the anchors are in, and a space that differs from the problem's needs `anchorTransform`, a function `(point, problem) => point` or `{ center, zoom }` (`camera = (world - center) * zoom`). Without a transform the solve is rejected with `space-mismatch` (category `invalid`) instead of placing labels at silently offset positions. Anchors that name no space are trusted as the problem's space. `createTopLeftSolver` needs none of this: `adaptTopLeftSolver` has already converted the rules.

### Checked against real ecmanim

Everything above runs against real ecmanim output, not only synthetic stand-ins, and constrain never imports ecmanim:

- `node tooling/ecmanim-capture.mjs <ecmanim-checkout> measure` captures real `measureBounds`, `measureText`, `measureAnchors` (including `undefinedAnchors`, `pathSamples` and the world `stamp`), the problem `planPlacement` builds for a default and a panned camera, and the re-measured bounds (collision rectangle and projected pixels) after moving the real labels by a constrain plan, into `tests/fixtures/ecmanim-measured.json`. `tests/ecmanim-real.test.mjs` replays it: the whole report is accepted, the planned rectangles equal the re-measured collision rectangles to 1e-6, projected pixels move by the planned delta, and `checkPlacements` passes on the re-measured bounds (and fails on the unmoved ones).
- `node tooling/ecmanim-capture.mjs <ecmanim-checkout> slot` runs ecmanim's `examples/measure-compare` (`runChartComparison`, `runPinScenario`, from ecmanim#213) with `createTopLeftSolver` plugged in and records every `TopLeftProblem` it received and the answer, into `tests/fixtures/ecmanim-slot.json`. The test replays each call. ecmanim's own example takes the same solver through `ECMANIM_CONSTRAIN_SOLVER=<constrain>/tooling/ecmanim-solver.mjs:solve`.
- With `ECMANIM_CHECKOUT` (main) and `ECMANIM_COMPARE_CHECKOUT` (the #213 branch) set, the same assertions also run against a fresh capture; without them those two tests skip with that reason. Re-capture after ecmanim changes shape.

The slot proof (ecmanim#213 at `aa2fa05`, clustered chart endpoint labels, gap 0.1, DejaVu Sans):

| Strategy | Overlapping pairs | Total movement | Mean offset from endpoint | Smallest gap | Inside safe | Leader crossings |
| --- | --- | --- | --- | --- | --- | --- |
| native | 3 | 0 | 0 | -0.243 | yes | 0 |
| stacking | 0 | 0.971 | 0.229 | 0.100 | yes | 0 |
| **constrain (`createTopLeftSolver`)** | **0** | **0.687** | 0.229 | 0.100 | yes | 0 |
| manual | 0 | 0.900 | 0.300 | 0.207 | yes | 0 |

`runPinScenario`: the first pin holds exactly (`ok`), a contradictory second pin is rejected (`conflict`, outcome `retained`, `detail.conflict.rules` = `pin:<east>`, `pin:<south>`) and the previous placement is kept, and removing it recovers. ecmanim's illustrative fixture recorded 0.697 for its stand-in solver; that solver is not constrain and the numbers say nothing about quality.

## Safe sizes

Everything runs on the synchronous affine layout, so its limits are the limits. Bigger compositions fail with a reason; they are never silently truncated.

| Limit | Value | What happens beyond it |
| --- | --- | --- |
| Movable items per scene | 16 | `limit-exceeded` (category `conflict`), thrown by `createScene` and returned by `insert` |
| Rule groups | 64 leaf rules; two go to pinned sizes | `limit-exceeded` from `add` |
| Safe region | 10000 units a side | `invalid-input` |
| Smallest item | 1e-6 units a side | `degenerate-size`; use a fixed obstacle or an anchor for a point |
| Numerical tolerance | 1e-6 scene units | differences below it are not moves |
| One column of labels | 16 labels solve in about 0.2 s | measured on a 16-core machine, 0.3 units apart |
| Collision search | 3 fully stacked items need about 40 solves; 4 need about 280; 5 do not finish in 3000 | `budget-exhausted`, never `infeasible` |

For more than 16 items, split the scene (independent regions) or use the [geometry packing runner](specialized-solvers.md#packing): it handles 20 items in a worker but returns any fit, ignores preferences, obstacles, anchors and order, and answers `unknown` when its budget runs out.

## Typography and graphic anchors

`scene.anchor(id, name)` resolves an anchor to a **fixed measured offset** from a rectangle edge, plus a reference to that edge. The offset is an input; only the rectangle moves.

| Kind | Names | Meaning |
| --- | --- | --- |
| rect (axis) | `edge:left`, `edge:right`, `edge:top`, `edge:bottom`, `centerX`, `centerY` | one coordinate of the rectangle, exact, always |
| rect (point) | `center`, `top-left`, `top-right`, `bottom-left`, `bottom-right` | computed from the rectangle, exact (`kind: 'rect'`, `exact: true`); a sampled duplicate is ignored |
| edge midpoint (point) | `top`, `bottom`, `left`, `right` | ecmanim's sampled edge-midpoint **point** when the item's `anchors` has one (`kind: 'sampled'`), else the rectangle's midpoint (`kind: 'rect'`). The axis-only edge is `edge:*` |
| measured | `firstBaseline`, `lastBaseline`, `capHeightTop`, `xHeightTop`, `layoutTop`, `layoutBottom`, `layoutLeft`, `layoutRight`, `inkTop`, `inkBottom`, `inkLeft`, `inkRight` | from `text` metrics; `exact` is false when a metric is `estimated` |
| sampled | `start`, `end`, `centroid`, `path:<index>`, any other key of the item's `anchors` | a fixed offset that follows translation only |

An item's `anchors` is either a map of name to point (or `{ ok, point }` / `{ ok: false, reason }`) or ecmanim's whole `measureAnchors` report, `{ anchors: { name: point }, undefinedAnchors: [{ anchor, reason }], pathSamples: Point[], stamp, basisUsed }`. Every `undefinedAnchors` entry becomes `anchor-unavailable` (category `missing`) with ecmanim's `reason` in `detail.reason`; `pathSamples` are `path:0`, `path:1`, ...; an index past the samples is `anchor-unavailable` too. The stamps are checked: a measurement, its `text` metrics and its anchor report must each be in the scene's space, or `createScene`, `insert` and `placeAround` throw or return `space-mismatch` (category `invalid`, `detail.part` says which). ecmanim stamps its measurements `world` (centered, Y up), so give the scene `space: { name: 'world', units: 'scene', origin: 'center', yAxis: 'up' }`, or convert to camera space first; the default scene space is `camera`, which is what `planPlacement` hands a solver.

A metric that is `null`, missing or `unavailable` returns `metric-unavailable` (category `missing`) naming the metric. Zero is a measurement: an x-height of 0 gives an anchor. Formulae have no baseline in ecmanim, so `firstBaseline` on one fails while its ink box works.

```js
// runnable
import { createScene } from '@johnhenry/constrain/ecmanim';

const text = (id, x, y, size) => ({ id, rect: { x, y, width: 3, height: size },
  text: { lines: [{ baseline: y + 0.25 * size }], capHeight: 0.7 * size, xHeight: 0.5 * size } });
const scene = createScene({
  frame: { x: -7.111, y: -4, width: 14.222, height: 8 },
  items: [text('Caption#1', -5, 2, 1), text('Title#2', 0, -2, 2)],
});
const rules = scene.align([['Caption#1', 'firstBaseline'], ['Title#2', 'firstBaseline']]);
console.log(scene.add(rules.rules).ok, scene.anchor('Title#2', 'capHeightTop').offset);
```

`scene.align(specs, { optical: true })` swaps `edge:left`, `edge:right`, `edge:top` and `edge:bottom` for the ink edges where an ink box was measured and lists the items that fell back; `'strict'` fails instead. `scene.attach([id, anchor], [id, anchor], { dx, dy, axis })` binds two points or two anchors on one axis, such as a label corner to an arrow end. Both return rules; pass them to `scene.add`, and release by removing the handle. Reversed paths simply swap `start` and `end` in the item's `anchors`. A sampled anchor, and an anchor from an estimated metric, is a fixed input that goes stale if the shape, rotation or scale changes: re-measure and `insert` again. `equalGaps` and `distributeCenters` complete the recipe set next to the core's `above`, `below`, `leftOf`, `rightOf`, `align`, `adjacent`, `centerIn`, `matchSize`, `span` and `inside` (use `inside(a, b, { inset })` when the container is another item; `scene.contain` takes a numeric Y-up region, which `inside` cannot, and `inset` is the core's `Insets`); `scene.contain(id, region)` and `scene.cover(id, region)` take a Y-up region, and `scene.pin` and `scene.remove(handle)` pin and release.

## Collision-free placement

Left, right, above or below is a discrete choice, so "no overlap" is not affine. A fixed order picks the disjunct for every pair and is ordinary affine constraints. `placeAround` searches the choices instead:

```js
// runnable
import { placeAround, checkPlacements } from '@johnhenry/constrain/ecmanim';

const frame = { x: -7.111, y: -4, width: 14.222, height: 8 };
const problem = {
  frame, clearance: 0.1, itemGap: 0.1,
  items: [
    { id: 'A', rect: { x: -1, y: -0.5, width: 2, height: 1 } },
    { id: 'B', rect: { x: -0.8, y: -0.2, width: 2, height: 1 } },
  ],
  obstacles: [{ id: 'bar', rect: { x: -4, y: -0.3, width: 8, height: 0.6 } }],
};
const out = placeAround(problem);
console.log(out.ok, out.optimal, out.verified, out.score.displacement);
console.log(checkPlacements(problem, out.rects).ok); // audit, with re-measured bounds in real use
```

- **Required**: containment in the safe region (the container), clearance from obstacles and exclusion regions, a gap between items, pins, your own `rules(scene)`.
- **Allowed overlap** per pair: `allowOverlap: [['badge', 'node'], ['*', 'canvas']]`. Allowed intersections are listed, not hidden.
- **Preferences**: `prefer: [{ id, near: {x, y}, weight }]` pull a center toward a point, below every required rule.
- **Search**: best first on cost, each node one ordinary solve of the chosen sides. Adding a choice cannot lower the cost, so the first collision-free node is a minimum-displacement answer within the solve budget (`limits.nodes`, default 200). It branches on the worst collision first; order, tie breaks (left, right, above, below) and the pair table are fixed, so reruns are identical. `optimal` is true only when the search finished. If the budget runs out while a collision-free arrangement is already waiting, the best one is returned with `optimal: false` and `budgetStopped: true` (it is valid and verified, just not proved minimal); `budget-exhausted` is returned only when none exists yet.
- **Pins** use every key (`x`/`left`, `right`, `centerX`, `y`/`bottom`, `top`, `centerY`). Two fully pinned items that overlap, or one pinned onto an obstacle, fail before any search with `infeasible`, `detail.stage: 'pins'` and `detail.conflict.rules` naming the pins. The greedy strategy places pinned items first, exactly where they are pinned, and never moves them; a pin it cannot honour (outside the safe region, on another pin or an obstacle, or asking for two positions) is rejected, never reported `ok`.
- **Outcome**: `placeAround` and the label placer return `outcome: 'planned'` (or `'unchanged'`); nothing is applied until you call `applyPlan` or write the rectangles yourself.
- **Empty or contradictory**: containment, pins and rules that cannot hold together fail at the root with `detail.stage: 'root'` and the conflict explanation. If every separation was tried, the answer is `infeasible` (proved). Sides that cannot fit are skipped and recorded as `does-not-fit` in `candidates`.

| Reason | Category | Meaning |
| --- | --- | --- |
| `infeasible` | `conflict` | proved: no arrangement exists |
| `budget-exhausted` | `conflict` | unknown: stopped at `limits.nodes` or the rule limit; raise the budget |
| `unresolved` | `failed` | unknown: the greedy strategy found no spot, which proves nothing |
| `unsupported-geometry` | `invalid` | an obstacle or exclusion without a rectangle |
| `limit-exceeded` | `conflict` | more than 16 movable items |

Obstacles and exclusions are rectangles. Give the footprint you mean to avoid (ecmanim's `collision` footprint is the safe default). For a rotated or curved graphic pass its envelope with `exact: false`; the result lists it under `conservative` and says free space inside the shape is treated as occupied. After applying a plan, re-measure the projected bounds and feed them to `checkPlacements`, which never uses the solver.

Strategies compare like this on the checked-in case (three stacked 2 x 1 labels over a thin bar, clearance 0.1; see `tests/ecmanim-placement.test.mjs`):

| Strategy | Displacement | Collisions left | Notes |
| --- | --- | --- | --- |
| `fixed-order` | 1.60 | 2 (with the bar) | one affine stack along an axis; ignores obstacles |
| `greedy` | 3.50 | 0 | nearest free spot, item by item; no optimality claim |
| `search` | 2.90 | 0 | optimal inside its budget; 85 solves |

Fixed order is the cheapest and the right choice when an order is required and nothing is in the way. Greedy is fast and needs no budget but can paint itself into a corner. Search costs solves and is bounded by the table above.

## Crowded labels and leader lines

```js
// runnable
import { createLabelPlacer } from '@johnhenry/constrain/ecmanim';

const frame = { x: -7.111, y: -4, width: 14.222, height: 8 };
const placer = createLabelPlacer({ frame, gap: 0.12, offset: 0.15, labels: [
  { id: 'Text#21', rect: { x: 3.15, y: 0.4, width: 1.9, height: 0.4 }, anchor: { x: 3, y: 0.6 } },
  { id: 'Text#22', rect: { x: 3.15, y: 0.25, width: 1.7, height: 0.4 }, anchor: { x: 3, y: 0.45 } },
  { id: 'Text#23', rect: { x: 3.15, y: 0.1, width: 2.1, height: 0.4 }, anchor: { x: 3, y: 0.3 } },
] });
const first = placer.place();
console.log(first.ok, first.overlaps.before.length, first.overlaps.after.length, first.displacement.total);
const pinned = placer.pin('Text#22', { x: 3.15, y: 0.35 });   // ok: the others move around it
const clash = placer.pin('Text#23', { x: 3.15, y: 0.9 });     // rejected: contradicts the order
console.log(clash.reason, clash.retained, clash.detail.conflict.rules.map(r => r.name));
```

This is the ecmanim#200 demo. A single column keeps a required order (sorted by anchor along the column, or `order: 'fixed'` for your list), a gap between labels, the safe region, and soft pulls toward each label's preferred position: beside its anchor on the preferred side, centered on the anchor. Sizes never change. The solver minimizes total movement, so crowded labels share the displacement instead of one label taking all of it.

The demo is a checked-in fixture, `tests/fixtures/ecmanim-labels.json`, with pinned synthetic measurements (no render; the file says so), the three steps and the recorded results. Re-record with `UPDATE_FIXTURE=1 node --test tests/ecmanim-labels.test.mjs` after an intended change.

| Step | Overlapping pairs before | after | Total displacement |
| --- | --- | --- | --- |
| ordered | 3 | 0 | 0.74 |
| middle label pinned off its native spot | 3 | 0 | 0.84 |
| contradictory second pin | rejected: `infeasible`, conflict `pin:Text#22`, `pin:Text#23`, `order:Text#22 before Text#23`; the previous placement is retained | | |

A rejection never changes the accepted placement: `retained` is true and `placements` and `rects` are the last good ones (a failed `remove` or `update` restores the previous placement too). Insertion, removal, `update` (a moved anchor or a remeasured label) and `reorder` (for `order: 'fixed'`) each recompute; a failed change restores the previous labels.

**More than one side, obstacles, flexible order.** `sides: ['right', 'left']` makes every side assignment a candidate, up to `maxCandidates` (64), enumerated in preference order. Each candidate is solved with `placeAround` (so obstacles and cross-column collisions use the search above), then scored:

`total = movement + 0.25 previous + 0.1 leaderLength + 5 crossings + 0.5 sideChanges + 1000 overlaps` (weights in `weights`).

`movement` is the distance from the anchor-based preferred position, `previous` the distance from the last accepted placement. Each result carries the best five candidates with their scores so the tradeoff is visible. `order: 'flexible'` drops the order rule and lets the search order the labels, with the cost limits above. The optional `stability` option adds a soft pull toward the previous placement. `optimal` is false when `maxCandidates` truncated the side assignments (`truncated: true`), because an untried assignment may be better. A label may carry its own `offset` (distance from its anchor, negative when its near edge is past the anchor), and `pins` can be given up front as an option.

**Leaders.** After solving, each leader attaches at the label point (the closest boundary point or an edge midpoint) that minimizes length plus penalties for passing through another label, an obstacle or an earlier leader. `hideLeader`, `showLeader` and `removeLeader` change what is drawn; a hidden leader stays in the list, a removed one is absent, and `leaders: { minLength }` hides short ones. A leader that passes through an obstacle is reported as `leader-obstacle`, next to `leader-leader` and `leader-label`. Crossings that routing cannot avoid are listed under `crossings` and `unavoidable` with a note. They are measured, not guaranteed away: leader routing is a small greedy step, not an affine result, and not a diagram router (see the [diagram runner](specialized-solvers.md#diagram-routing) for that).

**Against native and greedy.** `strategy: 'native'` keeps the measured positions and `'greedy'` pushes each label down just far enough. On the fixture native leaves 3 overlapping pairs, greedy leaves 0 but moves the labels farther (total movement 1.11 against 0.74 for the optimum); the test asserts both.

## What it does not do

- It does not measure text or bounds, project 3D, convert to camera or frame pixels, render, or write to a scene. ecmanim measures and applies.
- It does not claim a global optimum beyond the solve budget, and a greedy result is never called optimal.
- Obstacles are rectangles. Polygons, circles and rotated rectangles go in as conservative envelopes.
- Leader routing is simple. Visible crossings are reported.
- A sampled or estimated anchor is a fixed input. Re-measure when the shape changes.
- Nothing is cached across calls; each solve builds its own layout.
