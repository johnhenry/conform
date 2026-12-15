# Editing state

Use the same operations on a numeric model, layout or palette. The model owns its numbers. Render accepted values, including after a rejected or limited edit. Never mirror one field into another with two competing change handlers.

```js
import { constrain, equal, atMost } from '@johnhenry/constrain';

const model = constrain({ start: 0, end: 10, duration: 10 });
const { start, end, duration } = model.refs;
model.add(equal(duration, end.minus(start)));
const cap = model.add(atMost(duration, 30, { name: 'Clip limit' }));
if (!cap.ok) throw new Error(cap.message);

const stop = model.subscribe(duration, seconds => console.log(seconds));
model.edit(duration, 45);
console.log(model.explain(duration));
// { requested: 45, accepted: 30, limitedBy: ['Clip limit'] }
stop();
```

`explain` checks the most recent successful edit and also lists structured `limits`, see [Why a request was limited or rejected](#why-a-request-was-limited-or-rejected). On demand it repeats that edit without each enabled rule in turn and lists names or IDs whose removal gets closer. This can take one solve per rule. Keep it out of pointer loops. A missing name proves nothing about jointly binding rules, built-in bounds or alternative optima. A target outside the edit has `requested: null`. Other successful mutations clear the record. Rejected mutations return their own reason and message.

## Read the result

Every mutation on a layout, scalar model or palette returns the same discriminated shape. Branch on `ok` first, then on `outcome`.

| `ok` | `outcome` | Meaning | Extra fields |
| --- | --- | --- | --- |
| `true` | `applied` | The mutation changed the model and every requested value was accepted. | `values`, `edits`, `handle` after `add` and `replace` |
| `true` | `adjusted` | The mutation was accepted, but the solver moved at least one requested value (a rule, bound or stage limit). | same, and at least one `edits` entry has `requested !== accepted` |
| `true` | `unchanged` | The accepted state is the same afterwards, within solver noise (1e-9): a repeated edit, an empty undo, `clear()` with no rules. It adds no undo step, sends no notification and leaves the redo stack alone, however the solver rounded. | same |
| `false` | `rejected` | Nothing changed. | `reason`, `category`, `message`, `values`, layout `draft` for conflicts |

```js
const answer = model.edit(duration, 45);
if (answer.ok) {
  console.log(answer.outcome, answer.edits);
  // 'adjusted' [{ path: 'duration', requested: 45, accepted: 30 }]
} else {
  console.warn(answer.reason, answer.message);
}
```

`edits` lists each edit target with the number you asked for and the number the solver accepted. `path` is the variable (`photo.width`, `duration`, `container.width`) or a derived edge (`photo.right`, `photo.centerX`); it is `null` when no owned path names the expression, such as a nonlinear expression. The array is empty for operations that are not edits, and a transaction concatenates the edits of its steps in order. `values` is always the accepted state, including after a rejection.

Every failure, from a mutation or from a snapshot function, has the same fields: `reason` is the stable machine code, `detail` is optional structured data (absent unless a failure has some), and `message` is human text. There is no `code` field. `category` is the coarse class every failure falls in (`invalid`, `missing`, `conflict` or `failed`, below). Messages can change between releases; reasons do not. This is the contract shared with Window Algebra and ecmanim, defined once in the [shared contract](shared-contract.md#results-and-failures).

| `reason` | `category` | Class | Typical cause |
| --- | --- | --- | --- |
| `invalid-input` | `invalid` | Malformed input | Non-finite or non-numeric values, empty or unknown patch keys, bad options |
| `unknown-target` | `missing` | Absent target | An object, path or color that does not exist |
| `foreign-reference` | `missing` | Absent target | A reference from another model or a deleted object |
| `unknown-rule` | `missing` | Absent target | A handle or rule ID that is not installed |
| `limit-exceeded` | `conflict` | Refused | More than 16 objects, 64 rule groups or 2048 constraints (or, in the core, a state that has issued every rule ID) |
| `duplicate-id` | `conflict` | Refused | `presetCommand` when the instance of a preset is already applied (`detail.collision`); the `commands` module only |
| `infeasible` | `conflict` | Infeasible | Required rules and built-in limits cannot all hold |
| `domain` | `conflict` | Refused value | Palette gamut, square root of a negative, divide by zero |
| `unresolved` | `failed` | Inconclusive | The local nonlinear search did not converge. This does not prove infeasibility |

The optional [ecmanim entry](ecmanim.md) uses the same fields and adds reasons of its own. Each maps to one category, and it reuses `unknown-target` (an id that is not in the scene) rather than a name of its own:

| `reason` | `category` | Class | Typical cause |
| --- | --- | --- | --- |
| `space-mismatch` | `invalid` | Malformed input | A measurement, its text metrics or its anchor report is in a different coordinate space than the scene, or an anchor's space differs from the problem's and no `anchorTransform` was given |
| `degenerate-size` | `invalid` | Malformed input | A movable item smaller than 1e-6 units |
| `nested-targets` | `invalid` | Malformed input | A group and one of its descendants are both movable |
| `duplicate-id` | `conflict` | Refused | Two measurements, or two labels, with one id |
| `unsupported-geometry` | `invalid` | Malformed input | An obstacle or exclusion that is not a rectangle |
| `size-changed` | `invalid` | Malformed input | A rectangle's size differs from its measurement |
| `stale-measurement` | `missing` | Absent target | `applyPlan` found geometry that changed since it was measured |
| `metric-unavailable` | `missing` | Absent target | A text metric is `null`, missing or `unavailable` |
| `unknown-anchor` | `missing` | Absent target | An anchor name that does not exist |
| `anchor-unavailable` | `missing` | Absent target | ecmanim listed the anchor under `undefinedAnchors`, a path sample index is past the samples, or an anchor lookup returned `{ ok: false }` |
| `plan-rejected` | `conflict` | Refused | A chosen arrangement could not be committed |
| `budget-exhausted` | `conflict` | Inconclusive | The collision search ran out of solves with no arrangement in hand. It does not prove infeasibility |
| `apply-failed` | `failed` | Internal | A write threw in `applyPlan`; `detail.restored` says whether the rollback worked |
| `solver-threw` | `failed` | Internal | A measure callback or an unexpected error in a solver |
| `stale-candidate` | `missing` | Absent target | A repair was suggested for an older revision of the composition |
| `unknown-candidate` | `missing` | Absent target | A repair this composition did not suggest |
| `detached` | `missing` | Absent target | A binding was used after `dispose` |
| `stale-bake` | `missing` | Absent target | A baked track's source, fonts, camera, solver or space changed, or it was invalidated by hand; `detail.changed` names what |
| `no-bake` | `missing` | Absent target | A bake store has nothing to rebake |
| `repeated-state` | `conflict` | Refused | A repair would return to a composition the chain already visited |
| `not-approved` | `conflict` | Refused | A repair needs an approval (reflow) the composition did not grant |
| `no-match` | `conflict` | Refused | No variant matches and the fallback is `reject` |
| `inverse-impossible` | `conflict` | Refused | A bake has no authoring (or is a merge): procedural bindings cannot be recovered from samples |
| `cancelled` | `failed` | Internal | An `AbortSignal` stopped baking or label motion planning; partial work is not returned as a result |
| `bake-failed` | `failed` | Internal | The solver failed or threw while baking; the last good bake is returned as `retained` |

Snapshot failures use the same fields and the same categories:

| `reason` | `category` |
| --- | --- |
| `malformed`, `unknown-kind`, `unsupported-version`, `future-version`, `solver-mismatch`, `incompatible-kind` | `invalid` |
| `missing-solver` | `missing` |
| `restore-failed` | `failed` |

`category` is a closed set shared with Window Algebra and ecmanim ([shared contract](shared-contract.md#results-and-failures)): `invalid` (malformed input, wrong types, bad options), `missing` (an unknown or stale target, rule, path or reference), `conflict` (infeasible, over a limit, domain or policy refusal) and `failed` (could not complete: an internal error, an unavailable dependency, or cancelled by the caller). Every `reason` maps to exactly one, and a reason name has the same category in every library (`limit-exceeded` and `duplicate-id` are `conflict` everywhere). A reason that no table lists, such as one an extension supplies, is `conflict`.

Three situations are kept apart. A request the model cannot read is **malformed** (`invalid-input` and its siblings). A request whose required rules cannot hold together is **infeasible** (`infeasible`) and is rejected. A request that is feasible but would pass a limit is not an error: it is **adjusted**, and `edits` shows how far the limit moved it. Code written against `0.1.0` must read `reason` where it read `code`, and `category` where it read the old `reason`; see [the 0.2.0 migration notes](migration/0.2.0.md).

The optional [Window Algebra entry](window-algebra.md) uses the same fields for its link requests and adds reasons of its own (a refusal by the manager keeps the manager's reason, with `detail.source: 'window-algebra'`):

| `reason` | `category` | Class | Typical cause |
| --- | --- | --- | --- |
| `invalid-input`, `self-referential-condition`, `malformed`, `unsupported-version`, `future-version` | `invalid` | Malformed input | A bad link option, a group condition that reads what the group itself places, or link data that is unreadable, older than any readable version or newer than this release |
| `unknown-target`, `foreign-reference`, `unknown-link`, `unknown-group`, `no-candidate` | `missing` | Absent target | A member window that does not exist, a reference from another manager, a link id or stale handle, a group that was never defined, or no window close enough to link to |
| `duplicate-link`, `infeasible`, `limit-exceeded`, `stage-unavailable`, `disposed`, `nonportable`, `nothing-to-undo` | `conflict` | Refused | A link id in use, windows that cannot satisfy the links and limits at once (`detail.blockedBy`), more than 6 windows in one group, contradictory links in a restore or import, no usable stage, a disposed connection |
| `solver-threw` | `failed` | Internal | An unexpected solver error |

`simulate` and `transaction` return the same shapes. A failed step makes the whole call `rejected` with that step's `reason` and `category`, and `values` are the accepted values from before the call. A callback that throws rethrows; nothing is returned.

The vocabulary matches [Window Algebra's command outcomes](https://github.com/johnhenry/window-algebra/issues/25): `applied`, `adjusted`, `unchanged` and `rejected`, a boolean `ok`, stable error codes, and requested versus accepted geometry. Constrain's results keep their domain payloads (values, handles, drafts) and do not carry an event log.

## Why a request was limited or rejected

| Situation | Where to look | Cost |
| --- | --- | --- |
| Malformed input | `reason` and `message` on the rejected result | none |
| Feasible edit stopped at a limit | `outcome: 'adjusted'`, `edits`, then `model.explain(target).limits` | one solve per enabled rule and built-in limit, on demand |
| Infeasible rule set | `model.explainConflict()`, or `{ diagnose: true }` on `simulate` and `transaction` | one solve to confirm, then one per enabled required rule and one per built-in limit, on demand |

Nothing is computed unless you ask. The two diagnostics replay the failed or accepted request on private copies; accepted state, history, subscriptions and the `explain` record stay as they were. Keep them out of pointer loops.

```js
const attempt = layout.add(atLeast(photo.width, 700, { name: 'Photo minimum' }));
if (!attempt.ok && attempt.reason === 'infeasible') {
  const why = layout.explainConflict();
  console.log(why.rules);  // [{ id: 'r2', name: 'Photo minimum', type: 'atLeast', strength: 'required' }]
  console.log(why.bounds); // [{ kind: 'container', width: 600, height: 400 }]
}
```

`explainConflict()` reports the latest rejected mutation when it was an affine infeasibility, otherwise `null`. It returns `null` after any later accepted mutation, `undo`, `redo` or `reset`, and after a rejected `transaction` (the transaction rolled back, so the earlier explanation no longer matches; pass `{ diagnose: true }` to the transaction to explain it). A `simulate` never changes it. It first confirms the conflict with one solve, then runs a deletion filter over the enabled required rules (strength `required`, plus the required total and bounds inside a `distribute`). The reported `rules` are **irreducible** (the `minimal: true` flag means exactly this): remove any one and the rest, with the listed limits, can hold. That is not the same as the smallest possible set, and it is not the only one: a model can contain several independent conflicts or alternative explanations, and the filter reports the first it reaches, in rule-ID order, so the answer is deterministic. Soft preferences cannot cause infeasibility and are never listed. `bounds` names the built-in limits (a scalar or palette bound, or a layout `container`, `inset` or `minSize`) that, relaxed on their own, resolve the conflict for the reported rules, with one extra solve per limit. It is empty when the rules contradict each other without help from a limit, and it lists every built-in limit when the conflict exists with no rules at all. `edits` repeats the edit targets of the same callback for context: edits are strong preferences and can never make a model infeasible. Rules are identified by their stored ID, which is stable across save and restore, and by their name when you gave one. Nonlinear expressions and the local solver cannot prove infeasibility, so those failures return `null`.

`explain(target).limits` answers the other question, why an edit stopped short. It lists every enabled rule (`{ kind: 'rule', id, name? }`) and built-in limit (`{ kind: 'bound', path, min?, max? }`, `{ kind: 'container' }`, `{ kind: 'inset' }`, `{ kind: 'minSize' }`) whose removal on its own moves the accepted value closer to the request. `limitedBy` is kept for compatibility and lists only rules, by name or ID. A missing entry proves nothing about limits that only matter together.

After removing one implicated rule the same request is accepted and `explainConflict()` returns `null` again.

## Make changes safely

```js
const candidate = model.simulate(m => m.edit(duration, 12));
console.log(candidate.values.duration, model.values.duration); // 12, 30
const changed = model.transaction(m => {
  m.disable(cap.handle);
  m.edit(duration, 45);
});
if (changed.ok) model.undo(); // restores 30 and the limit
model.redo();
model.enable(cap.handle); // reapplies the limit
```

Each step solves in order. Use a single `add` or `replace` for rules that must enter together. One failed mutation rolls back the whole callback even if ignored. Exceptions roll back and propagate.

### `simulate(fn)` and `transaction(fn, { name })`

Both take the same synchronous callback and run it against a staged copy of the model. Give a callback to `simulate` to see what `transaction` would do, then give the same callback to `transaction` to do it:

```js
const edit = m => { m.edit(duration, 12); return m.value(duration); };
const trial = model.simulate(edit); // candidate or failure, nothing committed
if (trial.ok) model.transaction(edit, { name: 'Shorten clip' });
```

- **Same outcome.** From the same starting state the two calls return the same candidate values, the same outcome (`applied`, `adjusted` or `unchanged`, with the same `edits`), the same failure (`reason`, `category`, `message`, `values`) and rethrow the same exception. `transaction` then keeps the result, as one undo step and at most one notification. `simulate` never does.
- **Nothing committed.** A simulation never changes values, rules, rule handles (a handle created inside a simulation, or inside a transaction that rolls back, never becomes valid: `has` is false for it and `remove` rejects it, even after later real rules are added; rule IDs can skip numbers), undo and redo history, `undoLabel`, `redoLabel`, `canReset`, `explain` diagnostics or subscriber notifications. This holds when a step is rejected, when the callback throws and when it returns a promise.
- **Nested.** Calling `simulate` or `transaction` inside either one throws, as do `undo`, `redo` and `beginEdit`. A listener cannot start one during a notification.
- **Asynchronous.** An `async` function, or a callback that returns a thenable, throws `TypeError`. A callback that returns a promise has already run when this is detected, and its model edits are rolled back. The model object passed to the callback stops working when `simulate` or `transaction` returns: any later use, such as a deferred edit inside a `.then`, throws `TypeError` and changes nothing. Await your own work first, then call `simulate` or `transaction` synchronously.
- **Model edits versus side effects.** Rollback covers edits made through the model. It cannot undo what your callback does elsewhere: network requests, DOM writes, logging or changes to your own variables. Keep callbacks pure or collect effects after you read the result.

- **Adjusted means the final word.** When a callback edits one path more than once, `outcome` and `change.context.adjusted` judge only the last edit of that path: an edit that was clamped and then replaced by one that landed exactly is `applied`. `edits` still lists every step in order.
- **Options.** `simulate(fn, options)` and `transaction(fn, options)` accept `{ context, diagnose }` (and `{ name }`, which `simulate` ignores). Unknown keys throw. `context` and `diagnose` are described next.

This is the planned model-side half of a pairing with Window Algebra's batch and simulation API, which is not shipped yet ([johnhenry/window-algebra#17](https://github.com/johnhenry/window-algebra/issues/17) is open). The agreed contract for both libraries is one callback shape, a dry run that notifies, renders, runs effects and commits history never, and a real run with one history step. Constrain stays independent. It does not import Window Algebra, so a host that uses both runs one callback against each library and commits only when both candidates are acceptable.

```js
const drag = samples => {
  using gesture = model.beginEdit(duration);
  for (const seconds of samples) {
    const next = gesture.update(seconds);
    if (!next.ok) return next; // scope exit cancels
    console.log(next.values); // render a transient preview
  }
  return gesture.commit();
};
drag([8, 12, 15]);
```

For gestures spanning DOM events, hold the gesture until pointerup or pointercancel and explicitly call `commit()` or `cancel()`. A scoped `using` in pointerdown would cancel too soon.

### Change summaries

Pass `context: true` to get the accepted change beside the result, for a committed `transaction` or a `simulate`:

```js
const trial = model.simulate(m => m.edit(duration, 45), { context: true });
if (trial.ok) {
  const { diff, context } = trial.change;
  console.log(context.requested);   // ['duration']
  console.log(context.adjusted);    // ['duration']  (45 was asked, 30 accepted)
  console.log(context.affected);    // other variables that changed, such as ['end']
  console.log(context.rules);       // [{ id: 'r1', name: 'Clip limit' }]
  console.log(diff.values);         // [{ path: 'duration', change: 'changed', before: 10, after: 30 }, ...]
}
```

`change.diff` is a [snapshot diff](#compare-snapshots). `change.context` is built from the calls the callback made, never from two snapshots:

- `requested`: the labels of the edit targets, sorted. `adjusted` is the subset whose accepted value differs from the request, judged by the last edit of each path.
- `affected`: variables that changed without being an edit target, sorted. Variables touched by a requested derived edge (for example `photo.right` touches `photo.x` and `photo.width`) count as requested, not affected.
- `rules`: enabled rules that mention any requested or changed variable, sorted by ID. This is a set of contributors, **not** a causal chain. It does not say which rule moved which value or in what order the solver considered them.
- `replacements`: each `replace` call as `{ removed, added }` rule IDs. A diff alone cannot pair them because `replace` creates new IDs.

A no-op gives an empty diff and outcome `unchanged`, but the context is not empty: `requested` still names what the callback asked for and `rules` lists the enabled rules that touch it, because the context describes the calls, not the result. `affected` and `adjusted` are empty. A rejected call has no `change`. For undo, redo and committed gestures, take a snapshot before and after and call `diffSnapshots`: the diff of an undo is the inverse of the diff of the change it undoes. Plain `edit` results carry `edits` but no `change`; wrap the edit in `simulate` or `transaction` when you want the summary.

## Travel through history

Every committed change is one history step: a single `edit`, `add`, `remove`, `replace`, `enable`, `disable`, `toggle`, `clear`, `resize`, `addObject`, `deleteObject` or `reset`, one committed `transaction`, or one committed gesture. A step is never partly undone: a transaction or gesture is one step however many calls it contained, and a cancelled gesture, a rejected transaction, a simulation and an unchanged request record nothing. `undo` and `redo` are not steps themselves.

Each step carries immutable metadata, recorded when it commits, so you can ask about history without recording commands:

```js
const { undo, redo } = model.history;   // next-to-undo first, next-to-redo first
console.log(undo[0]);
// { kind: 'transaction', label: 'Resize both', paths: ['a.width', 'b.width'], rules: [], categories: ['edit'] }
```

| Field | Meaning |
| --- | --- |
| `kind` | The mutation name, `transaction` or `gesture`. |
| `label` | The transaction's `name`, otherwise `null`. It is what `undoLabel` and `redoLabel` read. |
| `paths` | Sorted, unique: the edit targets plus every value path that moved, including values that moved because a rule propagated the change, and the paths of a deleted or added layout object. |
| `rules` | Sorted rule IDs the step added, removed, replaced (old and new), enabled, disabled or cleared. |
| `categories` | Any of `edit` (a value edit), `rule` (the rule set), `object` (layout objects or the canvas) and `reset`. A transaction has the union of its calls. |

The steps are frozen. Reading `history`, `canUndoWhere` and `canRedoWhere` never changes values, rules, history, labels, diagnostics or notifications. Metadata is computed at commit time from the values before and after (one extra read of the values per recorded step), not from stored commands, and it is not part of a snapshot.

### Filtered undo and redo

```js
if (model.canUndoWhere({ path: 'duration' })) model.undo({ where: { path: 'duration' } });
model.redo({ where: step => step.label === 'Resize both' });
```

`where` is a predicate over a step, or a matcher with any of `label`, `kind` (exact), `path`, `category` and `rule` (the step must contain it). Every key given must match. A `where` that is neither (or an options object with another key) throws `TypeError`. `undo()`, `undo({})` and `undo({ where: undefined })` are the same plain undo. The predicate may read the model but not change it: an edit, `undo` or any other mutation inside a `where` throws `Cannot mutate during a where predicate` (the guard a notification has) and nothing moves.

These semantics are the same as `undo({ where })` and `redo({ where })` in [Window Algebra](https://github.com/johnhenry/window-algebra/blob/main/docs/api/manager.md#undoing-only-some-steps), applied to step metadata instead of a step's commands (a step matches when any of its recorded paths, rules or categories does):

- **Undo** looks from the newest step backwards and goes back through the **nearest** matching step. **Every step on the way moves too**, in order, because history holds whole states: it cannot take back one step and keep a later one that does not match. It skips back over non-matching steps; it does not reorder them.
- **Redo** looks from the next redo step forwards and goes through the **next** matching step, redoing every step before it.
- The moved steps keep their metadata, so `redoLabel`, `history.redo` and a later filtered `redo` see them.
- It is one notification, however many steps moved, and one result with the outcome `applied` (or `adjusted` or `unchanged`, as for plain `undo`) and the same `edits` shape.
- **No match** (including an empty stack) is a successful no-op: `{ ok: true, outcome: 'unchanged', edits: [], values }`, no notification, nothing moved, and the redo stack is kept.

```js
// steps, newest first: [edit total, edit c, edit b, edit a]
model.undo({ where: { path: 'b' } });   // takes back total, c and b; a stays
model.history.redo.map(step => step.paths[0]); // ['b', 'c', 'total']  (next redo first)
model.redo({ where: { path: 'c' } });   // redoes b and c; total stays undone
```

Gestures and transactions are indivisible: a `where` that matches one path a gesture touched takes the whole gesture, never one of its updates.

### Exclusion is not skipping

Two different ideas are easy to confuse:

- **Skipping** is what filtered travel does. The steps stay in history; `undo({ where })` jumps back over those that do not match, taking them with it, and `redo` brings them back.
- **Exclusion** keeps something out of history in the first place, so plain `undo` never stops at it. Window Algebra does this per command (`history.ignore`, `history: false`). Constrain does it per **model**: create it with `history: false` and nothing is recorded (`canUndo` and `canRedo` are false, `history` is empty, `undo` and `redo` are `unchanged` no-ops) or `history: { limit: 20 }` to bound it (the oldest step is dropped first, 1 to 1000; the default is 100). Constrain has no per-mutation exclusion. To keep a change out of undo, make it on a model that does not record, or use `simulate` for a change that should never be recorded. `clearHistory()` forgets the steps and keeps the state, and `reset()` is itself a step that can be undone.

`clone()`, `createLayout.from`, `createModel.from`, `createPalette.from` and `restoreSnapshot` keep or take the setting: pass `{ history }` to the `from` functions and to `restoreSnapshot`; `clone()` copies the model's own setting.

### Save points and dirty state

```js
model.markSaved();            // the current accepted state is the save point (a new model starts with its construction state)
model.edit('duration', 12);
model.dirty;                  // true
model.undo();
model.dirty;                  // false: back at the save point
```

`dirty` compares the accepted values and rules with the save point (within the 1e-9 solver tolerance), so it is independent of how many steps were taken: undoing back to the save point, or editing a value back to it, is clean. It needs no history and works with `history: false`. `reset()` is dirty unless the save point is the construction state. `clearHistory()` and `simulate` leave it alone. It is not part of a snapshot; `restoreSnapshot` and `clone()` start a new save point at the restored state.

### Recording and replaying a session

A history step says what moved; a [recording](recording.md) says which edits did it. `recordEdits(model)` (in `@johnhenry/constrain/recording`) is opt-in and keeps accepted commands in the [core's command format](core.md#commands), a transaction as one batch, a gesture as one entry, and undo and redo as entries, so a replay on the core reproduces the state, the steps and the branch invalidation (an edit after an undo clears redo). It is how a bug report carries "what I did", and [sync](sync.md) uses the same entries.

## Save and restore

```js
const json = JSON.stringify(model.snapshot);
const restored = constrain.from(JSON.parse(json));
const branch = restored.clone();
branch.edit(branch.refs.duration, 8);
branch.reset(); // back to the cloned starting point
```

Use `createLayout.from` for version 2 layouts or `createPalette.from` for version 1 palettes. Nonlinear scalar snapshots require `constrain.from(saved, { solver: nonlinear() })`. Numeric snapshots use version 1 and kind `scalars`. Save committed snapshots only. The `from` factories throw on bad data. Handles identify rule IDs within a model. Reacquire references after restore. Reset is undoable and restores the construction state, including imported rules when constructed from a snapshot.

### Validate and migrate untrusted snapshots

Saved designs outlive the code that wrote them, so validate before you restore. `checkSnapshot`, `migrateSnapshot` and `restoreSnapshot` never throw on bad data (a `null` options argument, a throwing `Proxy` trap or a revoked proxy is reported as `malformed` or ignored), never change their input and never touch a live model. Only programmer errors throw: `diffSnapshots` throws `TypeError` for a negative or non-finite `tolerance`. Input is bounded while it is copied (at most 1024 entries per array or object and 200,000 values overall), so an oversized snapshot is refused quickly as `malformed`:

```js
import { checkSnapshot, migrateSnapshot, restoreSnapshot } from '@johnhenry/constrain';

const saved = JSON.parse(localStorage.getItem('design'));
const report = checkSnapshot(saved);          // can this library read it?
if (!report.ok) return console.warn(report.reason, report.path, report.message);

const next = migrateSnapshot(saved);          // current-format copy; `saved` is unchanged
const loaded = restoreSnapshot(saved);        // validate, migrate and build in one call
if (loaded.ok) live = loaded.model;           // on failure `live` is still the old model
```

| Kind | Current version | Readable versions |
| --- | --- | --- |
| `layout` (`kind: 'layout'`; snapshots saved without `kind` are still read) | 2 | 2 |
| `scalars` | 1 | 1 |
| `palette` | 1 | 1 |

No older format was ever published, so no migration step exists yet. The migration table is data: when a format changes, its version is bumped, the previous validator stays registered and one function upgrades each version to the next. Every step runs between two validations, so corruption is caught on the way in and a faulty migration on the way out. A current-version snapshot migrates to an equal copy, and migrating the result again changes nothing.

Failures are distinct, and each has a `reason`:

| `reason` | Meaning |
| --- | --- |
| `malformed` | Not plain data, or a field is missing, mistyped, out of range, duplicated, unknown or refers to something absent. `path` names the first problem, such as `snapshot.rules[2].strength`. Restoration is all or nothing: one corrupt rule rejects the snapshot |
| `unknown-kind` | The data does not look like a layout, scalar model or palette. A layout of a newer version that still says `kind: 'layout'` is `future-version`, not this |
| `unsupported-version` | Older than any readable version |
| `future-version` | Saved by a newer release. It is **never** downgraded or partly read |
| `missing-solver` | Saved with the nonlinear solver, which `checkSnapshot` and `restoreSnapshot` were not given. `requires` says what is needed |
| `solver-mismatch` | A solver was supplied for a snapshot saved without one, or it is not a solver |
| `restore-failed` | The data is well formed but cannot be solved, for example required rules that contradict each other. The live model is untouched |

Stable rule IDs, disabled flags, strengths, weights, names, bounds and the solver requirement are all kept. Unknown fields are rejected rather than dropped. Reports of a usable snapshot include `kind`, `from`, `to`, `migrated` and `requires: { solver }`.

**What a snapshot does not contain.** Snapshots hold the accepted state and the rules only. These are intentionally excluded and are never restored: undo and redo history and the labels on it, the reset baseline (it starts from the restored state), subscriptions and observers, an open gesture, reference identities (reacquire `refs` after restore), `Handle` objects (rule IDs are kept, and `has(id)` and `enable(id)` accept them), the `explain` and `explainConflict` records, original object identity, and the rule-ID counter (new IDs continue after the highest restored one). Transient edit intent never appears in a snapshot at all.

### Compare snapshots

```js
import { diffSnapshots } from '@johnhenry/constrain';

const before = layout.snapshot;
layout.edit('photo', { width: 180 });
const answer = diffSnapshots(before, layout.snapshot);
if (answer.ok) console.log(answer.diff.paths, answer.diff.values);
```

`diffSnapshots` is pure and typed. It compares two snapshots of one kind (older supported versions are migrated first) and returns `{ ok: true, diff }` or a failure with a `reason` (`malformed`, `future-version`, `incompatible-kind`, ...). The diff has:

- `values`: changed numbers as `{ path, change: 'added' | 'removed' | 'changed', before, after }`. Layout paths are `object.x`, `.y`, `.width`, `.height` plus `container.width` and `container.height`; scalar and palette paths follow the nested values. A value missing on one side is `null` there, never `0`, so an added zero is not confused with an unchanged absence.
- `bounds`, `settings` (layout `inset` and `minSize`, palette `gamut`, the solver name) and `rules`: `added` and `removed` in full, `changed` for a rule with the same ID and different content (with the differing `fields`), and `enabled` and `disabled` IDs. `replace` creates new IDs, so a replaced rule is one removal and one addition; a diff of two snapshots never pairs them because that would be guessing intent. Use `context.replacements` from a `simulate` or `transaction` to see replace calls.
- `paths`: every changed value path, and `empty`.

Ordering is fixed: paths and settings by UTF-16 code-unit order (no locale), rules by numeric ID. Everything is a detached copy, so editing the diff changes neither snapshot. Numbers differ only when they are more than `tolerance` apart (default `1e-9`, pass `0` for exact). Comparing a snapshot with itself is empty; swapping the operands swaps every `before` and `after`, `added` and `removed`, and `enabled` and `disabled`.

## Connect a view

Subscriptions run synchronously after committed value changes. Render once on mount. Selected expressions receive `undefined` if their object disappears. Undo can restore it. Avoid mutating the model in a listener. Whole-model listeners get detached values. For a lexical lifetime use `using subscription = model.observe(render)`. For UI lifetimes use the unsubscribe function.

### Deliver once per frame

By default a listener runs synchronously inside the commit that changed its value, and nothing about that changes. To paint once per frame while solving and reading stay synchronous, pass a scheduler as the last argument of `subscribe` or `observe`, for the whole model or for one target:

```js
import { createFrameScheduler } from '@johnhenry/constrain';

const frame = createFrameScheduler();                         // requestAnimationFrame, or a 16 ms timer outside a browser
const stop = model.subscribe(model.refs.width, (width, previous) => draw(width), { schedule: frame });
using watch = model.observe(values => render(values), { schedule: frame });
```

`schedule` is any function that takes a task: `task => requestAnimationFrame(task)`, `queueMicrotask`, `setTimeout`-based, or a hand-driven queue for tests. The model calls it when a watched value has changed and no delivery is pending; the task reads the latest accepted value **when it runs**.

- **Coalescing, first and last.** A burst is one delivery with the last value. The second argument is the previously delivered value, so the first value of the burst is the one you already had. A burst that returns to the delivered value delivers nothing.
- **No work for an unchanged selection.** An edit that does not change the selected value schedules nothing and calls no scheduler.
- **`flush()`** delivers a pending change now (and makes the scheduled task a no-op); with nothing pending it does nothing. It throws inside `simulate`, `transaction` and a notification, where the model holds uncommitted state.
- **`cancel()`** drops a pending change. The watcher does **not** count the dropped value as seen: the next delivery's second argument is still the value the listener last received.
- **Disposal.** Calling the unsubscribe function, `dispose()` or leaving a `using` block removes the watcher and drops any pending delivery: a disposed watcher never receives a callback, even one a scheduler already holds. Both are idempotent. `pending` and `closed` report the state.
- **Reentrant edits.** A scheduled listener runs outside the commit, so it may edit the model. That edit schedules a **later** task; it is never delivered recursively. With a scheduler that runs the task synchronously (`task => task()`) the listener runs inside the commit and editing throws like any listener.
- **Rollback, simulation, undo and deletion.** A rejected edit, a rolled-back transaction and `simulate` change nothing and schedule nothing. A committed transaction, `undo`, `redo` and `reset` are one delivery each. A target that disappears (a deleted layout object) is delivered as `undefined`; undoing the deletion delivers the value back.
- **Errors.** A scheduled listener that throws is reported (`reportError`, else `console.error`) and does not stop later deliveries.
- **Shared schedulers.** `createFrameScheduler` runs every **distinct** queued task once per frame, so several watchers can share one. A scheduler that keeps only the newest task it was given (like Window Algebra's `createFrameScheduler`, which is built for one renderer) drops the other watchers' deliveries when shared: give each watcher its own, or use ours. Whatever the scheduler is, it must run the latest task it received, or the watcher never delivers again. The model never calls a scheduler's own `cancel`, since it may serve other watchers; use the scheduler's `cancel()` and `flush()` for those.
- **A scheduler that throws.** If the function you pass as `schedule` throws, the commit that triggered it reports the error (like a throwing listener) and the watcher is not left pending: the next change asks the scheduler again. `createFrameScheduler` does the same when its `requestFrame` throws.
- **`createFrameScheduler(requestFrame, cancelFrame)`.** The default `cancelFrame` (`cancelAnimationFrame`, or `clearTimeout` for the 16 ms fallback) is used only with the default `requestFrame`. A custom `requestFrame` with no `cancelFrame` cannot be cancelled in the host: `cancel()` drops the queued tasks and makes a frame that does arrive a no-op, and it never calls a default canceller on a handle it does not understand.

```js
// Browser: one paint per frame, however many pointer events moved the value.
const paint = model.subscribe(values => canvas.draw(values), { schedule: createFrameScheduler() });
addEventListener('pagehide', () => paint());

// Tests and servers, no DOM: drive the queue by hand.
const queue = [];
const watch = model.observe('width', width => seen.push(width), { schedule: task => queue.push(task) });
model.edit('width', 10); model.edit('width', 20);
queue.splice(0).forEach(task => task());   // seen is [20]
```

### Vanilla JavaScript

```js
const mount = (model, input) => {
  const render = values => { input.value = values.duration; };
  const change = () => render(model.edit('duration', input.valueAsNumber).values);
  render(model.values);
  const stop = model.subscribe(render);
  input.addEventListener('change', change);
  return () => {
    stop();
    input.removeEventListener('change', change);
  };
};
```

### React

Use a primitive snapshot for a selected field. `model.values` returns a new object every read, so passing that directly to `useSyncExternalStore` would break snapshot stability.

```jsx
import { useSyncExternalStore } from 'react';

const Duration = ({ model }) => {
  const read = () => model.value('duration');
  const seconds = useSyncExternalStore(model.subscribe, read, read);
  return <input type="range" min="0" max="30" value={seconds}
    onChange={event => model.edit('duration', event.target.valueAsNumber)} />;
};
```

### Vue

Inside `<script setup>` with a stable model instance, render `values.duration` and call `change` from the input event.

```js
import { shallowRef, onUnmounted } from 'vue';
const values = shallowRef(model.values);
onUnmounted(model.subscribe(next => { values.value = next; }));
const change = event => { values.value = model.edit('duration', event.target.valueAsNumber).values; };
```

### Svelte

The store provides the immediate first value Svelte expects and returns cleanup automatically. Use `$values.duration` in the template and send edits to the model.

```js
import { readable } from 'svelte/store';
const values = readable(model.values, set => {
  set(model.values);
  return model.subscribe(set);
});
const change = event => model.edit('duration', event.target.valueAsNumber);
```
