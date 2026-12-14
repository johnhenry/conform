# Property model API

Import `createLayout`, `share`, `distribute`, `equal`, `atLeast`, and `atMost` from `@johnhenry/constrain`. This is the primary geometry API. It uses the JavaScript affine engine, including its dependency; it is not the earlier dependency-free graph solver.

```js
import {createLayout, share, equal} from '@johnhenry/constrain';
const original = {x:32,y:60,width:140,height:90};
const layout = createLayout({bounds:{width:760,height:420},objects:{
  photo:original, caption:{x:196,y:60,width:100,height:80},
}});
const photo = layout.object(original);
const caption = layout.object('caption');
layout.add(share([photo.width, caption.width]),
  equal(caption.left, photo.right.plus(24)));
layout.edit(photo.width, 180);
console.log(layout.values);
```

## References and ownership

`layout.object(nameOrOriginalObject)` returns x/y/width/height expressions plus left/top/right/bottom/centerX/centerY. Left/top alias x/y; other edges and centers are derived expressions. `.plus()` and `.times()` build affine expressions. References are not selectors, numbers, or DOM elements. Names and original objects both work for edits and deletion. Do not mix references from different layouts. Deleted references remain invalid if a name is reused; undo restores the old identity. `layout.container` references fixed canvas geometry; change it with `resize`.

## Geometry types and names

Three structural types describe geometry. Each defaults to numbers, and `T` changes what the fields hold:

| Type | Fields | Where it appears |
| --- | --- | --- |
| `Point<T = number>` | `x`, `y` | Diagram route points; the position half of a `Rect` |
| `Size<T = number>` | `width`, `height` | `createLayout({ bounds })`; `Partial<Size>` for `layout.resize` patches |
| `Rect<T = number>` | `x`, `y`, `width`, `height` | `objects`, `addObject`, `layout.values`; `Partial<Rect>` for `layout.edit` patches |

`layout.object(name)` and `layout.refs.name` are read-only `Rect<Expression>` values with derived edges and centers added: `left` (= `x`), `top` (= `y`), `right`, `bottom`, `centerX`, `centerY`. The same names appear in paths such as `'photo.right'`, and `layout.container` has them too. The vocabulary is fixed:

- **Axes:** `x` is horizontal, `y` is vertical, both measured from the top-left of the container. Layouts do not flip for right-to-left writing; `left` always means the smaller `x`.
- **Dimensions:** `width` and `height`. A resize patch accepts only these two.
- **Edges and centers:** `left`, `top`, `right`, `bottom`, `centerX`, `centerY`. They are read-only references for use in rules. You cannot edit one directly; edit `x`, `y`, `width` or `height`, or add a rule on the edge.
- **Inset:** `createLayout({ inset })` is one number, the minimum distance between every object and the container edge on all four sides. There is no per-side inset type yet. When one is added it will be named `Insets<T>` with the keys `top`, `right`, `bottom` and `left`, matching Window Algebra. `minSize` is the minimum `width` and `height`.
- **Corners:** not exposed. Combine an x edge with a y edge, such as `right` with `bottom`.

All numeric geometry must be finite numbers within the model limit. CSS lengths such as `'12px'`, `'50%'` and `'2rem'`, numeric strings, `null`, `NaN` and objects with `valueOf` are rejected: constructors throw `TypeError`, and mutations return `{ ok: false, reason: 'invalid' }` without changing the model. Resolve CSS units in your own code, with a measured layout, before passing numbers in.

### Coordinate convention

`Point`, `Size` and `Rect` are structural only. They carry no units, origin, space, anchor or timestamp, and Constrain assigns none beyond this one rule for layouts: a layout's numbers are **unit-less solver coordinates** in one plane whose origin is the container's top-left corner, **x grows right and y grows down**, and a `Rect`'s `(x, y)` is its **minimum-coordinate corner** with `width` and `height` of at least zero. In a Y-down space such as a layout, that corner is the top-left. `top` is therefore the smaller `y`, and `bottom` the larger. This is the one rule shared with Window Algebra and ecmanim ([ecmanim#200](https://github.com/johnhenry/ecmanim/issues/200)); in a Y-up space the minimum corner would be the bottom-left, so convert such rectangles before solving.

The structural label `CoordinateSpace = { name, units, origin, yAxis }` is exported so a measurement or resolved rectangle can say which space it is in. A layout is the **`container`** space: `{ name: 'container', units: 'solver', origin: 'top-left', yAxis: 'down' }`. Constrain never reads or writes this label; it is documentation an adapter can carry. Space names are not reused across the three libraries: Window Algebra has `stage`, `output`, `viewport` and `desktop`, ecmanim has `local`, `world`, `camera` and `frame`, and Constrain has `container`. Nothing is pinned to pixels. Layouts work in any unit, as long as the numbers stay finite and within the model limits.

Anything else is the caller's job to convert before and after solving, and to state separately: a scene that is centered and Y-up, a stage that is right-to-left, a world, camera or viewport space, an anchor other than top-left, and the time a measurement was taken. An adapter normalizes its source rectangles to this convention, solves, and maps the accepted rectangles back; the structural types alone do not make positions from different conventions interchangeable.

Measurements and references are separate things. A measurement is an immutable numeric `Rect` (what you pass to `createLayout`, `addObject` or `edit`, and what `layout.values` returns as a detached copy). A reference is a read-only `Rect<Expression>` that is only meaningful to the layout that issued it. Pin a measured size with a required rule, such as `equal(ref.width, measured.width)`; do not treat a reference as data.

The names match Window Algebra's `Point`, `Size` and `Rect` ([johnhenry/window-algebra#21](https://github.com/johnhenry/window-algebra/issues/21)), so numeric rectangles can pass between the libraries. Deliberate differences: Window Algebra also exports `Insets<T>` and logical (inline/block) edges for right-to-left stages and has stage, output, viewport and world spaces, while Constrain exposes only physical edges and one numeric `inset`, because a layout is solved in a single left-origin plane and the caller converts spaces. Window Algebra's `center(rect)` returns a point; Constrain's `centerX` and `centerY` are separate expressions so they can be used in rules. Constrain does not depend on Window Algebra and does not import it.

## Equality versus allocation

`share([a.right,b.right,c.right])` requires all values to be equal. Cross-axis sharing is legal: `share([a.width,b.height])`. Every group has one removable ID, even when it expands into several equations.

`distribute([a.width,b.width,c.width], {total:600,min:80,ratio:[2,1,1]})` requires a sum and member bounds, then prefers adjacent normalized widths to agree. The same operation works for height or other expressions. Total may reference the container. Minimum/maximum values can be scalars or arrays; maximum is optional. Default ratio is all ones. Ratios are preferences, so an active edit or stronger constraint can override them. Use `replace(handle, newDescriptor)` to change the group atomically. Failure leaves the previous group intact.

## From a rule to a diagnostic

| Type | Where to get it | What to do with it |
| --- | --- | --- |
| `Rule` | `equal`, `share` or a recipe returning one rule | Pass the original descriptor to `add` or `replace` |
| `RuleGroup` | A rule or nested array of rules | Install the group atomically |
| `Handle` | A successful add or replacement | Enable, disable, replace or remove the installed group |
| `StoredRule` | `model.rules` or `model.snapshot.rules` | Read the stored ID, operands and strength |
| `InspectedRule` | `model.inspect(target).constraints` or `model.rulesFor(target)` | Check activity, satisfaction and residual at the current values |

A handle may cover several IDs. A stored rule describes one installed rule. To change it, construct a fresh descriptor and call `replace`. See the [typed example](typescript.md#distinguish-rules-results-and-handles).

## Editing policy

All geometry solves together. Required rules and bounds must hold. Explicit strong, medium, and weak tiers optimize normalized weighted absolute error in that order. An edit is a strong preference, and can compete with explicit strong rules. After explicit preferences, the solver preserves sizes, then positions. It freezes each tier’s optimum before considering the next. Equal-cost solutions do not guarantee which unrelated object moves. Add required rules when a particular placement matters.

`edit(object, patch)` accepts x/y/width/height together; `edit(expression, number)` also supports derived coordinates. `beginEdit(target)` provides update/commit/cancel, with one undo step per changing gesture. Ordinary mutations throw during an open gesture. Successful changing operations retain up to 100 undo entries; rejected/no-op operations do not add entries. `values` and `snapshot` are detached copies.

## Edit intent and resize anchors

An edit patch is a strong preference. Left alone, the solver keeps every object's size and then its position, so dragging a left edge by editing `x` moves the object and the right edge goes with it. To resize from one edge, say what must hold still. `edit(target, patch, intent)` and `beginEdit(target, intent)` take an optional `intent`, a closed set of temporary preferences:

| Option | Effect |
| --- | --- |
| `preserve` | One name or an array from `left`, `right`, `top`, `bottom` (edges), `centerX`, `centerY` (centers) and `width`, `height` (dimensions). Each keeps the value it had before the edit |
| `aspect` | `true` keeps the object's current width to height ratio. A number is a ratio to hold, width divided by height |
| `axis` | `'x'` locks `y` and `height`, `'y'` locks `x` and `width`. Patch keys on the locked axis are dropped, never edited, and listed in the result's `ignored` as `{ path, requested }`; the matching `preserve` entries keep the rest of the object still |

```js
// Drag the left edge: the right edge stays put when it is feasible.
layout.edit(photo, { x: 60 }, { preserve: 'right' });
// Top-left corner: the opposite corner is the anchor.
layout.edit(photo, { x: 60, y: 70 }, { preserve: ['right', 'bottom'] });
// Resize about the center.
layout.edit(photo, { width: 300, height: 200 }, { preserve: ['centerX', 'centerY'] });
// Keep the ratio while one dimension is dragged.
layout.edit(photo, { width: 300 }, { aspect: true });
```

| You want | Use |
| --- | --- |
| Drag the left, right, top or bottom edge | `preserve` the opposite edge |
| Drag a corner | `preserve` the two opposite edges |
| Resize about the center | `preserve: ['centerX', 'centerY']` (one entry for one axis) |
| Move without resizing | `preserve: ['width', 'height']` |
| Constrain a gesture to one axis | `axis` |
| Keep the shape | `aspect` |

**Precedence**, strongest first: required rules and built-in limits (stage, inset, minimum size) → the edit targets themselves and explicit `strong` rules → the intent → explicit `medium` and `weak` rules → size stays → position stays. An intent therefore wins over soft rules while the edit is solved, and loses to anything above it; the model's own rules apply again on the next edit. Intent rows share one tier with equal weight, so list only compatible entries: if you preserve `left`, `right` and `width` while editing `width`, the solver accepts an equal-cost compromise.

**When preserving is impossible.** An intent is never an error. The solver gets as close as the stronger constraints allow. The result carries `intent`, one entry per preference with `preferred`, `accepted` and `honored`, so you can tell a left drag that kept its right edge from one stopped by the stage:

```js
const stopped = layout.edit(photo, { x: -300 }, { preserve: 'right' });
// x stops at the inset, the right edge still holds: honored true, outcome 'adjusted'
const grown = layout.edit(photo, { width: 900 }, { preserve: 'centerX' });
// the stage cuts the width off, so the center cannot hold: honored false
```

**Same semantics everywhere.** The options work identically in direct edits, inside `simulate` and `transaction` callbacks, and in gestures. A gesture measures anchors at its start, not at the previous update, so repeated updates do not drift. `update(patch, intent)` replaces the gesture's intent for that update only, which suits a modifier key pressed mid-drag.

**Nothing is stored.** Intent rows exist for one solve. They never appear in `snapshot.rules`, `model.rules`, history or `explain` records, and they are gone after commit, cancel (including disposal with `using`), rejection and `simulate`. A later edit starts clean and never inherits a previous gesture's modifiers. An invalid intent rejects the edit with `invalid-input` (or throws from `beginEdit`, like an unknown target).

**Gesture options compared with Window Algebra.** [window-algebra#30](https://github.com/johnhenry/window-algebra/issues/30) lists axis locking, centered versus opposite-edge resizing, aspect preservation and snapping. The first three map onto `axis`, `preserve` and `aspect`. Device input stays outside the solver: deciding which edge a pointer grabbed, which axis the pointer favors, whether Alt or Shift is held and when a gesture ends is the host's job, and it passes the resulting numbers and options in. Snapping, and bypassing it, is also the host's job: round the requested numbers before the edit (or not). Accepted values are never snapped. Intent applies to layout objects only, not to scalar models or palettes.

## Failure, limits, and membership

Rule constructors validate syntax and ownership immediately. Layout mutations return `{ok:false,reason,message,values}` for invalid input or conflicts; accepted geometry remains unchanged. A rejected required system may include a detached `draft` for application diagnostics. Constructors throw if no valid initial layout exists. Results carry an `outcome`, a stable `reason` and a coarse `category`; see [Read the result](lifecycle.md#read-the-result). To find out why a request conflicts, ask on demand with `layout.explainConflict()`: it reports an irreducible (not minimum, not unique) set of required rules and built-in limits, see [Why a request was limited or rejected](lifecycle.md#why-a-request-was-limited-or-rejected). The workspace runs its own time-bounded reduction of rule groups.

Limits: 1–16 objects, 64 rule groups, 2–16 expressions per share/distribute group, and 2048 expanded constraints. Names match `[a-z][a-zA-Z0-9_]{0,31}`. Positive canvas dimensions are at most 10000. Default inset is 16 and minimum size is 48, both configurable. Scalars and coefficients have magnitude at most 1000000. Distribution ratios are .01–100. Required normalized residual tolerance is 1e-6.

Deleting an object removes every group that references it, including an entire allocation group. Undo restores groups and identities. Model snapshots are version 2 and can be validated, migrated and compared with `checkSnapshot`, `migrateSnapshot`, `restoreSnapshot` and `diffSnapshots` (see [Save and restore](lifecycle.md#save-and-restore)); the workspace uses a new storage key so earlier geometry policies are not silently reinterpreted.

## Migration and rendering

| Earlier convenience | Property model |
| --- | --- |
| `equalWidth(a,b)` | `share([a.width,b.width])` |
| `equalHeight(a,b)` | `share([a.height,b.height])` |
| `alignLeft(a,b)` | `share([a.left,b.left])` |
| Right / bottom / center alignment | `share([a.right,b.right])`, and corresponding properties |
| `rightOf(b,a,{gap:24})` | `equal(b.left,a.right.plus(24))` |
| `pinX(a,80)` | `equal(a.left,80)` |
| `shareWidth(...)` | `distribute([...widthRefs], options)` |


The library never writes DOM styles. Render accepted `layout.values` into positioned HTML, SVG, or Canvas. CSS remains the right tool for ordinary flow and responsive layout.

## Scalar variables and consistent references

```js
import {constrain, equal, sum} from '@johnhenry/constrain';
const model=constrain({spacing:{small:8,large:24}},{bounds:{'spacing.small':{min:0,max:20}}});
const small=model.variable('spacing.small');
model.add(equal(model.variable('spacing.large'),small.times(3)));
model.edit('spacing.small',12);
console.log(model.value(small.plus(4))); // 16
```

`variable(path)` always returns a stable owned expression. `layout.variable('photo.right')` is exactly `layout.object('photo').right`; `palette.variable('brand.hue')` is exactly `palette.color('brand').hue`. Geometry object names are identifiers, not CSS selectors. Scalar paths use up to eight nested segments; each starts lowercase and contains letters, digits, or underscores, up to 32 characters. Scalars support 1–128 numeric leaves and 64 rule groups. Variable schemas are fixed; create another scalar model to change its schema. Layout objects retain their add/delete lifecycle.

All expressions provide `plus`, `minus`, `times`, and `dividedBy`; the latter two take numeric constants in the default affine model. `sum(array)` accepts expressions and numbers. Mixing owners is invalid. `value(expressionOrPath)` reads accepted state. References do not observe mutations of the original input objects.

Scalar and palette models use the same `add`, `remove`, `replace`, `edit`, `beginEdit`, `undo`, and `redo` lifecycle as layout. Scalar gestures accept numbers. Layout-object gestures accept `Partial<Rect>` patches, and palette-color gestures accept channel patches. Scalar `values` is a detached nested object. Scalar `snapshot` is a detached diagnostic record, not yet a public persistence/import contract. Strong edits precede medium and weak preferences, then accepted-value stays. Required rules can prevent an edit from reaching its target; inspect the accepted values.

## Breaking migration

The root export is the unified model. Old public helper exports and the global-variable affine entry point have been removed. Rebuild useful relationships from the small vocabulary:

```js
share([photo.width,caption.width]);       // equal width
share([photo.height,caption.height]);     // equal height
share([photo.right,caption.right]);       // align right
share([photo.bottom,caption.bottom]);     // align bottom
share([photo.centerX,caption.centerX]);   // horizontal centers
// An explicit gap, not an implicit placement helper:
equal(caption.left,photo.right.plus(24));
// A total budget, not equality:
distribute([photo.width,caption.width],{total:600,min:80});
```

There are no old helper aliases. New optional [recipes](recipes.md) rebuild precise conveniences from these primitives. Colors use the same vocabulary; see [colors](colors.md).

Geometry reserves `container` for its root bounds reference; `constructor` and `prototype` are reserved in all model schemas. Names otherwise start lowercase and may contain letters, digits and underscores.

## Composition and gesture signatures

`add(...groups)` and `replace(handle,...groups)` accept rules and nested arrays interchangeably. A multi-rule recipe is passed directly, without spread. Flattening, validation, solving and history recording form one atomic mutation. Returned handles contain all leaf rule IDs.

`beginEdit(layout.object('photo'))` and `beginEdit('photo')` produce object-patch gestures. `beginEdit(photo.width)` and `beginEdit('photo.width')` produce number gestures. TypeScript distinguishes these targets; an arbitrary string whose kind is not statically known returns a union, so resolve it to an object or variable reference first when necessary. Runtime rejects an update shape that does not match its target. Palettes follow the same color-versus-channel convention.

## Getting all references

```js
const {refs} = layout;
layout.add(share([refs.photo.right, refs.caption.right]));
const {brand, accent} = palette.refs;
palette.add(equal(accent.hue, brand.hue.plus(180)));
```

Each model exposes a frozen reference tree matching its values. Layout and palette members are the same objects returned by object(name) and color(name). Scalar leaves are the same expressions as variable(path). Read layout.refs again after adding or deleting objects, undoing, or redoing membership changes. Existing references stay valid while the original member exists. Bounds remain on layout.container.

Nested scalar models fit editable time ranges, budgets and audio automation. In a timeline the end of a clip equals its start plus duration. In a budget, line items must sum to a fixed amount. In an envelope, attack, decay and release can share a duration budget. All three use existing numeric expressions. Choosing a clip order or converting between logarithmic and linear volume needs additional application logic.

See the [shared lifecycle guide](lifecycle.md) for named rules, editing sessions, restore, subscriptions and diagnostics.

## Collections and diagnostics

- `select(items, path)` resolves own properties in input order. Use `model.variables(paths)` for a list of names. Every expression in a relationship belongs to one model.
- `average`, `weightedSum`, `weightedAverage` and `lerp` produce expressions. Weighted sums accept signed weights. Weighted averages require nonnegative weights with positive total. Linear interpolation permits extrapolation. Use `negated()` for a sign change.
- `between` is inclusive. `within(a,b,t)` allows a nonnegative absolute difference of at most t. `ordered` accepts a nonnegative minimum gap, default zero. `spaced` fixes a signed gap. `evenlySpaced` shares adjacent differences among 3–17 values. Add `ordered` when the direction matters.
- `mirror(a,b,center)` fixes the midpoint. `proportional(values,ratios)` requires positive constant ratios and leaves the total free. `total(values,amount)` constrains only the sum. `distribute` combines required bounds and a total with preferred ratios.
- `prefer(a, b, options)` and `prefer([a, b], options)` apply the same settings to both rules. Rules and nested groups may be mixed, with one optional settings object last. One direct rule returns a rule. Multiple rule arguments or an array return a flat group. Strength defaults to weak. Names and weights are preserved unless overridden. Inputs stay unchanged. Explicit strong or medium works too. The required bounds and total inside a distribution remain required. Groups expand into ordinary rule descriptors and count toward the 64-rule limit. Add a group separately when you want its own handle.
- `model.rules` returns a detached ordered list. `model.has(handle)` checks every ID. `model.toggle(handle)` enables the entire group if any member is paused, otherwise pauses it. `clear()` removes explicit rules and preserves built-in bounds. `clearHistory()` forgets undo and redo. `canReset` compares the current state with its construction baseline. Named transactions expose `undoLabel` and `redoLabel`, or null for unnamed or unavailable actions.
- `model.inspect(target)` returns the accepted value and `constraints`. `rulesFor(target)` returns just that list. Both report explicit rules directly sharing a variable, excluding built-in bounds and transitive dependencies. Equality rows are active whenever enabled. Inequalities are active at or beyond their boundary within 1e-6. Disabled rules report null residual and satisfaction. Residual is the absolute error or one-sided violation in the expression's units. Group residuals take the largest error, including preferred ratios. A missed preference need not mean an invalid model. Use `explain` to investigate an individual edit.

## Local nonlinear expressions

The `@johnhenry/constrain/nonlinear` adapter is synchronous JavaScript for small scalar models. It is separate from the worker-based geometry lab. Choose it at construction and again when restoring a saved snapshot. Cloning retains the adapter. Layout and palette models remain affine. TypeScript exposes nonlinear methods on references created with the adapter. JavaScript checks solver support at runtime. See the [TypeScript guide](typescript.md).

The solver linearizes each expression at the current point, solves the affine approximation with the original stays and preference tiers, then repeats for up to 40 steps. It checks convergence and revalidates required relationships at the candidate. Use at most 32 variables with nonlinear expressions, 256 nodes per expression and 32 operation levels. Keep values well scaled. This can cost many affine solves per edit.

For `y = x.squared()`, starting near −2 and editing y to 9 can give −3. Starting near 2 can give 3. At zero a unit secant seeds the positive branch. Minimum and maximum ties take the first branch. Flat regions such as a saturated clamp can prevent inverse edits. Always read accepted values. The algorithm does not guarantee a globally nearest solution or even find every feasible solution.

A negative square root, reversed clamp interval or variable division by zero can produce `domain`. A failed local search returns `unresolved`, which does not prove infeasibility. Change the starting values, bound the desired branch or simplify the equations. Rejected edits retain previous values. For a zero constant divisor the expression constructor throws immediately.
