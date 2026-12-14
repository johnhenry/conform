# 0002. Shared history implementation

Status: accepted. Recommendation: **share the behaviour fixtures and their runner, not an implementation**, and add no core-to-core dependency.
Resolves [johnhenry/constrain#28](https://github.com/johnhenry/constrain/issues/28). Builds on [johnhenry/constrain#22](https://github.com/johnhenry/constrain/issues/22) (filtered undo, which mirrors Window Algebra's traversal). The shared contract of [johnhenry/ecmanim#200](https://github.com/johnhenry/ecmanim/issues/200) (rectangles, results, reasons) is untouched by this decision, so nothing was posted there.

## Context

Both libraries group edits and travel through them, but store different data. The question is whether one history implementation would remove real duplication. Inspected revisions: constrain `main` after the pure core and filtered history (#22, #20), window-algebra `main` at `4cffca8` (0.1.4, lifecycle, observation and rules merged).

## What each library has

| | Window Algebra | Constrain |
| --- | --- | --- |
| Primitive | `src/state/history.mjs`: pure `createHistory` / `record` / `undo` / `redo` over `{ past, present, future, limit }`. 29 lines, exported, usable with any reducer | None exported. The stacks live in each model (`past`, `future`, `remember`) and the traversal in `model/lifecycle.mjs`; `model/history.mjs` (53 lines) holds only the shared vocabulary (limit settings, step metadata, filters) |
| What an entry is | A reference to an **immutable** state. Structural sharing makes a step nearly free, and "did it change" is `===` | A **structured clone** of a mutable solver state (values, bounds, rules). A step costs a copy, and "did it change" is a comparison within solver tolerance (`sameState`, 1e-9), because the solver returns noise |
| Step metadata | The commands of the step (a gesture's coalesced commands); labels come from the command catalog, a transaction's name or `Load state` | Frozen `{ kind, label, paths, rules, categories }` recorded when the step commits; paths include values that moved because of a rule |
| Filtered travel | `undo({ where })` over a step's commands | `undo({ where })` over step metadata (same traversal: nearest match, intervening steps move) |
| Grouping | A `gesture` token on consecutive commands; absolute setters collapse to the last; a transaction is one step | A staged `beginEdit` gesture (`update`, `commit`, `cancel`); a transaction is one step; a failed one rolls back |
| Exclusion | `history.ignore` (types, patterns, predicates) and a per-command flag | None: every accepted change of the accepted values is a step |
| Save point | None; a host compares states, which is cheap by reference | `markSaved()` and `dirty` |
| Replay | Native: `replay(origin, log)` is an invariant through undo, redo, gestures and loads | Opt-in recording on the pure core (#21): commands carry assigned rule IDs, history is emulated |
| Restore | `restoreState` / `load` on the same manager; it is one undo step | `restoreSnapshot` returns a new model with empty history |
| Disposal | `dispose()` freezes the manager: mutations are `disposed`, undo does nothing | Models have nothing to release; a gesture handle's disposal cancels it, and watchers and recorders have their own |
| Bound | `limit` (default 100) via `shift` | `limit` 1 to 1000 (default 100) via `shift` |

## Shared behaviour fixtures

`tooling/history-fixtures/fixtures.json` holds 17 fixtures written against an abstract model of named numeric cells, and `runner.mjs` is a dependency-free runner (about 60 lines). An adapter maps the abstract ops onto a library: `constrain-adapter.mjs` and `window-algebra-adapter.mjs` are both in this repository, and the second takes a checkout path in `WINDOW_ALGEBRA` because Window Algebra is **not** a dependency here. `tests/shared-history.test.mjs` runs Constrain's adapter in `npm test`; `node tooling/history-fixtures/run.mjs --compare` runs both.

They cover plain steps, unchanged and rejected edits (no step), named batches, a failed batch's rollback, gesture coalescing and cancellation, filtered undo with and without a match, bounded history, branching, save points, replay, restore (good and bad data) and disposal. A fixture states `expect` for what both must observe and `expect.constrain` / `expect.windowAlgebra` where they deliberately differ, with a `why`. A capability an adapter lacks reports **not applicable**, never a pass.

Result of the comparison run at the revisions above:

| fixture | constrain | window-algebra |
| --- | --- | --- |
| plain edits, unchanged and rejected edits, named batch, failed batch, undo where (match and none), bounded history, branching, replay, restore of bad data | pass | pass |
| gesture coalescing | pass | pass |
| unnamed edit label | pass (differs) | pass (differs) |
| restore a saved state | pass (differs) | pass (differs) |
| gesture cancel, save points, open gesture released by disposal | pass | n/a |
| disposed manager only reads | n/a | pass |

Every fixture that applies to both libraries passes on both with identical observable behaviour except the two marked, which are domain differences. Nothing a fixture exercised required changing either library.

## What must stay domain-specific

- **The entry.** Immutable references with identity equality against cloned solver states with tolerance equality. A generic stack would have to take an `equals` and a `copy` and then carries nothing the 29 lines do not.
- **Step metadata.** Commands of a step against paths, rules and categories derived from a diff of accepted values. Labels come from different vocabularies (a command catalog, a caller's name).
- **Grouping.** Token coalescing of already-applied commands against a staged gesture that can be abandoned. Cancel has no meaning when every command is applied as it arrives.
- **Exclusion and save points.** `history.ignore` exists because focus and stacking are commands in Window Algebra. A Constrain step is always a change of values or rules. Save points are cheap there by reference and need a tolerance compare here.
- **Restore semantics.** Same manager and a step, against a new model.
- **Sync.** Window Algebra shares state snapshots with a last-writer-wins Lamport clock and treats undo as an ordinary local change. Constrain's sync (#25) has one writer who owns undo, and followers hold no history. Those are different answers to different questions; see [sync](../sync.md).

## Bundle size, performance and maintenance

Measured with `node tooling/bench-history.mjs` (esbuild, minified, gzip; median of five runs, 1000 steps, one machine, so read the ratios):

| | Window Algebra | Constrain |
| --- | --- | --- |
| History code on its own | `state/history.mjs` 570 B minified, 291 B gzip | `model/history.mjs` 1801 B minified, 843 B gzip (vocabulary and filters only; the stacks are inside the models) |
| Whole entry point | `.` 177 KB minified, 56 KB gzip (includes the manager, CSS compiler and layouts) | `.` 67 KB minified, 24 KB gzip |
| Record one step | 0.007 ms (a move; 4 or 32 windows) | 0.15 ms (an edit; 4 cells) and 2.7 ms (32 cells), of which history is the difference from `history: false`: within noise (0.143 and 2.84 ms) |
| Undo or redo one step | 0.005 to 0.007 ms | 0.008 ms (4 cells), 0.014 ms (32 cells) |

Constrain's cost per step is the solve, not the history: a clone per step is invisible next to it, and undo and redo restore a captured state without solving. The pure primitives of Window Algebra are about 0.003 ms per step. A shared implementation would save nothing a user could measure and would add a dependency that the smaller of the two histories (29 lines) does not need.

Maintenance: the history semantics have been changed in both repositories by different issues at different times (filtered travel mirrored in #22, `history.ignore` and gesture tokens only in Window Algebra, save points and staged gestures only in Constrain). Each change touched code interwoven with that library's own state model. The thing that actually drifted between them was **behaviour at the edges** (what counts as unchanged, what a failed batch leaves, what undo past the start does), and that is what the fixtures pin down, once, in data.

## Decision

1. **Share tests.** Keep the fixture set and runner in `tooling/history-fixtures/`, written so Window Algebra can copy `fixtures.json` and `runner.mjs` and run its own adapter in its own `npm test` (its side of the adapter is a few dozen lines, written here as `window-algebra-adapter.mjs`). New history behaviour that either library adds and the other could share starts as a fixture.
2. **Do not share an implementation.** There is no duplication large enough to pay for it: the one primitive that could be shared (`createHistory`, 29 lines) is already a public export of Window Algebra, and Constrain cannot use it without changing what a step is.
3. **No core-to-core dependency**, in either direction. Constrain's core stays free of `@johnhenry/window-algebra`, which `AGENTS.md` already requires.
4. Revisit if ecmanim (or a third library) needs the same stack: three consumers with one entry type would justify a package of `record` / `undo` / `redo` with `equals` and `copy`; two do not.

## Vendoring the fixtures

The shared part is two files with no dependency on either library: **`tooling/history-fixtures/fixtures.json`** (the data) and **`tooling/history-fixtures/runner.mjs`** (`runFixtures(fixtures, adapter)` and `assertFixtures(results, { allowedNa })`, plain `node:assert`). Copy both into the other repository, write an adapter beside them (`{ name, caps, create(setup) -> { run(step), observe(), close() } }`, documented at the top of `runner.mjs`; `window-algebra-adapter.mjs` is a worked one), and call it from its own test:

```js
import {readFile} from 'node:fs/promises';
import {runFixtures, assertFixtures} from './history-fixtures/runner.mjs';
import * as adapter from './history-fixtures/adapter.mjs';
const fixtures = JSON.parse(await readFile(new URL('./history-fixtures/fixtures.json', import.meta.url), 'utf8'));
assertFixtures(await runFixtures(fixtures, adapter), { allowedNa: ['disposed-manager-only-reads'] });
```

A fixture that needs a capability the adapter does not declare is reported `na`, never a pass. Rejected and failed steps assert the **`category`** (`invalid`, `missing`, `conflict`, `failed`, the contract both libraries share) and the **`reason`**; where the two name the same fault differently (`unknown-target` against `unknown-window`) the fixture carries a per-library `reason` override and a `why`.

## Follow-ups

None required. If Window Algebra adopts the fixtures (a change in that repository), add its test file there; the `expect` overrides (`unnamed-edit-label`, `restore-a-saved-state`, and the `reason` of the three refused steps) are the only places the libraries are expected to disagree.
