# Compatibility API

This guide covers the earlier `@gss/layout/relationships` entry point. New applications and the demos use [the property model](model.md). The old API remains available without a silent change to its editing policy.

# JavaScript relationship API

`@gss/layout/relationships` is the dependency-free, synchronous entry point for small geometric models. It touches no DOM. The package is experimental and currently installed from the local tarball; see [packaging](packaging.md).

```js
import {
  createLayout, rightOf, alignTop, equalWidth,
} from '@gss/layout/relationships';

const photo = { x: 32, y: 60, width: 140, height: 90 };
const caption = { x: 196, y: 60, width: 140, height: 90 };
const layout = createLayout({
  bounds: { width: 760, height: 420 },
  objects: { photo, caption },
  priority: [photo, caption],
});

const added = layout.add(
  rightOf(caption, photo, { gap: 24 }),
  alignTop(photo, caption),
  equalWidth(photo, caption),
);

if (added.ok) {
  const edited = layout.edit(photo, { x: 100 });
  if (edited.ok) console.log(edited.values.caption.x); // 264
  layout.remove(added.handle); // removes this group of three rules
  layout.undo(); // restores all three
}
```

Names are model keys, not selectors. A successful `add` returns `{ok:true, values, handle}`; the handle owns the rules from that call. Keep it to remove them together. `remove(ruleId)` removes an individual rule. IDs are local to one layout instance; do not reuse handles across instances.

## Names and direct references

All relationship targets, `edit`, `beginEdit`, `deleteObject`, and `priority` accept either registered model objects or their names. They can be mixed:

```js
layout.add(equalWidth(photo, 'caption'));
layout.edit('photo', { x: 80 }); // same target as layout.edit(photo, ...)
const gesture = layout.beginEdit(caption);
gesture.update({ width: 180 });
gesture.commit();
```

Resolution uses object identity within this layout, never matching fields or an `id` property. A copied object, a box from `layout.values`, a snapshot node, or an object registered only in another layout is not a valid reference. A descriptor can be created before registration, but both targets must be registered when it is added.

`createLayout({objects:{photo,caption}})` registers the original objects while copying their geometry into owned state. Directly mutating `photo.x` does not edit the layout; call `layout.edit(photo, ...)`. The library does not mutate or freeze your original object. Frozen input objects work too. These are model references, not DOM elements.

Registering one instance under two active names is ambiguous and rejected. `addObject('newname', box)` registers that exact instance only if the operation succeeds. A failed registration changes neither geometry nor identity lookup.

Deleting an object invalidates its reference until undo restores it. Undo/redo restores registrations along with geometry and rules, including across name reuse. If another object is later registered as `'photo'`, the old `photo` reference cannot silently target the replacement. A single object may intentionally be registered in multiple independent layouts; each layout resolves it within its own registrations.

Accepted rules, conflict explanations, snapshots, and `values` remain name-based. References are resolved before storing rules; JSON snapshots do not contain the registration table or serialize object identity. Restoring serialized data into a newly created layout registers the new input instances, not old references.

Unknown names/references return `reason:'invalid'` from ordinary mutations, without adding history or changing accepted values. `beginEdit` throws for an unknown target because no session can be opened. Constructor ambiguity and invalid priority lists also throw.

The separate `shareWidth` allocator still takes three names: it has no registered box objects. Affine expression references are a separate API.

## Rendering belongs to the application

Bind keys to elements explicitly. Apply accepted values to HTML, SVG, canvas, or another renderer. Ordinary document layout, typography, accessibility, and appearance remain CSS/application concerns.

```js
const elements = {
  photo: document.querySelector('#photo'),
  caption: document.querySelector('#caption'),
};
const render = values => {
  for (const [key, box] of Object.entries(values)) {
    Object.assign(elements[key].style, {
      left: `${box.x}px`, top: `${box.y}px`,
      width: `${box.width}px`, height: `${box.height}px`,
    });
  }
};
render(layout.values);
```

Those elements need an appropriate positioned containing block and `position:absolute`. The library does not measure text, observe container resize, attach pointer listeners, or automatically save to storage. `values` and `snapshot` return detached copies. The snapshot is an inspection/persistence building block, not a version-migration or restore API.

## Rules and operations

| API | Meaning |
| --- | --- |
| `rightOf(object, anchor, {gap})` | object's left equals anchor's right plus a nonnegative gap |
| `alignTop(a,b)` / `alignLeft(a,b)` | equal y / x |
| `equalWidth(a,b)` / `equalHeight(a,b)` | equal dimensions |
| `pinX(object,x)` | required horizontal position |
| `add(...rules)` | atomically add all supplied relationships |
| `remove(handleOrRuleId)` | remove a group or a single relationship |
| `edit(target,{x,y})` or `edit(target,{width,height})` | prefer position or size; target is a name or registered reference |
| `resize({width,height})` | change canvas bounds |
| `addObject(id,box)` | append and register the exact box instance at lowest priority |
| `deleteObject(target)` | atomically delete the object and its referencing rules |
| `undo()` / `redo()` | restore geometry, bounds, membership, and rules |

Partial position or size patches are accepted. Mixing position and size in one edit is rejected rather than choosing an implicit priority. `canUndo` and `canRedo` expose history availability. History is bounded to 100 accepted changing operations; rejected/no-op operations do not create entries.

## Gesture transactions

```js
const gesture = layout.beginEdit(photo);
render(gesture.update({ x: 80, y: 60 }).values);
render(gesture.update({ x: 90, y: 60 }).values);
gesture.commit(); // one undo step for the entire gesture
// Or gesture.cancel() to restore its initial state.
```

Updates use absolute requested coordinates. Each accepted preview updates the current values. A rejected update retains the previous accepted preview. Commit records the last accepted preview; cancel restores the pre-gesture state. Other mutations and undo/redo throw while a gesture is active. Closed sessions cannot be reused. Wire pointer cancellation, lost pointer capture, and Escape to `cancel()` in the application.

## Predictable policy and limits

- 1–8 objects, at most 16 relationships. Keys match `[a-z][a-z0-9]{0,15}`. Measurements are finite application pixels.
- Canvas width 96–1600, height 96–1000; required 16px inset and minimum dimension 48px. These constants are not configurable yet.
- Dimensions solve first, then remain frozen while positions solve. Position failure does not silently shrink objects.
- The active edit gets first preference. Otherwise the first member of a connected group in the captured priority order determines the preferred position/size. `priority` must resolve to every registered key exactly once (names, references, or a mix); omission captures initial object insertion order. Changing DOM order has no effect.
- Successful positions become subsequent preferences. The model intentionally remembers edit history. Unrelated objects may overlap.
- No arbitrary inequalities, soft relationship strengths, non-overlap search, rotation, or nonlinear constraints in this graph API. Use an explicitly different tool for those requirements.

Constructor errors throw. Ordinary operation validation failures return `reason:'invalid'`; impossible constraints return `reason:'conflict'`. Lifecycle misuse (such as mutation during an open gesture) throws.

## Failure and recovery

```js
const result = layout.add(alignLeft('photo', 'caption'));
if (!result.ok) {
  console.log(result.reason, result.message, result.conflicts);
  render(result.values); // accepted values, never the rejected draft
}
```

Conflict entries name an irreducible subset of user relationships under the required bounds/size policy. The list may be empty when bounds alone are impossible. It is neither every conflict nor necessarily the smallest set; repairing it can reveal another conflict. Reduction restarts after each deletion because size-policy changes can alter position feasibility. The synchronous reducer is bounded by the small rule cap, not a wall-clock deadline.

No rules are relaxed automatically. The caller chooses which rules to remove and what to retry. Every API call is atomic; multiple separate calls are separate undo steps. The demo's remove-gap-and-add-alignment action therefore consists of two explicit operations.

## Three-panel allocation

```js
import { shareWidth } from '@gss/layout/relationships';
const panels = shareWidth(['left','center','right'], {
  total: 600, min: [80,80,80], preferredRatio: [2,1,1],
});
panels.edit('left',400); // {ok:true, values:{left:400, center:100, right:100}}
panels.configure({ total: 800 });
panels.undo();
```

This is a separate allocation model, **not** a rule passed to `layout.add`. It supports exactly three distinct names, a positive total up to 10000, minimums at least 1, and positive ratio coefficients from .01 to 100. Defaults: minimums 48 and ratio 1:1:1. `configuration` returns detached current settings; `values`, `canUndo`, `canRedo`, `undo`, and `redo` mirror the relationship model. Allocation history is capped at 100 successful operations. It has no gesture-session API.

Its lexicographic policy is: satisfy the required total/minimums; minimize selected-width error; minimize `abs(a/r0-b/r1)+abs(b/r1-c/r2)`; then minimize movement from previous widths with weights 4,2,1. For total 600, minimums 80, and ratio 2:1:1, requesting center=400 produces 80/400/120. The objective is explicit, not a universal definition of “balanced.”

## General affine model

```js
import { variable, equal, atLeast, solveAffine } from '@gss/layout/affine';
const a = variable('a');
const b = variable('b');
const result = await solveAffine([
  equal(a.plus(b),600),
  atLeast(a,80), atLeast(b,80),
  equal(a,400,{strength:'strong'}),
]);
```

`plus()` combines affine expressions; `times(number)` scales one. Subtract with a negative scalar. `equal`, `atLeast`, and `atMost` create constraints with required strength by default, or explicit strong/medium/weak preferences and a positive weight up to 1000000. No JavaScript operators are overloaded. Variable names are lowercase identifiers up to 32 characters, with underscores allowed. Use 1–64 variables and 1–256 constraints; scalar magnitude is capped at 1000000. This wrapper is deliberately bounded and is not a general nonlinear API.

The affine API uses JavaScript. `solveAffine(rules)` loads the small Kiwi-backed solver on demand; initialization is lazy. `createAffineSession()` provides queued `replace(rules)`, detached `values`, and `dispose()`. Failed replacements retain accepted values. The JavaScript strategy rebuilds its strict-tier tableau because reuse measured slower in the tested workloads.

Backend selection is unnecessary. Do not rely on a particular member of an equal-cost solution set; add preferences or constraints when a particular placement matters. Required constraints use numerical tolerances, so validate results against the precision your application needs.

One-shot calls have no retained state. Sessions retain accepted values but provide no conflict-set reducer, undo history, worker, or automatic renderer. Initialization is asynchronous; solves run synchronously afterward. Use a worker for expensive interactive models. Browser and Node callers use the same interface, with no filesystem initialization step.


The [relationship editor](editor.md) shares this exact graph solver. Its worker handles scheduling; application code owns rendering, persistence, and explicit draft recovery.
