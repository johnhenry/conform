# Linked floating windows (Window Algebra)

`@johnhenry/constrain/window-algebra` links floating windows so that moving or resizing one moves or resizes the others: equal widths, aligned tops and a fixed gap, with each window's native size limits respected and an impossible placement refused whole. It plugs into [Window Algebra](https://github.com/johnhenry/window-algebra) 0.3's geometry policy pipeline and its extension-data slot (where the links are kept). It does not override a command handler, and it is optional: Constrain's core never imports it, and the entry imports nothing from Window Algebra (every shape is structural).

```js
import { createWindowManager } from '@johnhenry/window-algebra';
import { floatingWindows } from '@johnhenry/constrain/window-algebra';

const floating = floatingWindows({ stage: { width: 1280, height: 720 } });
const wm = createWindowManager({ policies: floating.policies, extensionData: floating.extensionData, history: true });
const connection = floating.connect(wm);

wm.create({ id: 'earth', mode: 'floating', placement: { x: 20, y: 40, width: 300, height: 200 } });
wm.create({ id: 'mars', mode: 'floating', placement: { x: 400, y: 70, width: 300, height: 200 } });

connection.add({ id: 'planets', members: ['earth', 'mars'], gap: 24 }); // one history step; Mars moves into place
wm.move('mars', { x: 700, y: 300 });                                      // Earth follows
wm.resize('earth', { width: 500 });                                       // Mars becomes 500 wide too
```

The [Windows page](https://johnhenry.github.io/constrain/windows.html) is this, with the two NASA images: drag or resize either window, undo, hold <kbd>Alt</kbd> to ignore the link for one gesture, limit Mars's width, minimize it, and change the desktop width.

## Versions

| | Supported |
| --- | --- |
| `@johnhenry/window-algebra` | `^0.3.0`, an optional peer dependency (and a dev dependency for the tests). The policy pipeline, edit sessions and `restoreState` first shipped in 0.2.0, the extension-data slot, `ctx.proposal` and `checkAll` the links need in 0.3.0. A state saved by 0.2.0 with this adapter (links as carrier rules) is still read and converted; see [Persistence](#persistence-and-history). |
| Node.js | 26 or later, the baseline for the whole package (`engines.node`, [#13](https://github.com/johnhenry/constrain/issues/13)). The adapter uses no newer feature than the core. |
| Browsers | Whatever Window Algebra supports; the adapter itself touches the DOM only in `stage.observe` and `bypass.attach`, which take the element or event target you give them. |

Install Window Algebra yourself (`npm install @johnhenry/window-algebra`); Constrain does not depend on it. Without it the core, `readLinks`, `checkLinkDocument`, `createStage` and the policy objects still load, and `floating.connect(wm)` throws a `TypeError` that says it needs a Window Algebra manager (0.3 or later, created with `policies` and `extensionData` from `floatingWindows`).

## How it plugs in

Window Algebra composes geometry in one pipeline: `createWindowManager({ policies })` runs every floating `window/move`, `window/resize` (so every edge, the keyboard, `wm.edit`, an edit session and a snap commit) through ordered **preferences** and **requirements**. A policy is a pure function of the proposal and the state; a preference can be bypassed for one command, a requirement cannot; policies can name other windows as **companions**, a requirement can judge the whole joint result (`checkAll`), and the whole result is atomic (one event per window, one log entry, one undo step). See [the manager's geometry policies](https://github.com/johnhenry/window-algebra/blob/main/docs/api/manager.md#geometry-policies).

`floatingWindows(options)` returns `policies`, the tuple `[constrain/links, constrain/links:integrity]`, typed as exactly those two (not a widened list or a map of handlers):

| Policy | Kind | What it does |
| --- | --- | --- |
| `constrain/links` | preference, weight 1 | For the edited window, solves the whole group with Constrain's affine layout and answers with the nearest placement every link and native limit allows, anchored by the gesture. A host policy that is heavier, or listed first at equal weight, wins its field; the links follow the final placement. `bypass: ['constrain/links']` or `bypass: ['link:<id>']` skips it for one command; a bare `bypass: true` skips it too, but see below. |
| `constrain/links:integrity` | requirement | Names the other members as companions (what the links want of them for the edited window's final place), refuses a placement no active link can live with (`policy-violation`, `conflict`, `detail.reason: 'link-infeasible'`, `detail.blockedBy`) and, **once per accepted move, resize or snap over the final joint placement** (`checkAll`, with Window Algebra's `ctx.proposal` and `ctx.settled`), refuses one in which any member ended anywhere but where the links put it (`detail.reason: 'link-broken'`, a `host-policy` item in `detail.blockedBy`, naming the policies that Window Algebra's `ctx.settled.changedBy` says moved it, or a `native-limit` item when only its own size limits did). `checkAll` leaves other commands alone: a change of a member's size limits is repaired by the connection (below), and a cancel or restore goes back to a layout that held. A requirement is not bypassed in general: it stands aside only for the explicit names `constrain/links` and `link:<id>` (and then exempts exactly those links). |

List your own policies before or after them as you like. They are pure, so a replay with the same policies lands on the same state: `replay(wm.origin, wm.log, wm.extensions, { extensionData: floating.extensionData })`. Without a manager, `createGeometryPipeline(floating.policies).extensions` goes to `update`, `batch` and `replay`.

Because the integrity requirement judges what will be **stored**, a host requirement that clamps a linked window (a cap on Mars's `x`, say) cannot leave a link silently broken: the whole command is refused with `blockedBy: [{ kind: 'host-policy', window: 'mars', expected, proposed, policies: ['cap-mars'] }]` and `describeRejection` words it ("another policy kept mars from where the links put it"). A host requirement that clamps the *edited* window itself is fine: the links follow the final placement. A `bypass: true` (a snap bypass from an edit session, say) turns off preferences such as grids and magnets, not the links.

One joint solve serves a whole command: the preference's answer is remembered for the requirement's companions and checks, so a pointer move costs one solve however many windows are linked (see [Limits](#limits-and-honest-limitations) for the numbers).

The links themselves are read from the state the policies are handed (see [Persistence](#persistence-and-history)), so there is no hidden second model to fall out of step.

### What a link is

```js
connection.add({
  id: 'planets',                 // optional; link-1, link-2, ... when omitted
  members: ['earth', 'mars'],    // 2 to 16 windows, in order: ids, or references from wm.ref(id); a group holds at most 6
  axis: 'x',                     // 'x' side by side (default), 'y' stacked
  order: 'logical',              // 'logical' (reading direction, default) or 'physical' (left to right on screen)
  gap: 24,                       // a fixed distance in stage units (default 0)
  size: 'width',                 // equal 'width' (default), 'height', 'both' or 'none'
  align: 'start',                // other axis: 'start' (tops for x), 'center' or 'end'
  enabled: true,
});
```

Every rule is required (the link either holds or the edit is adjusted or refused). The solver is the [affine layout](model.md) with the stage as its container, built from the same [recipes](recipes.md) (`rightOf`/`below`, `equalWidth`, `alignTop` and the rest). Each window's native limits are required rules too: `minWidth`, `maxWidth`, `minHeight`, `maxHeight`, an exact `aspectRatio` and a `{ min, max }` aspect range. A size increment is not affine, so a size is rounded onto its grid and solved again with that size required (`increments`); an increment together with an aspect ratio makes the window ineligible (`conflicting-limits`), as the manager would apply both in an order a joint solve cannot mirror.

## Moves, resizes and gesture intent

A move keeps every size (the dragged window's size is required, since a move cannot change it) and carries the others along. A resize keeps the edge opposite the grabbed one, read from the gesture's [intent](https://github.com/johnhenry/window-algebra/blob/main/docs/api/manager.md#gesture-intent): `logical.inline` and `logical.block` become Constrain's [`preserve`](model.md#edit-intent-and-resize-anchors) (`start` keeps the end, and the reverse); a pinch keeps the center; a snap commit and a programmatic edit set only what they ask. Fields a command did not ask for are preserved, so `wm.move('a', { x })` does not drag `y` along. Each of the eight edges and corners holds, from either window, with the opposite edge anchored.

All affected placements are staged in one native operation: the edited window and every companion go through the manager's own handler (so its size limits apply once more, and your requirements repair and check each companion), and any failure rejects the whole command and keeps the state. `result.policies.companions` lists who moved with it and `result.edits` has requested and accepted values for each window.

## Refusals and why

A placement the links cannot take is refused with the shared contract (`ok: false`, `outcome: 'rejected'`, `reason: 'policy-violation'`, `category: 'conflict'`) and `detail`:

```js
{ reason: 'link-infeasible', window: 'mars', links: ['planets'], message: 'Linked windows cannot take that place: …',
  blockedBy: [
    { kind: 'link-gap', link: 'planets', between: ['earth', 'mars'] },
    { kind: 'native-limit', window: 'mars', limit: 'minWidth', value: 300 },
    { kind: 'stage', width: 600, height: 400 },
    { kind: 'pinned', window: 'mars', fields: ['x', 'width'] },   // what the request itself asked for
  ] }
```

`blockedBy` is Constrain's irreducible conflict set (`explainConflict`) mapped back to named things: a minimal list, not every cause. The state, the log and history are untouched. Route it to the host through the manager's existing hook, or the connection:

```js
createWindowManager({ policies, onRejected: (event, command) => toast(describeRejection(event, command).message) });
connection.onRejected(({ window, links, blockedBy, message }) => show(message)); // returns a release
```

Neither hook fires for `simulate`. A suspended link (below) is not a refusal: the windows simply move independently.

## Suspension and resuming

A link acts only while it is enabled and every member is eligible. Otherwise it is **suspended**, never an error, and `link.status` says why (`{ state: 'suspended', reasons: [{ window, reason }] }`):

| Reason | When |
| --- | --- |
| `unknown-window` | A member was closed (or never existed after a restore). |
| `minimized`, `maximized`, `fullscreen`, `popped-out` | The member is not in its normal state. |
| `tiled` | A layout positions it. A tiled window in a `floating` layout is floating and eligible. |
| `scratchpad`, `different-workspaces` | Hidden, or members on different workspaces. |
| `not-a-window` | A dialog, popover or other CSS-positioned role. |
| `unresolved-placement`, `degenerate-size` | `x`/`y` is `"center"` or a CSS length (never read as pixels), or a size under 0.001. |
| `conflicting-limits` | Size increments together with an aspect ratio. |
| `stage-hidden`, `stage-zero-size`, `stage-unresolved`, `stage-unavailable` | See [the stage](#the-stage-reflow-and-coordinates). |

Only the links that contain an ineligible window are suspended; other links, and the other members' other links, keep acting. **Resuming is by itself and lazy:** nothing moves when a link resumes (a window you restored is not teleported), and the next edit of any member repairs the group. If it cannot be repaired (the stage is too small, a limit forbids it) that edit is refused with the reasons above, and the [bypass](#bypassing-the-links-for-one-gesture) moves the window anyway. `connection.realign(id?)` repairs the group explicitly in one history step, and `link.enable()` places the windows first and is refused, changing nothing, when it cannot (`{ place: false }` only flips the flag).

A window created later under the id of a closed member is that member: identity is the id, as for [window references](https://github.com/johnhenry/window-algebra/blob/main/docs/api/manager.md#window-references). A link names a window; it never holds a record. `connection.prune()` removes the links that name a window that is gone, in one step.

## Groups

```js
const planets = connection.add({ id: 'planets', members: ['earth', 'mars'] }).link;  // a handle
connection.links;               // every link: record, member references, status
planets.disable();              // independent again, in place; the same as connection.disable('planets')
planets.enable();               // placed back, one step; refused with reasons when infeasible
planets.update({ gap: 40 });    // members and options; the id never changes
planets.remove();               // handle.exists is now false; operations are refused as unknown-link
```

- **Multiple groups.** Links that share no window are independent: an edit of one never reads or moves the other.
- **Overlapping membership.** Links that share a window form one **component**, solved as one problem: `a–b` and `b–c` move all three from either end; a window in two links has both sets of rules; links that contradict each other (`a–b` and `b–a` with a gap) are refused when added (even with `{ place: false }`), naming both. A component takes at most 6 windows: a link that would join more is refused with `limit-exceeded` (`conflict`, `detail.members`, `detail.limit`) when it is added, updated, imported or restored, and nothing changes.
- **Removing a group** removes only its own link. Shared windows, and every other link, are untouched; a handle for it goes stale (`exists` false) and names the link again if one is added with the same id.
- **Nothing partial.** A link edit is one manager transaction: the link data and every placement, or nothing. Unrelated windows and unrelated history steps are not touched.
- **References.** Members are ids or `wm.ref(id)` references. A reference from another manager (or an object that is not a reference) is `foreign-reference`; a window that does not exist is `unknown-target` (both `missing`); a reference identifies a window, never a rectangle. A Constrain expression such as `layout.refs.a.width` is a different thing and is not accepted as a member.
- **Dispose.** `connection.dispose()`, `connection[Symbol.dispose]()` and `using` are idempotent. They release the manager subscription, the stage subscription, the bypass listeners and any pending reflow. They do not remove the links: those belong to the workspace, and the policies keep enforcing them. Connecting again (`floating.connect(wm)`) finds them, with fresh listeners and none left from before.
- **Automatic membership and conditional activation** ([#26](https://github.com/johnhenry/constrain/issues/26), [#27](https://github.com/johnhenry/constrain/issues/27)) compose without special cases: whatever computes a membership calls `add`/`update` (the result is another link of the same kind, joined into the same component when it shares a window), and a condition calls `enable`/`disable`. The `enabled` flag and the link data are the integration points; removing a manual group never removes a shared window or another group's rules.

## Bypassing the links for one gesture

A command with `bypass: ['constrain/links']` (every link) or `['link:planets']` (that link) ignores the links. A bare `bypass: true` is Window Algebra's "skip every preference" (grids, magnets); the links' integrity requirement is not a preference, so the links still hold. Naming `constrain/links:integrity` does nothing for the same reason. For pointer gestures, wire the connection into `attachInput` so a modifier and an accessible control do it for you:

```js
attachInput({ root, wm, dispatch: command => connection.dispatch(command) });
connection.bypass.attach(document, { key: 'Alt' });   // held while Alt is down; released on keyup, blur and dispose
button.onclick = () => connection.bypass.pending ? connection.bypass.cancel() : connection.bypass.next(); // the accessible equivalent
```

`bypass.next()` makes the next gesture (or the next single command) ignore the links, then they resume; `bypass.hold()` ignores them while the returned release is held. The decision is made **when a gesture starts and kept for all of it**, whatever happens to the key afterwards: a gesture that started with the modifier up stays linked if you press it mid-drag, and one that started with it down stays unlinked when you release it, so the windows never jump mid-drag. The final `commit` carries the decision, and a `cancel` clears it. `connection.preview` only reads it: it neither consumes `bypass.next()` nor records a gesture. `bypass.active`, `bypass.pending` and `bypass.subscribe` let you show the state (the demo uses `aria-pressed`). Programmatic calls bypass with `connection.dispatch({ ..., bypass: ['link:planets'] })` or `wm.dispatch`.

When the bypass ends, the links resume without moving anything; the next edit of a member repairs the group (or is refused with the reasons), as under [Suspension](#suspension-and-resuming).

## The stage, reflow and coordinates

Window Algebra's state does not hold the stage size; the host's renderer does. Give the policies the region linked windows may occupy:

```js
const floating = floatingWindows({ stage: () => ({ width: desktop.clientWidth, height: desktop.clientHeight }) });
floating.stage.set({ width: 800, height: 600 });     // or a rectangle: a work area { x, y, width, height }
floating.stage.observe(desktop);                     // follow an element (ResizeObserver); returns a release
```

A **function** source is asked every time the stage is read (every policy evaluation, every status), so a change nobody announced (a window resized without an observer) is still seen at the next edit; the connection then schedules a reflow, announced to `stage.subscribe` listeners from a microtask, never inside the evaluation. `observe` and `set` are the cheap, immediate ways; the function is the safe fallback. (`set` replaces a function source for good.)

A reading is a `{ width, height }` or `{ x, y, width, height }` in **placement coordinates** (the units a window's `placement` is in: stage CSS pixels, `x` from the inline-start edge), `{ rect, space, spaces, output }` converted from `'viewport'`, `'output'` or `'desktop'` with Window Algebra's [`createCoordinateSpaces`](https://github.com/johnhenry/window-algebra/blob/main/docs/api/geometry.md#coordinate-spaces) (a viewport scale is a zoom: `{ x: 10, y: 20, scale: 0.5 }` makes a 400 × 300 client rectangle an 800 × 600 stage), `{ rect, coordinates: 'physical', stageWidth }` for a physical rectangle under right-to-left (mirrored for you), `{ hidden: true }`, or `null`. A CSS length (`'800px'`), a percentage, a non-finite number, a space without a converter, or a physical rectangle under right-to-left without `stageWidth` is **unresolved**: it is never reinterpreted as pixels, and linking waits (`stage-unresolved`). With `config.bounds: 'none'` (an unbounded canvas) or `contain: false` no stage is needed and windows keep any coordinates; a layout is at most 10000 units a side, so a larger or unbounded stage is cut to that size around the edit.

**Reflow.** When the reading changes, the connection fits the linked windows to it with **staged bounds updates**: one `wm.transaction` for every group together (one command per window that moves, one notification per stage change; groups that cannot take it are skipped), commands marked `history: false`, no manager re-creation, no remount of any surface, and membership, active rules, focus and the undo stack untouched. It runs once per scheduled task (the next animation frame, or the `schedule` you give `connect`), and not at all for a reading equal to the last one, so there is no observer loop. It restores what the user had:

- The connection remembers each member's last placement that came from the user (not from a reflow). After a shrink the windows fit the small stage; **growing it again puts them back where they were**, so repeated shrink and grow cycles return to the same layout.
- A **zero-sized, hidden or unresolved** stage keeps the last accepted layout (the groups report `waiting`), and the links are suspended with `stage-zero-size`, `stage-hidden` or `stage-unresolved`.
- An **infeasibly small** stage (two windows with a 300 px minimum in 500 px) leaves that group where it was (`infeasible`), changes nothing and recovers on the next reading that fits.
- A stage change **during a gesture** (a pointer drag, an edit session) waits for it to commit or cancel, then reflows once. A gesture that ends without either (the edit session was superseded, its window closed, undo or `load` replaced the state) stops waiting at that moment.
- **Undo, redo, restore and load** that bring back a layout larger than the stage reflow it: the windows fit the stage as it is now, and the restored layout is what growing the stage returns to.
- A reflow also repairs a group whose relations are not met (a window restored after minimizing, say); that is the same solve.

Reflow commands are logged (a replay lands on the same state) but are not undo steps of their own: they ride along with the step before them, as every `history: false` command does in Window Algebra. `connection.reflow()` runs one now and returns `{ ok, outcome, groups, stage }`.

**Right to left.** Placements are logical (`x` from the inline-start edge), and so is the solve, so no mirroring happens in it. The grabbed physical edge comes from the intent's `logical` sides (the east grip of an `rtl` window is its inline-start edge: `x` moves and `x + width` is kept). `order: 'logical'` (the default) puts the first member at inline-start; `order: 'physical'` puts it at the left of the screen, which under `rtl` is the larger offset. `align: 'start'` is the block start (top) for `axis: 'x'`, and the inline start for `axis: 'y'`.

## Persistence and history

A link is state. The links are kept in Window Algebra 0.3's **extension-data slot**, under the namespace `'@johnhenry/constrain/window-algebra'` (`state.extensions[NAMESPACE]`, an envelope `{ version, value }` whose `value` is a plain `{ links: [...] }` and whose `version` is `LINK_VERSION` = 2). The slot is saved by `wm.snapshot()` and `serialize()`, restored by `restoreState`/`load`, undone, redone, replayed, cloned and reset exactly like the windows beside it, and **no rule operation touches it**: `setRules`, `config/set` and `rule/*` leave the links alone, and `wm.rules` lists none. Read them with [`readLinks`](#api), `wm.extensionData(NAMESPACE)` or `connection.links`; change them with the connection, not by hand. `floating.extensionData` is the registration to hand `createWindowManager({ extensionData })`: with it the manager validates the links whenever they are set or arrive (by `load`, `restoreState`, `replay` and `clone`), migrates older payloads, and refuses a newer one (`future-extension-version`) or a malformed or contradictory one (`invalid-extension-data`), keeping the manager's state. `connect` throws a `TypeError` when the registration is missing.

- **One step.** Adding, updating, enabling or removing a link is one manager transaction named `Link windows`, `Change link`, `Enable link`, `Disable link`, `Unlink windows`, `Realign linked windows`, `Import links` or `Remove stale links`: the link data and every placement it caused undo and redo together, `wm.undoLabel` reads it, and focus filtering (`history.ignore`) is the manager's own. A drag of a linked window is one gesture step with its companions. A refused edit, a cancelled gesture and a rolled-back transaction leave no step. A change of a member's size limits (`window/set-constraints`) repairs the group in place: the repair rides with that command's step (it is a `history: false` command, like a reflow), so one undo takes the limits and the repair back together; if the group cannot be repaired, `onRejected` says why and nothing moves.
- **Portable snapshot, serialized string.** `wm.snapshot()` is detached plain data; `wm.serialize()` and `JSON.stringify(snapshot)` are strings of it, and either goes to `connection.restore(saved)`. Both carry the links, nothing else: no callbacks, DOM nodes, references or solver instances are serialized (a link is window ids and numbers). The stage, the bypass and the listeners belong to the connection, not to the saved data.
- **`connection.restore(saved)`** checks the link data first, then calls `wm.restoreState`. A malformed or newer link payload, links that contradict each other (`infeasible`, `detail.blockedBy`) or a group past the cap (`limit-exceeded`) is refused and **changes nothing**: the manager (the same state object, the same log) and its links are exactly as they were. A restore is one undo step (with history on), taking the whole workspace and its links back together. A direct `wm.restoreState(saved)` is refused the same way by the registration (`invalid-extension-data`, `future-extension-version`).
- **Versions.** The slot's schema version is 2. Newer data is `future-extension-version` from the manager and `future-version` from `connection.restore` (never downgraded or partly read); malformed data is `invalid-extension-data` / `malformed`; older data goes through the registration's `migrate`. A state saved by **Window Algebra 0.2.0** with an earlier build of this adapter kept each link as an inert carrier rule in `config.rules` (payload version 1): `readLinks` still reads those (`legacy: true`), `connection.restore` converts them into the slot right after the restore, a connection made over a manager that already holds one (or that one is `restoreState`d into) converts it too, and the conversion is quiet (a `history: false` transaction: no undo step of its own), and the next link edit converts it as part of the edit. A carrier of an unsupported, newer or malformed payload is refused by `connection.restore` as before.
- **Missing members.** A link naming a window the restored workspace lacks is kept and suspended with `unknown-window` (`restore(...).suspended` lists them); it resumes when the window exists. `connection.prune()` removes such links.
- **Links alone.** `connection.export()` and `exportLinks(state)` write a `{ kind: 'constrain/window-algebra/links', version, links }` document for an application that keeps link definitions apart from the workspace; `connection.import(doc, { mode: 'replace' | 'merge' })` reads it back in one step (every member must exist; a contradiction or a group past the cap is refused even with `{ place: false }`), `checkLinkDocument(doc)` validates it, and `readLinks(state)` reads a state (it reports unreadable entries as `problems` and never throws).

## Preview

`connection.preview(command)` and `connection.preview(callback)` are Window Algebra's `simulate` (a pure dry run through the same policies; no event, log, history, render or notification) with the bypass applied, plus `moves` (where each window would go). The committed result is the same pure function: the state, `outcome` and `edits` (requested against accepted) are equal, which `tests/window-algebra-policies.test.mjs` checks command by command, and `tests/package-window-algebra.mjs` checks again from an installed tarball. `wm.explainCommand` (with the manager's `explain` module) names the policies that were effective or not applicable.

## Reason table

The adapter's own results use Constrain's [shared contract](lifecycle.md#read-the-result) (`ok`, `outcome`, `reason`, `category`, optional `detail`, `message`). A refusal by the manager itself keeps its own reason (`policy-violation`, `invalid-geometry`, ...) and says `detail.source: 'window-algebra'`. Nothing else is added at the top level: everything beyond `ok`, `outcome`, `reason`, `category` and `message` is under `detail`.

| `reason` | `category` | Where |
| --- | --- | --- |
| `invalid-input` | `invalid` | A link option that is not valid (an unknown key, a CSS-length gap, one member, a repeated member, a bad `mode`). `detail.option` names it. |
| `malformed`, `unsupported-version`, `future-version` | `invalid` | Link data in a snapshot or document: unreadable, a 0.2.0 carrier older than any readable version, newer than this release. |
| `unknown-target`, `foreign-reference` | `missing` | A member window that does not exist; a reference from another manager. |
| `unknown-link` | `missing` | A link id (or a stale handle) that names no link. |
| `duplicate-link` | `conflict` | A link with that id exists. |
| `infeasible` | `conflict` | The windows cannot satisfy the links and limits at once, or the links contradict each other (`detail.blockedBy`, `detail.links`); also a restore or import of contradictory links. |
| `limit-exceeded` | `conflict` | A group of more than 6 windows (`detail.members`, `detail.limit`), or more rules than Constrain's limits. |
| `stage-unavailable` | `conflict` | A placement was asked for and there is no usable stage (`detail.reason`). |
| `disposed` | `conflict` | The connection was disposed. |
| `solver-threw` | `failed` | An unexpected solver error (a bug; please report). |
| `policy-violation` (`detail.reason: 'link-infeasible'` or `'link-broken'`) | `conflict` | A gesture or command the links cannot take, or after which a host policy would leave a link broken (from the manager). |

## Limits and honest limitations

- Placements are numeric. A window with `"center"` or a CSS-length `x`/`y` is ineligible until it has a number (center it yourself, then link it).
- Links are kept inside the stage unless the canvas is unbounded or `contain: false`. A window larger than the stage makes its links infeasible, not clipped.
- At most **6 windows per group** (the links joined by shared members), links of 2 to 16 members (a link of more than 6 is refused as a group), and 10000 units a side per solve (a larger stage is cut around the edit).
- Rotation and skew are not modelled (Window Algebra's coordinate spaces are a translation and a uniform scale).
- A pointer move or resize costs **one** joint solve (the preference's answer is shared with the requirement), memoized per request. Measured with `npm run bench:windows` (Node 26.8, AMD Ryzen Z1 Extreme, 40 pointer events per gesture, median / 90th percentile), through a real manager with the policies:

  | Windows in the group | Move | Resize |
  | --- | --- | --- |
  | 2 | 2 / 3 ms | 2 / 2 ms |
  | 4 | 2 / 3 ms | 4 / 5 ms |
  | 6 (the cap) | 3 / 4 ms | 6 / 8 ms |

  That is why a group holds at most 6 windows: the cost grows faster than the count (a 16-window group measured 60 ms per move, 440 ms before the joint solve was shared), and a pointer event has about 16 ms in a frame. Split a bigger set into groups that share no window.
- Reflow does not make windows follow a stage that is hidden or unresolved; it waits.
- Draggability (`draggable: false`) is the input adapter's: a pinned member can still be moved along as a companion, as the manager does for any command.

## API

`floatingWindows`, `createStage`, `readLinks`, `exportLinks`, `checkLinkDocument`, `describeRejection`, `LINK_VERSION`, `POLICY_NAME` and `INTEGRITY_NAME` are described, with their signatures, in the [API reference](https://johnhenry.github.io/constrain/api.html). The connection and its members (`add`, `update`, `remove`, `enable`, `disable`, `toggle`, `realign`, `prune`, `reflow`, `dispatch`, `preview`, `onRejected`, `export`, `import`, `restore`, `bypass`, `dispose`) are typed in `extensions/window-algebra.d.mts` and described above.
