# Pure core

`@johnhenry/constrain/core` is an optional entry for reducers, workers and reproducible edits. The live models (`createLayout`, `createModel`, `createPalette`) keep a mutable instance with history and listeners. The core keeps **nothing**: a state is plain JSON, a command is plain JSON, and `reduce(state, command)` returns the update result and the next state. The interactive implementation is unchanged.

```js
import { createState, reduce, portableRules, readValues } from '@johnhenry/constrain/core';
import { equal } from '@johnhenry/constrain';

let { state } = createState({ kind: 'scalars', values: { width: 100, height: 50 } });

// Rules are data. Build them from live references once, then ship them as plain JSON.
const { rules } = portableRules(state, model => equal(model.refs.width, model.refs.height.times(2)));

const reducer = (state, command) => reduce(state, command).state;
state = reducer(state, { type: 'add', rules });
state = reducer(state, { type: 'edit', target: 'height', value: 80 });
readValues(state); // { width: 160, height: 80 }
```

## State

`createState(init | snapshot, { solver }?)` returns `{ ok: true, state }` or a failure (`reason`, `category`, `message`, `path`), and never throws on bad data. Pass construction options with a `kind` (`'layout'`, `'scalars'` or `'palette'`, with the options of `createLayout`, `createModel` or `createPalette`) or any [snapshot](lifecycle.md#validate-and-migrate-untrusted-snapshots) of a readable version.

```js
{ format: 'constrain-state', version: 1, sequence: 0, snapshot: { /* layout, scalars or palette snapshot */ } }
```

- `snapshot` is the accepted values, bounds and rules, exactly as `model.snapshot` returns them.
- `sequence` is the highest rule ID number ever issued. It keeps IDs from being reused after a removal: a stale `r3` in an old command is refused as `unknown-rule`, never retargeted at a newer rule.
- The state holds no history (the state **is** the history: keep the ones you want), no listeners, no gesture and no solver function. A newer `version` is refused as `future-version` and never downgraded; a corrupt or hand-edited state is `malformed`.
- Numbers are normalized (`-0` becomes `0`), so a state survives `JSON.stringify` and a structured clone unchanged.

`readValues(state)` returns a detached copy of the accepted values without restoring a model.

## Commands

| `type` | Fields | Instance call |
| --- | --- | --- |
| `edit` | `target`, `value`, `options?` | `edit(target, value, options)`. `target` is a path (`photo.width`, `photo.right`, `duration`, `brand.hue`) or a layout object or palette color name with a patch; `options` are layout [edit intent](model.md#edit-intent-and-resize-anchors) |
| `add` | `rules`, `assign?` | `add(...rules)` |
| `replace` | `ids`, `rules`, `assign?` | `replace({ ids }, ...rules)` |
| `remove` | `ids` | `remove({ ids })` |
| `enable`, `disable` | `ids` | `enable({ ids })`, `disable({ ids })` |
| `batch` | `commands`, `name?` | `transaction(model => { ... })`, nesting allowed, at most 256 commands |

Commands use portable paths and rule IDs, never live references. `rules` are **portable rules**: stored rules without an ID (`{ type, strength, weight, name?, expressions: [{ constant, terms }], ... }`, the same shape as `snapshot.rules`). Write them by hand, or let `portableRules(state, build)` turn rules made from live references (recipes included) into that data. `build` runs once against a scratch model restored from the state, which is discarded; nothing is installed. Annotate it for typed code: `portableRules(state, (m: Layout) => alignLeft([m.object('a'), m.object('b')]))`.

Layout object changes (`addObject`, `deleteObject`, `resize`), gestures, undo and redo are not commands: history belongs to the host that owns the states, and a gesture is a sequence of `edit` commands in a `batch`. [Recording](recording.md) keeps a session as commands plus undo and redo entries and replays it on the core.

**`assign`** (on `add` and `replace`) gives the rules exactly the IDs a live model assigned: one ID per rule, consecutive, above the highest ID ever issued, or the command is `invalid-input`. Without it the core numbers the rules itself. A [recording](recording.md#rule-ids-exact-replay) stores it so replay is exact.

**Add-time checks.** A recipe can attach checks to a rule (`inside`: the item fits; `span` with `order: 'fixed'`: the members are already in order). They are data on the portable rule (`checks: [{ low, high, message }]`, `low` and `high` affine expressions), `portableRules` carries them, and `reduce` runs them when an `add` or `replace` applies, against the values current at that moment, exactly as the instance does: a failed check rejects the command as `infeasible` before any ID is assigned. They are never stored in the snapshot's rules. A hand-written rule may carry `checks` too (at most 8, validated like the rest). `checkCommand(state, command)` is `reduce` run as a simulation on a state you keep, so it rejects exactly what `reduce` rejects as invalid input or a missing target or rule ([commands](commands.md)). An `assign` must stay below `r999999999999999` (the highest rule ID the library issues is fifteen digits), so the next generated ID is still valid: a larger one is `invalid-input`, and a state that has issued every ID refuses a further `add` as `limit-exceeded`.

## Results

`reduce(state, command, { solver, context, diagnose }?)` returns the result the instance API returns, plus `state`.

```js
{ ok: true, outcome: 'adjusted', values, edits: [{ path, requested, accepted }], ids: ['r4'], change, state }
{ ok: false, outcome: 'rejected', reason: 'infeasible', category: 'conflict', message, values, detail: { index: 2 }, conflict, state }
```

- `outcome`, `reason`, `category`, `message`, `values` and `edits` are exactly [the result fields](lifecycle.md#read-the-result). `values` after a rejection are the accepted values of the state you passed in.
- `state` is the next state on success. When the outcome is `unchanged` it is the very same object (so `state === previous` is a cheap "nothing happened" check), and a rejection returns the state you passed in.
- `ids` lists the rule IDs a command created. A rejected command creates and burns none, and neither does a plain rejected `add` on the instance: no handle escapes, so no ID is used. The instance does burn IDs that escaped in a handle (inside `simulate` or a rolled-back `transaction`), and `reduce` has no such handle; see below.
- `context: true` adds `change` (the snapshot diff and edit context) and `diagnose: true` adds `conflict` to an infeasible rejection, as for `transaction`.
- A `batch` is atomic. The first failing command rejects all of them and its zero-based index among the flattened commands is `detail.index`.
- Every failure, including an unreadable state and `createState` / `portableRules` failures, has the same shape: `{ ok: false, outcome: 'rejected', reason, category, message, detail? }`. There is no `code`. What a failure knows beyond that goes in `detail` (`path`, `kind`, `version`, `requires`, `index`); `values` is included when the state could be read, as on the instance. A `batch` command's `name` is passed to the `transaction` it runs in.
- A command that is not data, has an unknown field or a rule that fails the snapshot rule checks is `invalid-input` with `detail.path`; an unknown `type` is `unknown-kind`. Options that are not understood throw `TypeError`, as for `transaction`.

### Compared with the instance API

The core builds its answer from the same code: each call restores a private model from the state, runs the command inside the same `transaction` the instance uses, and reads the state back. The parity tests (`tests/core.test.mjs`) run the same scripted scenarios on a live layout, scalar model and palette, `simulate` and `reduce`, and compare outcome, reason, category, edits, accepted values, rollback of a failing batch and the final rules.

| | Instance API | Core |
| --- | --- | --- |
| Accepted values, outcome, edits, rejections, `diagnose`, `context` | the reference | identical (values within the solver tolerance, 1e-6) |
| `simulate` | stages and rolls back | `reduce` is already a simulation: keep `state` to commit, drop it to discard |
| Rollback | the model returns to the previous state | the result carries the state you passed in; the input is untouched |
| Rule IDs after a rejected `add` | no ID is used | no ID is used; `sequence` only grows on success |
| Rule IDs of a rolled-back `batch` / `transaction` or a `simulate` | burned: the callback already holds the handle | not burned: the commands are data and no handle escapes. A recorded command carries `assign`, so a replay still numbers rules as the live model did |
| Add-time checks (`inside`, fixed-order `span`) | run before the rule is added | run, from the data on the rule: same rejection, same message |
| History, listeners, `undo` | yes | none: the host keeps the states |
| Gestures and live references | yes | commands and rules as data only |

**Replaying an instance's history on the core is exact when the commands record the IDs.** An instance that ran `simulate` or a rolled-back `transaction` with `add` in it has burned IDs the core never sees, so replaying the same commands *without* `assign` yields lower IDs than the live model. [`recordEdits`](recording.md#rule-ids-exact-replay) stores the IDs each `add` and `replace` assigned in the command (`assign`), the core honors them, and a replay numbers rules exactly as the live model did. Hand-written commands that rely on rule IDs (`replace`, `remove`, `enable`, `disable`) must not assume the instance's numbering unless they carry `assign`.

Inputs are never changed (a deeply frozen state and command work), nothing is retained between calls, and evaluation schedules no timer or microtask, reports no error and runs no listener. Two outputs of the same call are equal: the result and state are plain data and unrelated to the input objects.

## Workers

Commands, rules and states are structured-clone data, so they cross a worker boundary unchanged:

```js
// worker.mjs
import { reduce } from '@johnhenry/constrain/core';
import { nonlinear } from '@johnhenry/constrain/nonlinear';
self.onmessage = ({ data: { id, state, command } }) =>
  self.postMessage({ id, result: reduce(state, command, { solver: nonlinear() }) });
```

`tests/core.test.mjs` runs exactly this against a real `worker_threads` `Worker` and checks the answers equal the main-thread ones, for `createState`, `portableRules`, `reduce` and the nonlinear solver.

## Solvers and determinism

A function cannot be serialized, so a **solver is injected, not stored**. A state saved from a model with `solver: nonlinear()` records only that it needs `'nonlinear'` (`snapshot.solver`). Pass `{ solver: nonlinear() }` to `createState`, `reduce` and `portableRules` for such a state; without it the call is rejected `missing-solver` (category `missing`), and a solver given for a state that does not use one is `solver-mismatch`. Each side supplies its own import, so the worker and the page agree by configuration, not by transport.

The same library version, state, command and options give identical results: the same numbers, the same IDs and the same key order, on every call and on every thread (the tests compare deep equality and the serialized text). Across versions, platforms or solvers, floating-point results may differ within tolerance, and **a different version can read an older state** only through the [snapshot migrations](lifecycle.md#validate-and-migrate-untrusted-snapshots). Record `version` beside saved commands if you replay them later.

## Cost

Every `reduce` restores the model (validate, build, one lock-in solve) before it applies the command. [Benchmarks](benchmarks.md#pure-core-against-the-live-model) compare it with the live model on this repository's chain: one `reduce` per edit costs roughly 1.5 to 2.5 times a live `edit`, a `batch` of ten edits costs about what ten live gesture updates do, and building a state and its rules is a one-time cost. Use the live model for pointer-rate editing; use the core where a value is data: a reducer, a worker, a saved edit sequence or a test. It is the foundation for [replayable edits](recording.md), [generated controls](commands.md) and [synchronization](sync.md).
