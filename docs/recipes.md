# Optional recipes

Import conveniences separately; the core keeps its nine primitive/model exports.

```js
import {createLayout} from '@johnhenry/constrain';
import {equalWidth,alignRight,rightOf,centerOn} from '@johnhenry/constrain/recipes';

const layout=createLayout({bounds:{width:760,height:420},objects:{
  photo:{x:32,y:60,width:140,height:90},
  caption:{x:196,y:60,width:100,height:80},
}});
const photo=layout.object('photo'), caption=layout.object('caption');
const group=layout.add(equalWidth([photo,caption]),rightOf(caption,photo, {gap:24}));
if(group.ok) layout.replace(group.handle,centerOn(photo,caption));
```

Recipes return ordinary rule descriptors (required by default); they do not solve, mutate, render, or maintain state. Resolve names and original registered objects with `layout.object(nameOrOriginal)` first. Passing raw numeric rectangles is rejected. Foreign owners and stale references retain the core’s validation behavior.

| Recipe | Primitive meaning |
| --- | --- |
| `equalWidth(items, options?)`, `equalHeight(items, options?)` | Share the corresponding dimension |
| `alignLeft`, `alignRight`, `alignTop`, `alignBottom` | Share the named edge |
| `alignCenterX`, `alignCenterY` | Share one center coordinate |
| `rightOf(item, anchor, {gap=0, strength, weight} = {})` | item.left = anchor.right + gap |
| `leftOf(item, anchor, {gap=0, strength, weight} = {})` | item.right = anchor.left − gap |
| `below(item, anchor, {gap=0, strength, weight} = {})` | item.top = anchor.bottom + gap |
| `above(item, anchor, {gap=0, strength, weight} = {})` | item.bottom = anchor.top − gap |
| `equalSize(items, options?)` | Two rules: share width and share height |
| `centerOn(item, anchor, options?)` | Two rules: share centerX and centerY |
| `complementary(accent, base, options?)` | accent.hue = base.hue + 180 |

Sharing takes 2–16 distinct expressions. Gaps can be finite numbers or same-model expressions; negative gaps permit overlap. Placement does not constrain the other axis. These equations are bidirectional: either object may move. Centering does not imply containment or equal dimensions.

Pass single rules and nested rule groups directly to `add` or `replace`:

```js
const result=layout.add(centerOn(photo,layout.container));
// One atomic operation, one history entry, a handle covering both rules.
if(result.ok) layout.remove(result.handle);
```

Neither single-rule nor multi-rule recipes require spread syntax. Mix rules and nested arrays in one call. If any required constraint conflicts, the entire addition or replacement is rejected. Recipes use the same edits, gestures, handles, history, and numerical policy as manually written primitives.

Every recipe accepts the same final `{strength,weight}` options as its primitive. Directional recipes put `gap` in that object too:

```js
layout.add(alignRight([photo,caption],{strength:'weak'}));
layout.add(rightOf(caption,photo,{gap:24,strength:'strong',weight:2}));
```

There are deliberately no ambiguous `shareWidth`/`shareHeight` aliases: equal dimensions use `equalWidth`/`equalHeight`, while dividing a total uses `distribute`.

Color recipes operate on `palette.color(...)` references. `complementary` changes only the unwrapped OKLCH hue relationship; it neither shares other channels nor guarantees contrast, harmony, or gamut feasibility. The palette’s existing gamut policy still applies. See [colors](colors.md).

These are new compositions, not compatibility wrappers for the retired API. Add application-specific recipes using the same pattern rather than extending the solver for each convenience.

## Parameterized geometry recipes

Before adding anything, the recurring relationships were audited against the recipes above. Most already existed as single-purpose helpers, so the new recipes are the **parameterized forms** that replace a family of helpers with one call. The named helpers stay; each is a one-line specialization.

| Need | Existing | Parameterized |
| --- | --- | --- |
| Share an edge or center | `alignLeft`, `alignRight`, `alignTop`, `alignBottom`, `alignCenterX`, `alignCenterY` | `align(items, edge, options?)` |
| Match sizes | `equalWidth`, `equalHeight`, `equalSize` | `matchSize(items, { dimension })` |
| Place beside an anchor | `rightOf`, `leftOf`, `above`, `below` | `adjacent(item, anchor, side, { gap, align })` |
| Center in a container | `centerOn` (both axes) | `centerIn(item, container, { axis })` |
| Stay inside a container | none (only the layout's own `inset`) | `inside(item, container, { inset })` |
| Fixed proportions | none | `aspectRatio(item, ratio)` |
| Size to a group | none | `span(item, members, { order })` |

The calling convention is the one above: **a collection for a group** (`align([a, b, c], 'top')`), **positional operands for a pair** (`adjacent(caption, photo, 'right')`, `inside(photo, frame)`), and **one trailing options object** with `strength`, `weight` and `name` plus the recipe's own keys. An unknown option key throws. Each recipe returns ordinary affine rules (`equal`, `share`, `atLeast`, `atMost`), so it uses the same group handle, atomic `add` and `replace`, history, diagnostics and edit directions as a hand-written rule. `align`, `matchSize`, `adjacent`, `centerIn` and `inside` take references from layouts and from scalar models alike (`left`, `right`, `top`, `bottom`, and `width`, `height`, `centerX`, `centerY` where used).

```js
import { align, matchSize, adjacent, inside, centerIn, aspectRatio, span } from '@johnhenry/constrain/recipes';

layout.add(
  inside(photo, layout.container, { inset: { top: 8, right: 8, bottom: 8, left: 8 } }),
  adjacent(caption, photo, 'below', { gap: 12, align: 'start' }),
  matchSize([photo, caption], { dimension: 'width' }),
  aspectRatio(photo, 16 / 9, { strength: 'strong' }),
);
```

| Recipe | Rules | Notes |
| --- | --- | --- |
| `align(items, edge, options?)` | one `share` | `edge` is `left`, `right`, `top`, `bottom`, `centerX` or `centerY`. |
| `matchSize(items, { dimension = 'both' })` | one or two `share` | `dimension` is `width`, `height` or `both`. Always an array. |
| `adjacent(item, anchor, side, { gap = 0, align })` | one, or two with `align` | `side` is `right`, `left`, `above` or `below`: the same equality `rightOf`, `leftOf`, `above` and `below` make. `align` is `start`, `center` or `end` on the other axis. Negative gaps overlap. |
| `inside(item, container, { inset = 0 })` | four inequalities | `inset` is a number or expression for all sides, or `Insets<T>`: `{ top, right, bottom, left }` naming all four. The item is never shrunk silently: a container too small for the item is infeasible. A negative inset lets it bleed outside. |
| `centerIn(item, container, { axis = 'both' })` | one or two `share` | `axis` is `x`, `y` or `both`. Does not constrain size. |
| `aspectRatio(item, ratio)` | one `equal` | `width = ratio * height`, `ratio` a positive finite number. Editing either dimension moves the other. A fixed width and height that disagree are infeasible; a `weak` or `medium` strength lets the ratio yield. |
| `span(item, members, { order, axis = 'both', inset = 0 })` | see below | Sizes `item` to span 2–16 `members`, padded outward by `inset`. |

`Insets<T>` is `{ top: T; right: T; bottom: T; left: T }` with `T` a number or an expression from the same model. There is no partial form: name all four sides, or pass one value for every side.

### Spanning: fixed order or the nonlinear solver

The left edge of a group is `min(left)` and the right edge is `max(right)`. Those are **not affine**, and the recipe never pretends they are. `span` therefore requires `order`, and refuses to guess when it is missing:

- **`order: 'fixed'`** says the members are listed in order along the axis. The recipe sets `item.left = first.left - inset.left` and `item.right = last.right + inset.right` (likewise for `top` and `bottom`), **and adds an `atMost` rule per adjacent pair** that keeps each member's start and end at or after the previous one's. The first member then really holds the smallest start and the last the largest end, so the equalities are exact and everything stays affine. The price is those ordering rules: a member cannot be dragged past its neighbor (the edit is limited, not allowed to break the span). Per axis that is `2 + 2 × (members - 1)` rules, at most 64 together with both axes and 16 members.
- **`order: 'extrema'`** uses `min` and `max`, which need a **scalar model created with `solver: nonlinear()`** whose members have `left`/`right` (and `top`/`bottom`) values. A layout cannot do this (it has no nonlinear solver): the call throws and says why. The local solver follows the branch of the current values, can report `unresolved`, and is sensitive to start values, so start from a state where the span already holds. See [solvers](solvers.md).

```js
// Affine: a frame around three cards that stay in left-to-right order.
layout.add(span(frame, [first, middle, last], { order: 'fixed', axis: 'x', inset: 8 }));

// Nonlinear: a bounding span for items that may be in any order.
const model = createModel({ values: { box, a, b, c }, solver: nonlinear() });
model.add(span(model.refs.box, [model.refs.a, model.refs.b, model.refs.c], { order: 'extrema', axis: 'x' }));
```

Impossible bounds are reported like any other conflict: `add` is rejected with `reason: 'infeasible'`, `category: 'conflict'`, nothing changes, and `explainConflict()` lists the rules involved.

The Workspace JavaScript editor supports named imports from `@johnhenry/constrain`, `@johnhenry/constrain/model`, and `@johnhenry/constrain/recipes`, including `as` aliases. Define `const layout` as usual; pass multi-rule recipes directly into its mutations. The editor still renders geometry models, not palettes.

Nested inputs are flattened before validation and solving. Each leaf rule receives an ID, and the returned handle covers every leaf in that call. Empty subgroups are allowed, but an entirely empty submission, a cycle, more than 32 nesting levels, or more than 64 leaf rules is rejected. Replacement removes the old handle only if the complete new group succeeds. Schema and descriptor errors never partially commit.

The old variadic collection recipes and positional gap arguments are no longer supported: use `equalWidth([a,b], options)` and `rightOf(a,b,{gap:24})`. Compose rules with `add(...groups)`, `replace(handle, ...groups)` or `prefer(...groups)`. For example, `layout.add(prefer(equalWidth([a, b]), centerOn(a, b), { strength: 'medium' }))` applies three soft rules in one undo step. Only `prefer` accepts trailing settings here.
