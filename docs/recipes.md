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

The Workspace JavaScript editor supports named imports from `@johnhenry/constrain`, `@johnhenry/constrain/model`, and `@johnhenry/constrain/recipes`, including `as` aliases. Define `const layout` as usual; pass multi-rule recipes directly into its mutations. The editor still renders geometry models, not palettes.

Nested inputs are flattened before validation and solving. Each leaf rule receives an ID, and the returned handle covers every leaf in that call. Empty subgroups are allowed, but an entirely empty submission, a cycle, more than 32 nesting levels, or more than 64 leaf rules is rejected. Replacement removes the old handle only if the complete new group succeeds. Schema and descriptor errors never partially commit.

The old variadic collection recipes and positional gap arguments are no longer supported: use `equalWidth([a,b], options)` and `rightOf(a,b,{gap:24})`. Compose rules with `add(...groups)`, `replace(handle, ...groups)` or `prefer(...groups)`. For example, `layout.add(prefer(equalWidth([a, b]), centerOn(a, b), { strength: 'medium' }))` applies three soft rules in one undo step. Only `prefer` accepts trailing settings here.
