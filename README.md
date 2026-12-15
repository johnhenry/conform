# Constrain

**Declare relationships once. Edit from either direction.**

Constrain manages bidirectional numeric state in JavaScript. When someone trims a clip, changes its duration or moves the end time, the same equation keeps the three fields consistent. No paired change handlers or browser required.

[Try the live examples](https://johnhenry.github.io/constrain/) · [Workspace](https://johnhenry.github.io/constrain/workspace.html) · [Open the solver lab](https://johnhenry.github.io/constrain/extensions.html) · [Explore the API](https://johnhenry.github.io/constrain/api.html)

Use CSS for ordinary flow, responsive sizing, and one-way color derivation. Constrain is useful when someone can edit either end of a relationship. For example, resizing a caption can resize its photo, move the caption to preserve a gap, and keep both inside the canvas. The application decides how to render the result.

[Learning path](docs/README.md) · [TypeScript](docs/typescript.md) · [Choose a solver](docs/solvers.md) · [Expression reference](docs/expressions.md) · [Worker runners](docs/runners.md) · [Five solver examples and schemas](docs/specialized-solvers.md)

## Get started

```sh
npm install @johnhenry/constrain
```

The package is on npm as `@johnhenry/constrain`. It requires Node.js 26 or later (`engines.node` is `>=26.0.0`) and is an ES module. The examples below run as a local `.mjs` file, or in the browser through a bundler. Every entry point in the package `exports` map includes TypeScript declarations; see the [typed examples](docs/typescript.md) and [API signatures](https://johnhenry.github.io/constrain/api.html). The core solver runs in JavaScript with one runtime dependency.

Where things live: the [live demos](https://johnhenry.github.io/constrain/) run on GitHub Pages (the workspace, the solver lab, the API reference and the comparison pages); the written guides are in [`docs/`](docs/README.md) and are published with the rest of the family at [opensource.johnhenry.me/constrain](https://opensource.johnhenry.me/constrain/).

To work on the library itself, clone the repository:

```sh
git clone https://github.com/johnhenry/constrain.git
cd constrain
npm ci
```

For the full demo or a tarball, see [Build the demo](#build-the-demo).

### Entry points

Import only what you use. Optional engines load nothing until you import them.

| Import | What it is | Needs |
| --- | --- | --- |
| `@johnhenry/constrain` (same as `/model`) | The property model: layouts, scalar models, palettes, rules, history, snapshots | Nothing |
| `@johnhenry/constrain/nonlinear` | The opt-in nonlinear scalar solver (`nonlinear()`) | Nothing |
| `@johnhenry/constrain/recipes` | Alignment, spacing, containment, aspect ratio and spanning rules | Nothing |
| `@johnhenry/constrain/core` | A pure reducer over plain-JSON state and commands | Nothing |
| `@johnhenry/constrain/recording` | Record and replay edit logs | Nothing |
| `@johnhenry/constrain/commands` | Command descriptions and presets for generated controls | Nothing |
| `@johnhenry/constrain/sync` | One writer and read-only followers over a channel or port | A transport you provide (MessagePort, BroadcastChannel, ...) |
| `@johnhenry/constrain/ecmanim` | [Measured 2D compositions](#measured-2d-compositions): placement, labels, repairs, motion, baking | Nothing at runtime; ecmanim produces the measurements |
| `@johnhenry/constrain/window-algebra` | [Linked floating windows](#linked-floating-windows) | `@johnhenry/window-algebra` 0.3 or later, an optional peer |
| `@johnhenry/constrain/extensions` | `createRunner` for your own worker | A browser or bundler that supports module workers |
| `@johnhenry/constrain/extensions/geometry` | Packing, quadratic and distance solvers in Rust/WASM | Module workers; the WASM files ship in the package |
| `@johnhenry/constrain/extensions/diagram` | Graph layout and routing | `elkjs` (optional peer) and module workers |
| `@johnhenry/constrain/extensions/physics` | Rapier simulation | `@dimforge/rapier2d-compat` (optional peer) and module workers |

The [packaging notes](docs/packaging.md) say what each optional engine needs and how to pack the standalone solvers.

## Start with numeric values

```js
import { constrain, equal } from '@johnhenry/constrain';

const model = constrain({ width: 100, height: 50 });
const { width, height } = model.refs;
model.add(equal(width, height.times(2)));
model.edit(height, 80);
console.log(model.values); // { width: 160, height: 80 }
```

Pass settings as a second argument, for example `constrain({ volume: 50 }, { bounds: { volume: { min: 0, max: 100 } } })`. Use `constrain.from(snapshot)` to restore saved values and rules. The equivalent `createModel({ values, bounds, solver })` and `createModel.from(snapshot)` remain available. Layouts and palettes use `createLayout` and `createPalette`.

## Let either field lead

```js
import { constrain, equal, atMost } from '@johnhenry/constrain';

const model = constrain({ celsius: 20, fahrenheit: 68 });
const { celsius, fahrenheit } = model.refs;
model.add(equal(fahrenheit, celsius.times(9).dividedBy(5).plus(32)));
const stop = model.subscribe(console.log);
model.edit(fahrenheit, 212); // { celsius: 100, fahrenheit: 212 }
model.edit(celsius, 0);      // { celsius: 0, fahrenheit: 32 }
stop();

model.add(atMost(celsius, 100, { name: 'Dial maximum' }));
model.edit(celsius, 120);
console.log(model.explain(celsius));
// { requested: 120, accepted: 100, limitedBy: ['Dial maximum'] }
```

| Write | Meaning |
| --- | --- |
| `start.plus(duration)` | End time |
| `end.minus(start)` | Duration |
| `width.times(2)` | Double the width |
| `width.dividedBy(2)` | Half the width |

Addition and subtraction accept constants or expressions. By default, multiplication and division take numeric constants. A zero constant divisor throws. For variable factors or divisors, choose the [optional local solver](#multiply-two-editable-values). These methods create new expressions. JavaScript arithmetic operators do not build constraints.

## When to use arrays

| Intent | Call |
| --- | --- |
| Pass a collection | `sum([a, b, c])`, `share([a, b])`, `weightedSum([a, b], [2, 1])` |
| Give each argument a distinct role | `equal(a, b)`, `between(x, 0, 100)`, `spaced(markers, 10)` |
| Set optional behavior | Put options last, as in `ordered(markers, { gap: 2 })` |
| Compose rules | `model.add(a, b)`, `model.replace(handle, [a, b])` and `prefer(a, [b, c])` accept rules and nested groups |

```js
import { constrain, equal, prefer } from '@johnhenry/constrain';

const model = constrain({ x: 0, y: 0 });
const { x, y } = model.refs;
const a = equal(x, 10);
const b = equal(y, 20);
const result = model.add(prefer(a, b, { strength: 'medium' }));
// Equivalent to model.add(prefer([a, b], { strength: 'medium' })).
console.log(result.values); // { x: 10, y: 20 }
```

`prefer(a)` returns one rule. An array or multiple rule arguments return a flat array, even for `prefer([a])`. Only `prefer` takes a trailing preference object when composing rules. Pass its result directly to `add` or `replace`. Arithmetic, collection and relationship helpers reject extra arguments. Unknown rule options throw a TypeError.

## Describe a group

```js
import {
  constrain, equal, ordered, evenlySpaced, prefer, between
} from '@johnhenry/constrain';

const track = constrain({ start: 0, cue: 15, end: 30 });
const markers = track.variables(['start', 'cue', 'end']);
const { start, end } = track.refs;
const rules = track.add(
  equal(start, 0),
  between(end, 10, 120),
  ordered(markers, { gap: 2 }),
  prefer(evenlySpaced(markers), { name: 'Center cue' })
);
if (!rules.ok) throw new Error(rules.message);
track.transaction(m => m.edit(end, 60), { name: 'Extend track' });
console.log(track.values); // { start: 0, cue: 30, end: 60 }
console.log(track.inspect('cue'), track.undoLabel);
```

| Intent | Expression or rule |
| --- | --- |
| Project nested references | `select(items, 'style.opacity')` |
| Reverse a sign or interpolate | `offset.negated()`, `lerp(start, end, 0.25)` |
| Aggregate | `average(values)`, `weightedSum(values, weights)`, `weightedAverage(values, weights)` |
| Allow a tolerance | `within(playhead, cue, 0.5)` |
| Set a fixed gap or reflect about a point | `spaced(markers, 5)`, `mirror(left, right, center)` |
| Maintain relative sizes | `proportional([width, height], [16, 9])` |
| Fix a sum independently of ratios | `total(parts, 100)` |

These helpers compose with the same rule handles and history across layouts, palettes and scalar models. [Collection semantics and diagnostics](docs/model.md#collections-and-diagnostics)

## Multiply two editable values

`product([width, 2, 3])` is affine. When both dimensions are editable, select the optional solver explicitly. [Try the rectangle demo](https://johnhenry.github.io/constrain/#products).

```js
import { createModel, equal, product, proportional } from '@johnhenry/constrain';
import { nonlinear } from '@johnhenry/constrain/nonlinear';

const rectangle = createModel({
  values: { width: 12, height: 6, area: 72 },
  solver: nonlinear()
});
const { width, height, area } = rectangle.refs;
rectangle.add(
  equal(area, product([width, height])),
  proportional([width, height], [2, 1])
);
const result = rectangle.edit(area, 200);
if (result.ok) console.log(result.values); // width 20, height 10, area 200
else console.warn(result.reason, result.message);

const restored = createModel.from(rectangle.snapshot, { solver: nonlinear() });
```

The experimental scalar solver also supports `x.times(y)`, `x.dividedBy(y)`, `x.squared()`, `x.sqrt()`, `x.abs()`, `min(values)`, `max(values)`, `clamp(x, lo, hi)` and `hypot(values)`. It follows a local branch, so the starting values matter. An accepted edit can fall short of its target. A failed search preserves the last accepted state. [Limits and failure modes](docs/model.md#local-nonlinear-expressions)

## Manage edits

- `model.subscribe(celsius, render)` watches one value. Call its returned function to unsubscribe. For scoped observation use `using subscription = model.observe(render)`.
- `model.simulate(m => m.edit(celsius, 80))` runs the callback you would give `model.transaction(fn, { name })` and always rolls back, returning the candidate or failure. `transaction` groups successful mutations into one undo step and rolls back on failure. See [Editing state](docs/lifecycle.md#make-changes-safely).
- `disable(handle)` and `enable(handle)` suspend and restore rules. `explain(ref)` checks individual rules by replaying a limited edit. Built-in bounds and jointly binding rules can leave the list empty.
- `createModel.from(model.snapshot)` restores a detached model. Layouts and palettes have matching factories. `clone()` branches from current state. `reset()` restores the initial state.
- `using edit = model.beginEdit(celsius)` cancels an uncommitted gesture on scope exit. Use explicit commit or cancel across UI events.
- `model.subscribe(celsius, render, { schedule: createFrameScheduler() })` paints once per frame with the latest value; without `schedule` listeners run synchronously as before. See [Deliver once per frame](docs/lifecycle.md#deliver-once-per-frame).
- `model.undo({ where: { path: 'celsius' } })` goes back through the nearest step that touched a path, label, rule or category and takes the steps after it with it; `canUndoWhere`, `history`, `dirty`, `markSaved()` and `history: false` or `{ limit }` complete it. See [Travel through history](docs/lifecycle.md#travel-through-history).
- `@johnhenry/constrain/core` holds the same model as plain data for reducers, workers and reproducible edits: `reduce(state, { type: 'edit', target: 'celsius', value: 20 })`. See the [pure core](docs/core.md).
- `recordEdits(model)` from `@johnhenry/constrain/recording` keeps a session as a portable log (assigned rule IDs, transactions, gestures, undo and redo) that replays on the core, becomes a bug-report fixture and can be redacted. See [record and replay](docs/recording.md).
- `describeCommands(state)` and `definePreset` from `@johnhenry/constrain/commands` describe the edits a state supports, with choices and disabled reasons, and apply named, parameterized presets as ordinary commands. See [commands](docs/commands.md).
- `hostSync` and `joinSync` from `@johnhenry/constrain/sync` keep a read-only inspector in step with one authoritative editor over a MessageChannel, BroadcastChannel or your own transport. See [sync](docs/sync.md).

[Lifecycle, persistence and vanilla JS, React, Vue and Svelte integration](docs/lifecycle.md) · [Measured edit costs, bundle size and tradeoffs versus direct Kiwi](docs/benchmarks.md)

## Keep a caption attached to a photo

```js
import { createLayout, equal, share } from '@johnhenry/constrain';

const layout = createLayout({
  bounds: { width: 760, height: 420 },
  objects: {
    photo:   { x: 32,  y: 60, width: 140, height: 90 },
    caption: { x: 196, y: 60, width: 140, height: 80 },
  },
});

const { photo, caption } = layout.refs;
const linked = layout.add(
  share([photo.width, caption.width]),
  equal(caption.left, photo.right.plus(24)),
);
if (!linked.ok) throw new Error(linked.message);

layout.edit(photo.width, 180);
console.log(layout.values.caption.width); // 180
console.log(layout.value(caption.left.minus(photo.right))); // 24
```

**References describe relationships. Values are numbers.** `const { refs } = layout` gives you every named object. `refs.photo.right` is the same expression as `layout.variable('photo.right')`. You can also resolve a name or the original registered object with `layout.object(target)`. Read `layout.refs` again after adding or deleting objects. The canvas is available separately as `layout.container`.

To render an object, read its `x`, `y`, `width`, and `height` from `layout.values`. Apply those values in pixels to an absolutely positioned element inside a relatively positioned container, or draw them in SVG or Canvas. Constrain leaves the original input objects and DOM untouched.

## Choose a rule

| Goal | Example |
| --- | --- |
| Match dimensions or align edges | `share([photo.right, caption.right])` |
| Specify an exact relationship | `equal(caption.top, photo.bottom.plus(12))` |
| Set a minimum or maximum | `atLeast(photo.width, 100)`, `atMost(photo.width, 400)` |
| Divide a budget with preferred proportions | `distribute([photo.width, caption.width], { total: 600, min: 80, ratio: [2, 1] })` |
| Build a sum | `equal(sum([photo.width, caption.width, 24]), 600)` |

These are independent alternatives. Import the functions you use from `@johnhenry/constrain`. Affine expressions support `plus` and `minus` with numbers or expressions, and `times` and `dividedBy` with numeric constants. References must belong to the same model.

Required rules and bounds must hold. For preferences, pass a final options object such as `{ strength: 'weak', weight: 2 }`. Strong preferences precede medium, then weak. Edits are strong preferences, so always read the accepted values. Distribution requires the sum and bounds while treating the ratio as a preference. Equally good solutions can move different objects.

### Recipes and atomic changes

This example continues from the photo layout. Replace its two rules together, then try an impossible change.

```js
import { equalWidth, rightOf } from '@johnhenry/constrain/recipes';

const replacement = layout.replace(linked.handle, [
  equalWidth([photo, caption]),
  rightOf(caption, photo, { gap: 32 }),
]);
if (!replacement.ok) throw new Error(replacement.message);

const rejected = layout.add(equal(photo.width, 1000));
if (!rejected.ok) console.log(rejected.reason); // infeasible
console.log(layout.value(caption.left.minus(photo.right))); // 32

layout.remove(replacement.handle);
layout.undo(); // Restore both relationships together.
```

Collection recipes take an array. Directional recipes take the subject, reference, and options. Pass multi-rule recipes such as `centerOn(photo, layout.container)` directly to `add` or `replace`. Nested groups share a handle and one undo step. Parameterized forms (`align`, `matchSize`, `adjacent`, `inside`, `centerIn`, `aspectRatio` and `span`) cover the rest; `span` states whether it needs a fixed order or the nonlinear solver. See the [recipe guide](docs/recipes.md).

Malformed constructors and rule descriptors can throw. A rejected mutation returns `{ ok: false, outcome: 'rejected', reason, category, message, values }` and preserves the accepted model; an accepted one returns `ok: true`, an `outcome` of `applied`, `adjusted` or `unchanged`, the accepted `values` and the requested-versus-accepted `edits` ([result guide](docs/lifecycle.md#read-the-result)). To resize from one edge, pass an edit intent such as `layout.edit(photo, { x: 60 }, { preserve: 'right' })` ([edit intent](docs/model.md#edit-intent-and-resize-anchors)). Validate saved designs with `checkSnapshot`, `migrateSnapshot` and `restoreSnapshot`, and compare them with `diffSnapshots` ([snapshots](docs/lifecycle.md#validate-and-migrate-untrusted-snapshots)). For a drag, call `beginEdit(target)`, preview changes with `update`, then `commit()` once or `cancel()`. Property gestures accept numbers. Object gestures accept patches. Use `canUndo`, `canRedo`, `undo()`, and `redo()` for history.

## Numeric models

[Move a timeline cut](https://johnhenry.github.io/constrain/#timeline) while keeping two clips adjacent and the sequence exactly 12 seconds long.

```js
import { constrain, equal, atLeast } from '@johnhenry/constrain';

const timeline = constrain({
  intro: { duration: 5 }, outro: { start: 5, duration: 7 },
});
const { intro, outro } = timeline.refs;
timeline.add(
  equal(intro.duration, outro.start),
  equal(outro.start.plus(outro.duration), 12),
  atLeast(intro.duration, 1),
  atLeast(outro.duration, 1),
);
timeline.edit('outro.start', 8);
console.log(timeline.values.outro.duration); // 4
```

Nested references mirror the shape of `values`. The same model works for budget allocations and audio envelope durations. Scalar schemas are fixed at construction. See [model limits and migration](docs/model.md).

## Color relationships

[Edit the palette](https://johnhenry.github.io/constrain/#colors) to see a hue complement and shared chroma update together.

```js
import { createPalette, share } from '@johnhenry/constrain';
import { complementary } from '@johnhenry/constrain/recipes';

const palette = createPalette({ colors: {
  brand:  { lightness: .65, chroma: .08, hue: 30 },
  accent: { lightness: .65, chroma: .08, hue: 210 },
} });
const { brand, accent } = palette.refs;
palette.add(complementary(accent, brand), share([brand.chroma, accent.chroma]));
const result = palette.edit(brand, { hue: 70, chroma: .06 });
if (result.ok) console.log(palette.css(accent)); // OKLCH with a 250° hue
```

Lightness and alpha range from 0 to 1. Chroma is nonnegative. Hue stays unwrapped until CSS serialization. By default an out-of-sRGB candidate is rejected with reason `domain` (category `conflict`) and leaves the whole patch unapplied. The solver does not search for a different in-gamut solution or guarantee readable contrast. [Color policies and limitations](docs/colors.md)

## Specialized solvers

The three worker adapters can also be [packed independently](docs/packaging.md#standalone-solvers) with `npm run pack:solvers`. No npm publication is required.

The [Solver lab](https://johnhenry.github.io/constrain/extensions.html) has five independent editors. JSON changes run after a 400 ms pause unless you turn off auto-run. JavaScript drafts require **Run code**. Run only trusted code. Failed runs retain the last accepted preview.

| Problem | Runner and import suffix | Result |
| --- | --- | --- |
| [Rectangle packing](https://johnhenry.github.io/constrain/extensions.html#packing) | `createGeometryRunner` from `/extensions/geometry` | Feasible placement or a search outcome |
| [Graph routing](https://johnhenry.github.io/constrain/extensions.html#diagram) | `createDiagramRunner` from `/extensions/diagram` | ELK node positions and connector routes |
| [Quadratic preferences](https://johnhenry.github.io/constrain/extensions.html#quadratic) | `createGeometryRunner` from `/extensions/geometry` | Weighted least-squares optimum under linear constraints |
| [Distances and angles](https://johnhenry.github.io/constrain/extensions.html#nonlinear) | `createGeometryRunner` from `/extensions/geometry` | Local fit within tolerance or an unresolved search |
| [Physics](https://johnhenry.github.io/constrain/extensions.html#physics) | `createPhysicsRunner` from `/extensions/physics` | Rapier simulation with optional playback frames |

Worker calls return promises. Check the outcome status and validate the result before drawing it. A timeout returns `unknown`. A new run on the same runner cancels its predecessor.

```js
import { createGeometryRunner } from '@johnhenry/constrain/extensions/geometry';

const solve = async model => {
  using runner = createGeometryRunner();
  return await runner.run(model, { timeoutMs: 5000 });
};
```

Keep the `await` inside the scope so disposal happens after the run completes. Use explicit `dispose()` for runners retained across UI events or when your runtime lacks `using` support. See [solver inputs, playback, and disposal](docs/solver-lab.md).

## Linked floating windows

If you use [Window Algebra](https://github.com/johnhenry/window-algebra) 0.3 or later, `@johnhenry/constrain/window-algebra` links floating windows through its geometry policies: equal widths, aligned tops and a fixed gap, bidirectional, with native size limits respected and impossible placements refused whole, in groups of up to 6 windows. The links live in Window Algebra's own state (its extension-data slot), so they are saved, undone and replayed with the workspace. It is optional (Window Algebra is an optional peer dependency, and Node 26 or later is required, as everywhere in this package).

```js
import { createWindowManager } from '@johnhenry/window-algebra';
import { floatingWindows } from '@johnhenry/constrain/window-algebra';

const floating = floatingWindows({ stage: { width: 1280, height: 720 } });
const wm = createWindowManager({ policies: floating.policies, extensionData: floating.extensionData, history: true });
const connection = floating.connect(wm);

connection.add({ id: 'planets', members: ['earth', 'mars'], gap: 24 }); // one undo step, Mars moves into place
wm.resize('earth', { width: 500 });                                     // Mars becomes 500 wide
```

Groups, one-gesture bypass, reflow when the desktop resizes, history and saved workspaces are in [the guide](docs/window-algebra.md); the [Windows page](https://johnhenry.github.io/constrain/windows.html) is the live comparison with Earth and Mars. Persistent snapping (`createSnap`), the overlay and inspector (`createLinkOverlay`, `explainEdit`), automatic groups and conditional activation (`createGroups`) are in the same guide, and the [Compare page](https://johnhenry.github.io/constrain/compare.html) puts an editor, a live preview and a console on a desktop with and without relationships. Compatibility with Window Algebra is checked by `npm run compat` ([how](docs/compatibility.md)).

## Measured 2D compositions

[ecmanim](https://github.com/johnhenry/ecmanim) measures text and bounds in a scene; `@johnhenry/constrain/ecmanim` places what it measured. The adapter converts ecmanim's centered, Y-up rectangles to a layout and back, pins every measured size, solves, and returns a plan before anything moves. It reads measurements structurally and never imports ecmanim, which is optional.

```js
// runnable
import { createScene, applyPlan } from '@johnhenry/constrain/ecmanim';
import { above } from '@johnhenry/constrain/recipes';

const frame = { x: -7.111, y: -4, width: 14.222, height: 8 }; // Y up, centered, as ecmanim measures
const scene = createScene({ frame, items: [
  { id: 'Title#1', rect: { x: -3, y: -3.5, width: 6, height: 1 } },
  { id: 'Chart#2', rect: { x: -3, y: 0, width: 6, height: 3 } },
] });
scene.add(above(scene.ref('Chart#2'), scene.ref('Title#1'), { gap: 0.25 })); // the chart sits above the title
const world = new Map(Object.entries(scene.measured)); // stands in for the live scene
console.log(applyPlan(scene.plan(), { measure: id => world.get(id), write: (id, rect) => world.set(id, rect) }).ok);
```

The [guide](docs/ecmanim.md) covers anchors, collision-free placement, crowded labels with leader lines, reversible repairs, variants across aspect ratios, bindings for animation, stable label motion and baked placements. The rules the three libraries share (rectangles, coordinate spaces, failures) are in the [shared contract](docs/shared-contract.md).

## Build the demo

A fresh checkout needs the generated geometry worker assets for the full site build. With stable Rust, rustup, and Cargo installed, run the following after `npm ci`.

```sh
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version 0.2.126 --locked
npm run build:extensions
npm run dev
```

Open [the local workspace](http://127.0.0.1:4173/workspace.html). The [Start page](http://127.0.0.1:4173/) updates as you edit values. The [API reference](http://127.0.0.1:4173/api.html) describes the methods. The [workspace guide](docs/editor.md) covers gestures, conflict recovery, and editable code.

`npm run build` writes the production site to `site/dist/`. Pushes to `main` deploy the site to GitHub Pages. To consume the library elsewhere, run `npm pack` after building the extensions, then install the resulting tarball in the consuming project. Diagram and physics consumers need the optional peers `elkjs` and `@dimforge/rapier2d-compat` respectively. [Packaging details](docs/packaging.md)

## Verify

```sh
npm test
npm run test:types
npx playwright install chromium firefox webkit
npm run build:extensions
npm run build
npm run check:branding
CONSTRAIN_TEST_PRODUCTION=1 npm run test:browser
```

[Full API reference](https://johnhenry.github.io/constrain/api.html#reference) · [Documentation index](https://github.com/johnhenry/constrain/blob/main/docs/README.md) · [MIT license](LICENSE)
