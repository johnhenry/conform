# The shared geometry and result contract

Constrain, [Window Algebra](https://github.com/johnhenry/window-algebra) and [ecmanim](https://github.com/johnhenry/ecmanim) describe rectangles, coordinate spaces and failures the same way, so numbers and results can pass between them without translation. This page is the one canonical statement. The three libraries link here and keep only their own notes. The decision log is [ecmanim#200](https://github.com/johnhenry/ecmanim/issues/200).

No library imports another and there is no shared package. The contract is a convention in structural types: any object with the right fields is accepted, and each library carries its own copy of the types ([decision 0001](https://github.com/johnhenry/constrain/blob/main/docs/decisions/0001-shared-geometry-utilities.md)). A small machine-readable summary, [`shared-contract.json`](https://github.com/johnhenry/constrain/blob/main/docs/shared-contract.json), is checked by Constrain's tests against its own constants.

This page covers the versions Constrain 0.2.0, Window Algebra 0.3.1 and ecmanim 0.17.0.

## Points, sizes and rectangles

All three export the same structural types, generic over the number type (`T` defaults to `number`):

```ts
interface Point<T = number> { x: T; y: T }
interface Size<T = number> { width: T; height: T }
interface Rect<T = number> extends Point<T>, Size<T> {}
interface Insets<T = number> { top: T; right: T; bottom: T; left: T }
```

Window Algebra exports all four from its root. ecmanim exports them from `@johnhenry/ecmanim/measure`. Constrain exports `Point`, `Size`, `Rect` and `CoordinateSpace` from its root and `Insets` from `@johnhenry/constrain/recipes`.

**The rectangle rule.** `(x, y)` is the **minimum-coordinate corner of the rectangle in its own space**, and `width` and `height` are at least 0. The rule is stated this way, not as "top-left", because the corner depends on which way the Y axis points:

| Space | Y axis | The corner `(x, y)` is |
| --- | --- | --- |
| Window Algebra `stage`, `output`, `viewport`, `desktop`; Constrain `container`; ecmanim `frame` | down | the top-left |
| ecmanim `local`, `world`, `camera` | up | the bottom-left |

A rectangle from a Y-up space is therefore not a top-left rectangle, and handing one to a Y-down solver unconverted puts it in the wrong place. Convert first. ecmanim exports the conversion (`toTopLeftYDown(rect, frame)` and `fromTopLeftYDown`, in `@johnhenry/ecmanim/measure`) and Constrain's ecmanim adapter has the same arithmetic (`toContainerRect` and `fromContainerRect`), where `frame` is the Y-up rectangle whose top-left corner becomes the origin:

```js
// runnable
import { toContainerRect, fromContainerRect } from '@johnhenry/constrain/ecmanim';

const frame = { x: -7, y: -4, width: 14, height: 8 };          // Y up, centered on the scene
const label = { x: -3, y: -3.5, width: 6, height: 1 };         // bottom-left corner, Y up
const inContainer = toContainerRect(label, frame);              // top-left corner, Y down
console.log(JSON.stringify(inContainer) === JSON.stringify({ x: 4, y: 6.5, width: 6, height: 1 }));
console.log(JSON.stringify(fromContainerRect(inContainer, frame)) === JSON.stringify(label));
```

Other rules that hold in all three:

- A rectangle's numbers are finite. CSS lengths, percentages and other strings are never read as pixels (a request such as Window Algebra's placement may carry them, but a resolved or measured rectangle never does).
- Window ids, object ids and rule ids are stable across samples, so a result can be matched to the object it describes.

## Coordinate spaces

A bare `Rect` does not say where its numbers live. The structural label `CoordinateSpace` does:

```ts
interface CoordinateSpace {
  name: string;                                // 'stage', 'container', 'camera', ...
  units: string;                               // 'px', 'scene', 'solver', ...
  origin: 'top-left' | 'center' | string;      // where (0, 0) is
  yAxis: 'down' | 'up';
}
```

It is exported by all three. A measurement or resolved rectangle may carry one as `space` (ecmanim stamps every measurement; Window Algebra's resolved rectangles carry `space`; Constrain never reads or writes the label and its ecmanim adapter only compares it).

No space name means two different things across the libraries:

| Library | Spaces | Notes |
| --- | --- | --- |
| Window Algebra | `stage`, `output`, `viewport`, `desktop` | `stage`: the stage element's CSS pixels, origin top-left, Y down. `output`: one output's stage (same axes and units; the name says which output). `viewport`: client pixels, `offset + scale * stage`. `desktop`: the plane shared by every output, `origin + stage`. Translation and uniform scale only (`createCoordinateSpaces`). |
| Constrain | `container` | A layout: unit-less solver coordinates, origin at the container's top-left, Y down. |
| ecmanim | `local`, `world`, `camera`, `frame` | `local`: offsets from an object's anchor, scene units, Y up. `world`: the scene plane, centered, +x right, +y up, measured at z = 0 unless a depth is stated. `camera`: the current visible frame, centered, Y up, in scene units (camera zoom and a moving frame change its extent). `frame`: rendered pixels, origin top-left, Y down, fractional values kept. |

Two renames record the decision. Window Algebra's shared plane was called `world`; it is now `desktop`. ecmanim's render-pixel space was called `output`; it is now `frame`. Code written against older builds that used those names needs updating.

## Results and failures

Two result families exist. Both use `ok` as the first thing to branch on.

**Mutation results** (Constrain's `edit`, `add`, `transaction` and the rest; Window Algebra's `update`, `dispatch` and `batch`):

```ts
{ ok: true,  outcome: 'applied' | 'adjusted' | 'unchanged', edits?: ... }
{ ok: false, outcome: 'rejected', reason, category, detail?, message? }
```

`applied` means every requested value was accepted, `adjusted` means the request was accepted but at least one value was moved (a rule, limit or policy), `unchanged` means nothing changed. `ok` is `outcome !== 'rejected'`. `edits` lists what was asked and what was accepted per target: `{ path, requested, accepted }` in Constrain, plus `id` and `field` in Window Algebra. A rejection leaves the state as it was.

**Query results** (ecmanim's measurements, projections and placements; Window Algebra's `windowGeometry`, `wm.rect` and `resolvePlacement`):

```ts
{ ok: true,  rect, source?, space? }
{ ok: false, reason, category, detail? }
```

A query is not a command, so it has no `outcome`. A failure still carries `reason` and `category` like every other failure: unknown targets and geometry that is not there to report (not shown, tiled, unmeasured, no stage) are `missing`. Commands carry `ok`, `outcome`, `reason`, `category` and `detail`; queries carry the same minus `outcome`.

Nothing is guessed. When geometry cannot be known the answer is `ok: false` with a reason, not a made-up rectangle or `null`. A valid but degenerate result (a zero-area point) stays `ok: true`.

**Fields of a failure** are the same everywhere:

| Field | Meaning |
| --- | --- |
| `reason` | The stable, fine-grained machine code (`unknown-target`, `infeasible`, `behind-camera`, ...). Branch on this. |
| `category` | The coarse class, one of four values (below). |
| `detail` | Optional structured data, absent unless the failure has some. |
| `message` | Optional human text. It can change between releases; `reason` does not. |

**There is no `code` field** in any library. Constrain 0.1.0 used `code` and an older meaning of `reason`; see the [0.2.0 migration notes](migration/0.2.0.md).

`category` is a closed set, the same four values in all three libraries:

| `category` | Meaning | Examples |
| --- | --- | --- |
| `invalid` | The input is malformed: wrong types, non-finite numbers, bad options, an unsupported or newer data version. | Constrain `invalid-input`; Window Algebra `invalid-geometry`; ecmanim `non-finite` |
| `missing` | The input names something that does not exist, or no longer does: an unknown or removed target, window or rule, a foreign or stale reference or measurement. | Constrain `unknown-target`; Window Algebra `unknown-window`; ecmanim `stale-measurement` |
| `conflict` | The input is well formed but refused: required rules that cannot hold together, a limit, a policy, a collision. | Constrain `infeasible`; Window Algebra `policy-violation`; ecmanim `overlap` |
| `failed` | Something internal went wrong: a handler, policy or solver threw, or a dependency was unavailable. | Constrain `unresolved`; Window Algebra `policy-threw`; ecmanim `solver-threw` |

Each library keeps its own table of reasons, and each entry lists one category ([Constrain](lifecycle.md#why-a-request-was-limited-or-rejected), [Window Algebra](https://github.com/johnhenry/window-algebra/blob/main/docs/api/errors.md), [ecmanim](https://github.com/johnhenry/ecmanim/blob/main/docs/measurement.md)).

## One category per reason

A reason that appears in more than one library has one category everywhere. The shared ones are in [`shared-contract.json`](https://github.com/johnhenry/constrain/blob/main/docs/shared-contract.json) (`reasons`), and each library tests its own table against it:

| Reason | `category` |
| --- | --- |
| `invalid-input`, `malformed`, `unsupported-version`, `future-version` | `invalid` |
| `unknown-target`, `foreign-reference`, `unknown-rule` | `missing` |
| `infeasible`, `limit-exceeded`, `duplicate-id`, `domain` | `conflict` |
| `unresolved`, `restore-failed`, `solver-threw` | `failed` |

`limit-exceeded` and `duplicate-id` are `conflict` (well-formed input that clashes with a limit or with existing state). An unlisted reason is `conflict`: a reason an extension supplies, or one a table has not caught up with, is a refusal, never a silent `invalid` or `failed`.

## What deliberately differs

The contract fixes the vocabulary, not every behaviour. These differences are intended:

| Topic | Window Algebra | Constrain | ecmanim |
| --- | --- | --- | --- |
| Right-to-left | Placement `x` is logical (from the inline-start edge); measured and resolved rectangles are always physical. `physicalEdge`, `toLogicalRect` and related helpers convert. | Physical edges only. A layout is one left-origin plane and the caller converts. | None. Rectangles are physical; text direction is a shaping concern. |
| Symbolic geometry | None. | A reference to a layout is a read-only `Rect<Expression>` with derived `left`, `top`, `right`, `bottom`, `centerX`, `centerY`. It is valid only for the layout that issued it. | None: ecmanim hands out measurements, never expressions. |
| Insets | `Insets<T>`. | `Insets<T>` for recipes; one numeric `inset` on a layout. | `Insets<T>`. |
| Center | `center(rect)` is a point. | `centerX` and `centerY` are separate expressions so rules can use them. | Anchors (`center`, `top-left`, ...) are part of a measurement's stamp. |
| 3D and projection | None. | None. | Projection, depth, rays, near-plane handling and footprints live only here. |
| Stamps | A resolved rectangle carries `source` and `space`. | None. | Every measurement carries `{ id, space, anchor, time, frameIndex }`. |
| `outcome` | On every mutation result. | On every mutation result. | Not on measurements or placements (queries). Text reflow reports its own `outcome` (`authored`, `adjusted`, `hidden` or `rejected`) and also carries `category` on a failure. |

When code handles a result from more than one library, branch on `ok`, then on `reason` for behaviour and on `category` for coarse handling. A reason name that appears in two libraries has the same category in both (below).

## Glossary

Words that mean different things in different places, or that appear in more than one library:

- **Simulate, preview.** A pure dry run: the result a command would produce, with no state change, history, notification or event. Constrain: `simulate(fn)`, which runs a callback of edits and never commits. Window Algebra: `wm.simulate`. Constrain's Window Algebra adapter still exposes `connection.preview(command)`; it is Window Algebra's `simulate` with the link bypass applied and extra `moves`, and keeps the older name because it reads the bypass without consuming it ([linked windows](window-algebra.md#preview)). ecmanim does not use the word: its placement plans and suggested repairs are returned for you to accept before anything is applied.
- **Transaction, batch.** Several commands applied as one atomic step: all succeed or none apply, one undo step, at most one notification. Constrain: `transaction(fn)`. Window Algebra: `wm.transaction` and `batch`.
- **Gesture, edit session.** A drag or resize that produces many updates and one undo step. Constrain: `layout.beginEdit(target)` returns a gesture handle. Window Algebra: gestures are command phases (`start`, `update`, `commit`, `cancel`), and `wm.beginEdit(target)` is a handle with the same job for keyboard and scripted edits.
- **Requested, accepted.** `edits` entries say what a caller asked for and what the library stored. They differ exactly when `outcome` is `adjusted`.
- **Policy, preference, requirement.** Window Algebra concepts. A policy is a pure function of the state that shapes a window's geometry during a command. A preference nudges the result; a requirement must hold (it repairs or refuses). Constrain's linked-windows adapter registers one of each.
- **Companion.** A window that a policy moves together with the edited window. Window Algebra concept.
- **Link, group, component.** Constrain's Window Algebra adapter links windows with rules ("same width, a 24-unit gap"). In its guide a **group** is a set of windows joined by links, at most 6 (the exported constant is `MAX_COMPONENT`, the name for a connected set of links); an **automatic group** (`createGroups`) is a set of windows chosen by a predicate, one owned link per bucket. Constrain's own model also calls a bundle of rules from one `share`, `distribute` or recipe a rule group, with one removable handle.
- **Snapshot, state.** A snapshot is Constrain's serializable, versioned copy of a model for saving and restoring. A state is Window Algebra's whole plain-data workspace, or the plain-JSON state of Constrain's pure core (`@johnhenry/constrain/core`). Both are plain data; they are not interchangeable.
- **Measurement, reference.** A measurement is an immutable numeric rectangle that records what was observed at one moment. A reference (Constrain only) is a symbolic stand-in valid for one layout. Pin a measurement into a layout with a required rule; do not treat a reference as data.
- **Footprint.** ecmanim's choice of which outline of an object a measurement describes (`geometry`, `ink`, `stroke`, `effects`, `collision`, `projected`). Name the one you mean.
