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

ecmanim measures in a Y-up space, centered on the scene, where a rectangle's `x` and `y` are its minimum corner (the bottom-left); the rule and the space names are defined in the [shared contract](shared-contract.md). A layout is the `container` space: origin at the top-left, y down. `createScene` converts explicitly with the safe region as the container, and converts every result back:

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
| `createTopLeftSolver(options)` | `adaptTopLeftSolver` | `rules.gap`, `rules.pins` (exact top-left corners), `rules.anchors`, `safe`, fixed items | with anchors: each label keeps its x, aims its vertical center at its anchor, in anchor order, with the gap kept (an order rule joins only labels whose ranges on the other axis overlap, so a row of non-overlapping tiles at one y stays a row; `order: { axis: 'x' | 'y' }` or `stackingAxis` fixes the axis); without: moves as little as collisions require. Contradictory pins: `infeasible`, `detail.conflict.rules` names them |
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

## Explain and repair an infeasible composition

`createComposition` keeps a composition as **authored data**: measured items, a safe area and named entries (a pin, a containment, a relative gap, or your own rule builder). It never changes anything on its own. `inspect()` solves a copy and reports what holds, what limits it, the requested and available size of each item, the proposed adjustment of each item and the violations that remain. Detection (`size-exceeds-safe`, `overlap`, `outside-safe-area`), authored exceptions (`allowOverlap`, scoped `ignore`) and solving are separate, so an exception never depends on the solver and an infeasible composition is still valid data.

```js
// runnable
import { createComposition } from '@johnhenry/constrain/ecmanim';

const frame = { x: -7, y: -4, width: 14, height: 8 };
const comp = createComposition({
  frame,
  items: [
    { id: 'Title', rect: { x: -3, y: 2.5, width: 6, height: 1 } },
    { id: 'Chart', rect: { x: -3, y: -3.5, width: 6, height: 5.2 } },
  ],
  entries: [
    { name: 'title-pin', spec: { kind: 'pin', id: 'Title', at: { x: -3, y: 2.5 } },
      relax: [{ id: 'unlock-y', label: 'Let the title move vertically', spec: { kind: 'pin', id: 'Title', at: { x: -3 } } }] },
    { name: 'chart-below-title', spec: { kind: 'below', item: 'Chart', anchor: 'Title', gap: 1.4 }, minGap: 0.2 },
  ],
});
console.log(comp.explain().lines);          // the two entries cannot hold together
const { candidates } = comp.suggest();      // ranked, each previewed on a copy
console.log(candidates.map(c => `${c.rank}. ${c.kind}: ${c.label}`));
const done = comp.accept(candidates[0]);    // only now does the composition change
console.log(done.ok, comp.restore().ok);    // and it can be restored exactly
```

`suggest()` ranks what resolves the problem first, then by kind: **translate** (every rule kept, items moved apart), **shrink a gap** to its `minGap`, **release** an axis of a pin or an authored `relax` alternative, **unpin or drop** an entry, **widen** to a named safe area, an **approved fallback measurement** (a wrapped or variant form) and finally **drop a label** you listed as droppable. A `locked` entry is never relaxed and measured sizes are never edited. A fallback that needs reflow stays `available: false, blocked: 'not-approved'` until `repairs.approve` includes `'reflow'`: the adapter does not reflow text, ecmanim does ([`reflowText`](https://github.com/johnhenry/ecmanim/blob/main/docs/measurement.md#text-reflow-205)), so you pass the measurement it produced. Each candidate lists its `ops` (small data operations), a `preview` and `reversible: true`.

Every candidate carries `ops` (what changes, as data) and `changes`, a model diff (`diffSnapshots`, #18) of the solved composition before and after, with the layout's object names replaced by item ids (a dropped item only reports `membership`); `accept` returns the same `changes`. Nothing is auto-applied. `accept(candidate)` judges only what the composition recorded when it suggested the repair (`base`, approval), never fields on the object you pass, and refuses a candidate suggested for an older revision (`stale-candidate`, after `define`, `remeasure` or any accepted repair), one it did not make (`unknown-candidate`), one that needs approval (`not-approved`) and one that returns to a composition already visited by this chain (`repeated-state`); a refusal changes nothing. After a repair it re-inspects. `restore()` goes back one step, `reject(candidate)` stops suggesting it. `accepted` always holds the last composition that solved with nothing wrong, so a failing edit keeps it. The number of solves is bounded (`maxSolves`, default 64; `budget.stopped` says so).

Not covered: contrast, hidden ink and arbitrary occlusion are detected, if at all, by ecmanim's inspection; they are listed in every inspection under `unsupported` and are never repaired automatically. `preview` solves a copy (the same guarantee as `simulate`: the live composition and its history are untouched) rather than calling `scene.simulate`, because widening the safe area needs a new scene. `tests/fixtures/ecmanim-repairs.json` is a machine-readable authoring example that `createComposition` loads as it is, and `comp.toJSON()` writes back (entries built from functions are named but flagged not portable).

## Variants across aspect ratios and content changes

One source scene, several outputs. `createVariantSelector` decides **from external metrics only, before any solving**; `createVariantScene` then solves the chosen variant from the original measurements.

```js
// runnable
import { createVariantScene } from '@johnhenry/constrain/ecmanim';
import { equal } from '@johnhenry/constrain';

const items = [
  { id: 'Chart', rect: { x: -3, y: -1, width: 4, height: 3 } },
  { id: 'Legend', rect: { x: 1, y: -1, width: 2, height: 1.5 } },
];
const vs = createVariantScene({
  frame: { x: -8, y: -4.5, width: 16, height: 9 }, items, hysteresis: 0.05,
  variants: [
    { id: 'beside', when: { aspect: { gte: 1 } }, rules: s => equal(s.ref('Legend').left, s.ref('Chart').right.plus(0.4), { name: 'beside' }) },
    { id: 'below', when: { aspect: { lt: 1 } }, frame: { x: -4.5, y: -8, width: 9, height: 16 },
      rules: s => equal(s.ref('Legend').top, s.ref('Chart').bottom.plus(0.4), { name: 'below' }) },
  ],
});
const wide = vs.update({ width: 1920, height: 1080 });
const tall = vs.update({ width: 1080, height: 1920 });
console.log(wide.variant, tall.variant, tall.switched, tall.decision.basis);
console.log(JSON.stringify(vs.fresh({ width: 1080, height: 1920 }).rects) === JSON.stringify(tall.rects)); // equals a fresh solve
```

- **Metrics.** `readMetrics({ width, height, ...numbers })` is what `update` and `select` run on the metrics you pass. It returns a copy that adds `aspect` (width divided by height) and `orientation` (`'landscape'`, `'portrait'` or `'square'`, square meaning within 0.02 of an aspect of 1) when they are missing, and keeps any other number you added for conditions to read. A `width` or `height` that is not a positive finite number throws a `TypeError`. Call it yourself to see what the conditions will see: `readMetrics({ width: 1080, height: 1920 })` gives `aspect: 0.5625` and `orientation: 'portrait'`.
- **Conditions** are data: comparisons on named metrics (`{ aspect: { gte: 1 } }`, `{ width: { lt: 500 } }`, `{ metric: 'captionLines', gte: 3 }`), `{ orientation: 'portrait' }` (square is within 2 percent of 1), and `all`, `any`, `not`. A function also works and is reported as not portable. A missing metric makes its comparison false and is listed in the decision. Thresholds are exact: `gte: 1` holds at an aspect of exactly 1.
- **Ties, hysteresis, no match.** A variant that matches strictly is a candidate. The current variant stays while it still matches within `hysteresis` (a relative margin: `0.05` around `1` is `0.95` to `1.05`), unless a strictly higher `priority` variant matches strictly, so a size hovering at a threshold does not flap. Ties go to the higher priority, then to the earlier declaration, and the decision says so. With no match, `fallback` is `'original'` (the base layout, the default), a variant id or `'reject'` (`no-match`). `override(id)` forces a variant and is refused, with nothing changed, if it cannot be solved.
- **Beside versus below, caption band.** A variant has its own `frame`, `safe` and `rules`. `band: { side, size, ids }` reserves a caption band: those items are centered in it, the others solve in the remaining safe area, and a caption wider than the band is `infeasible`. `reflow: { id: rect }` measurements are used only when `allowReflow` is on (otherwise the failure says `reflowAvailable`).
- **No accumulation, rollback.** `update` always starts from the original measurements (`replaceContent` swaps in new or translated content, all or nothing), so repeated resizing returns to the same geometry. A failed switch returns `retained` and leaves the variant, the selection and the geometry as they were. `fresh(metrics)` solves independently for comparison. Ids and anchors are those of the original measurements.

## Bindings: keep relationships true during animation

`createBinding` is a placement **solver** in the shape of ecmanim's placement hook plus a lifecycle. It imports nothing from ecmanim and reads the problem the hook builds (frame, safe area, items in camera space, `stamp`).

```js
// runnable
import { createBinding } from '@johnhenry/constrain/ecmanim';
import { equal } from '@johnhenry/constrain';

const binding = createBinding({
  rules: { follow: (scene, ctx) => equal(scene.ref('Label').left, scene.fixed('Anchor').right + ctx.params.gap, { name: 'follow' }) },
  parameters: { gap: t => 0.2 + 0.1 * t }, // sampled once per logical time
});
const problem = { frame: { x: -7, y: -4, width: 14, height: 8 }, items: [
  { id: 'Anchor', rect: { x: -1, y: -1, width: 2, height: 1 }, movable: false },
  { id: 'Label', rect: { x: -5, y: -1, width: 2, height: 1 } },
] };
console.log(binding.evaluate(problem, { time: 1 }).placements[0].rect.x);  // 1.3
binding.evaluate(problem, { time: 1 });                                       // the same sample: not solved again
console.log(binding.stats.solves, binding.stats.skipped);                     // 1 1
binding.dispose(); binding.dispose();                                         // idempotent
console.log(binding.disposed, JSON.stringify(binding.retained));
```

With ecmanim: `attachPlacementHook(scene, { targets, ...binding.hookOptions() })`, or `binding.attach(attachPlacementHook, scene, { targets })` (one attachment at a time; `detach()` is idempotent). `binding.fingerprint` is the cache key ecmanim hashes into partial-movie segments: it changes with rules, pins, drivers, parameters and mode, and carries each rule's function source (pass `fingerprint` to cover values your functions close over).

| Need | Call |
| --- | --- |
| Hold the pose, then let go | `hold()` returns the last accepted pose every frame without solving and, when attached, calls the hook's `freeze()` (ecmanim restores the last accepted geometry in world space, so a camera pan does not move it); `unhold()` calls `unfreeze()`. Without a hook the held pose comes from the binding alone. `pause()` releases control: objects stay as the animation leaves them; `resume()` |
| Pin, unpin, change the driver | `pin(id, at)`, `unpin(id)`, `drive(rule, id)` (rules read `ctx.driver(rule)`; return no rules for a driver that is not `ctx.movable`) |
| Animation and a rule on one property | The rule writes absolute geometry after animation and wins while active. `yield(ids)` makes an object an obstacle so the animation wins; `reclaim(ids)` |
| Named rules | `rule`, `replaceRule`, `removeRule`, `enable`, `disable`, `rules()`. Unknown names are `unknown-rule` results |
| One consistent sample per time | Same inputs at the same logical time are solved once and cached (32 entries), so seeking back, looping and repeated reads agree. The logical time (`ctx.time`) **is** part of the key, so a rule or `solve` that reads it is never served a result from another time; ecmanim's `frameIndex` is not. For rules that depend only on the measurements and parameters, `timeIndependent: true` drops time from the key (a static pose at many times solves once) |
| Invalidation | Any change to `stamp` (fonts, camera), frame, geometry (transform, text), membership or rules solves again; `stats.lastInvalidation` says which. `invalidate()` forces it |
| Grouped objects | A target inside another movable target is carried by it and reported under `carried`, never solved twice |
| Failure | `mode: 'strict'` returns the failure (ecmanim's hook then retains its last valid geometry); `'last-valid'` returns the last accepted pose and marks the result `degraded` |
| Observe | `observe(ids \| predicate, fn)` is told only when the selected rectangles change; dispose the watcher (`Symbol.dispose` too). A throwing observer cannot break a frame |
| Try an edit | `simulate(fn)` and `transaction(fn)` check the edit against the last problem and restore everything if it no longer solves. The callback must be synchronous: an `async` callback or one returning a promise is `invalid-input`, and the api it received throws once the call has returned |
| Solve without touching it | `probe(problem, { time })` solves on a detached copy of the current rules: no cache, statistics, observers, pose or `lastResult` change, and a paused or held binding still answers its constrained values. `bakeBinding` uses it |
| Save and restore | `snapshot()` is plain JSON (names, flags, pins, drivers, yielded ids, pose); `restore(snapshot)` needs the same rule names registered |
| Release | `dispose()` or `using`: rules, observers, cache, the last problem and the hook handle are dropped (`retained` is all zero), later calls answer `detached` |

Checked against real ecmanim: `node tooling/ecmanim-capture.mjs <checkout> binding` records a binding inside `attachPlacementHook` over a recorded scene (an updater moving one label sideways while the rule stacks three with an animated gap), `tests/fixtures/ecmanim-binding.json`. `tests/ecmanim-hook-real.test.mjs` replays the real problems the hook built, checks the gap at every frame, that a seeked run equals the sequential one, bakes the result and replays it; with `ECMANIM_CHECKOUT` it also runs against a fresh capture.

## Time-dependent parameters (prototype)

`createTrack` and `createTimeline` are a **prototype**: tested and usable, thin, and not yet promised. See the [decision note](https://github.com/johnhenry/constrain/blob/main/docs/decisions/0003-time-dependent-parameters.md) for whether to make them public.

- **Tracks.** `createTrack([{ t, value, easing? }])` is a number over explicit timestamps. Easings: `linear`, `easeIn`, `easeOut`, `easeInOut`, `cubicInOut`, `backOut`, a function, and `hold` (keeps its own value until the next keyframe) or `step` (takes the next value at once). Two keyframes at one time are a jump: `value(t, { side: 'left' | 'right' })`. One keyframe is a constant; outside the range the ends hold (`extrapolate: 'reject'` throws a `RangeError` and `sample` fails with `domain`). `inverse(value)` lists **every** time the track equals a value (isolated times, constant intervals and tangent touches) and sets `ambiguous` only when the answer has more than one entry. A custom easing must return 0 at 0 and 1 at 1 (`invalid-input` otherwise: the value would jump at a keyframe). Asking for a `side` reads the limit from that side even at a single `hold` or `step` keyframe, and a reversed track pairs `track.value(t, { side })` with `reversed.value(start + end - t, { side: the other side })`. `values(times)` reads any list in any order; `reverse()` is the same track read backward.
- **Easing curves.** `easings` is the frozen table behind the names: for each name an object with `f(progress)` (0 to 1 in, 0 to 1 out, absent for `hold` and `step`) and `monotone`. `monotone: false` marks `backOut`, which overshoots and so can reach one value at two times: `inverse` lists every solution and sets `ambiguous` instead of picking one. Read `easings.easeInOut.f(0.25)` to preview a curve, or pass your own `f` as the `easing` of a keyframe or transition.
- **Timelines.** `createTimeline({ frame, items, parameters, arrangements, schedule })` evaluates a fresh scene for a time: parameters are sampled at that time, the active arrangement is the latest schedule entry at or before it. A switch without a transition jumps (`jumpAt` shows how much); with `transition: { duration, easing }` positions blend from the old arrangement to the new while both read the same parameters, so there is no jump at either end. A transition that starts before the previous one has finished blends from that one's in-progress value (blends nest), so overlapping transitions never jump. `freezeParameters: tf` reads parameters at `tf` (thaw by omitting it); `sample(times, { signal })` cancels between samples. Every evaluation is a pure function: forward, backward, shuffled and repeated seeks are identical, and the source items are never mutated (they may be deep-frozen).
- **Interpolating versus solving.** `compare(t0, t1)` checks interpolated positions against a real solve at each sample. For affine parameters with the same active rules they are equal (interpolate by the parameter's progress with `by: 'gap'` when it is eased). A clamp against a limit, a soft preference that saturates or an arrangement change inside the span makes interpolation an approximation, and `exact: false` with a note says so.
- **Trackers.** A track is a `value(t)` function, so `tracker.setValue(track.value(t))` works in ecmanim, and a track or any function of time goes straight into a binding's `parameters`, where it is sampled once per logical time.

## Stable label motion

Valid stills can flicker. `planLabelMotion` takes timed samples (labels with anchors, obstacles, optional `cut`) and picks a side assignment per sample from candidates the label placer can solve, minimising displacement plus transition costs: a **side switch** penalty, a **quadratic smoothness** term, a **soft speed limit** and a **minimum dwell** (all in time units). Strategies: `frame-local` (previous placement and `hysteresis` only), `lookahead` (a receding window of `window` samples, committing the first) and `sequence` (the whole list, optimal for this cost). Required readability beats soft continuity: a candidate that overlaps or leaves the safe area is never chosen. `metrics.objective` makes the strategies comparable (`sequence` never costs more than `frame-local`).

- **Start, stop, cuts, gaps.** The first sample is placed exactly with no history; the last is placed like any other. A sample with `cut: true` starts a new shot: no continuity cost crosses it. A sample no candidate can satisfy is `infeasible`: the previous placement is held (`holdOnInfeasible`, default) and continuity restarts after it. Labels may appear and disappear between samples; only labels present in both are compared.
- **Limits.** `limits.speed` is units per second and is a soft cost (an unreachable limit moves labels in ways you may not want: keep it above the anchor speed); `limits.acceleration` is reported in `metrics.limits`, not enforced.
- **Report.** `displacement`, `jitter` (a direction reversal whose step back undoes at least half of the previous step), `sideSwitches`, `overlapDuration`, acceleration, runtime, solves, candidates and heap change.
- **Measuring a plan you already have.** `measureMotion(samples, { limits, obstaclesOf })` computes the same report for any placed samples, whether `planLabelMotion` produced them or you did (for example a frame-by-frame plan you want to compare): `displacement`, `jitter` (also `reversals`), `sideSwitches`, `overlapDuration` (the time that starts at a sample where two labels, or a label and an obstacle from `obstaclesOf(index)`, overlap), `accelerationRms`, `perLabel`, and `limits` with every `speedExceeded` and `accelerationExceeded` entry. A sample marked `cut` or `infeasible` contributes no movement. `planLabelMotion` returns it as `metrics`, with runtime and solve counts added.
- **Determinism, cancellation, budget.** Candidates are enumerated in the order of `sides` and the labels' order, ties keep the lower index, and the same input gives the same plan. `signal` returns `cancelled`. `budget: { solves, ms }` that runs out returns `degraded: true` with `fallback`: later samples hold the last placement and are marked `skipped`; nothing is silently truncated (`maxCandidates` truncation is counted in `metrics.truncatedSamples`).
- **Clearance between samples.** `checkClearance({ paths, obstacles, clearance, frameRates })` keeps two things apart. `sampled` is what drawing frames at each rate (default 15, 30, 60) would show: **evidence, never proof**, because a crossing shorter than a frame is missed. `continuous` tests every straight segment between keyframes exactly and `assumes: 'linear-between-keyframes'`: a guarantee only if the renderer moves linearly between them. `motionPaths(plan)` turns a plan into paths. **Existence:** a path exists from its first to its last keyframe; a keyframe with `gap: true` starts a new run after the object was absent, and one with `cut: true` is a jump (the previous rectangle holds until its time). Nothing is interpolated across either, an object is judged only while it exists, a plain `rect` obstacle always exists and a `path` obstacle only within its keyframes. `motionPaths` marks gaps (a label missing from some samples) and cuts (a `cut` sample) for you. `proof` is `collision` or `clear-if-linear`, never a blanket guarantee.
- **Checked against ecmanim's own motion checks.** `node tooling/ecmanim-capture.mjs <checkout> motion` replays two plans of the same flickering scene (a wall that blocks the right side on even frames and the left on odd ones) on real labels and runs ecmanim's `inspectMotion` ([#206](https://github.com/johnhenry/ecmanim/issues/206)) on each. The frame-by-frame plan with no switch penalty (29 side switches) is flagged `side-flip` and `jitter`; the lookahead plan (0 switches) has no temporal problem and ecmanim's `clearanceProven` is true for it, while its own note repeats that clearance between frames is not proven. Fixture `tests/fixtures/ecmanim-motion.json`, test `tests/ecmanim-motion-real.test.mjs` (`ECMANIM_CHECKOUT` for a live capture).

Measure two placed samples, one label that moves three units in a second and switches side:

```js
// runnable
import { measureMotion } from '@johnhenry/constrain/ecmanim';

const samples = [
  { time: 0, placements: [{ id: 'Label', rect: { x: 0, y: 0, width: 2, height: 1 }, side: 'right' }] },
  { time: 1, placements: [{ id: 'Label', rect: { x: 3, y: 0, width: 2, height: 1 }, side: 'left' }] },
];
const metrics = measureMotion(samples, { limits: { speed: 2 } });
console.log(metrics.displacement === 3, metrics.sideSwitches === 1, metrics.limits.speedExceeded.length === 1);
```

## Bake and restore

`bakePlacements` writes accepted placements as plain, versioned data: `tracks[id] = { times, rects, gaps?, cuts? }` (`gaps` and `cuts` are indexes of keys that start a new run after the object was absent, or are a jump), the coordinate space, `source` (fingerprint, fonts, camera), `solver` (fingerprint, settings), `mode` (`frames`, or `keyframes` that keeps only what linear interpolation needs, within `tolerance` at the source samples) and, **apart from the samples**, the `authoring` you gave it.

```js
// runnable
import { bakePlacements, createBakedTrack, compareBake, unbake } from '@johnhenry/constrain/ecmanim';

const solveAt = t => ({ Label: { x: -3 + 2 * t, y: 0, width: 1, height: 0.5 } });
const authoring = { kind: 'rules', rules: [{ name: 'glide' }] };
const { bake } = bakePlacements({ times: [0, 0.5, 1, 1.5, 2], solveAt, source: { fingerprint: 'scene-v3', fonts: ['DejaVu Sans'] }, solver: { fingerprint: 'labels' }, mode: 'keyframes', authoring });
const track = createBakedTrack(bake, { inputs: { source: { fingerprint: 'scene-v3', fonts: ['DejaVu Sans'] } } });
console.log(bake.tracks.Label.times, track.at(1.25).rects.Label.x);       // two keyframes replay a straight glide
console.log(compareBake(bake, solveAt, { tolerance: 1e-9 }).ok);           // keyframes and midpoints
console.log(unbake(bake).authoring.rules[0].name);                         // the authoring comes back
console.log(unbake(bakePlacements({ times: [0], solveAt, source: { fingerprint: 's' }, solver: { fingerprint: 'x' } }).bake).reason); // no authoring: inverse-impossible
```

- **Replay needs no solver.** `at(t)` is random access in any order (linear, or `interpolation: 'step'`, between kept samples). **Existence:** an object exists from its first to its last sample, is gone in a gap (missing from a sample between two that have it) and is omitted, with its id in `absent`, at any time it does not exist: nothing is clamped before the first sample or interpolated across a gap. A sample marked `cut: true` (or a time in `cuts`) holds the previous rectangle until it and never interpolates across it, also in `keyframes` mode. `frame(i)`, `step(n)` (from between frames the first step lands on the neighbouring frame in that direction), `seek`, `play(dt)` and `pause()` give reverse, pausing and frame stepping, and `mergeBakes` combines bakes that play together (different objects) or one after another (the join is a gap, and every bake's `edits` are kept). **No double application:** `apply(t, { write, measure? })` writes absolute rectangles and skips objects already there, so applying twice, or seeking back and forth, never moves anything twice. While a baked track writes, `pause()` or `hold()` the live binding for those ids (or `yield` them) so only one of them writes.
- **Explicit invalidation.** Pass `inputs` (`source`, `fonts`, `camera`, `solver`, `solver.settings`, `space`) and every read compares them with what the bake recorded: a mismatch answers `stale-bake` (category `missing`) with `detail.changed`, never old geometry. `invalidate(reason)` marks it stale by hand and `rebake(bake, { solveAt, source })` repeats the recorded times and mode.
- **Restore is never inferred.** `unbake(bake)` returns the stored `authoring` and lists hand edits (`editBake`) as `discarded`; `rebake` does the same (`discarded`), or with `keepEdits: true` applies the edits again on top of the new bake. `editBake` refuses a new sample where the object does not move smoothly (outside its life, in a gap, across a cut). A bake without authoring, or a merged one, is `inverse-impossible`: rules cannot be recovered from samples. `bakeBinding(binding, { times, problemAt, source })` bakes what a binding places (every sample is solved with `binding.probe`: the live binding is not touched, and a paused or held binding bakes its constrained values) and stores `binding.snapshot()` as the authoring; `restoreBinding(binding, bake)` restores flags, pins, drivers and control on a binding whose rule builders are registered again.
- **Versioned like snapshots.** `checkBake` and `migrateBake` report `malformed` (with `detail.path`), `unknown-kind`, `unsupported-version` and `future-version` (never downgraded) and never throw on hostile data. Version 1 is the only version.
- **Compare.** `compareBake(bake, procedural, { tolerance, baked?, times? })` checks every kept sample time and the midpoints between them (where interpolation is exercised); pass `baked` to compare rendered measurements of both sides, for example projected bounds from ecmanim. A lossy bake is only guaranteed at the source samples (`times`), and the check shows the deviation between keyframes.
- **Failed bakes and cancellation.** A solver that fails or throws, or a `signal` that aborts, returns `bake-failed` or `cancelled` with the previous bake as `retained`; there is never a partial bake. `createBakeStore()` keeps the last good one.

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
