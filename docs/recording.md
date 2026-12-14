# Record and replay edits

`@johnhenry/constrain/recording` turns a session on a live model into a portable log, and replays that log on the [pure core](core.md). A snapshot shows the final state; a recording shows which edits produced it. It is opt-in: a model with no recorder keeps and computes nothing for one.

```js
import { createLayout } from '@johnhenry/constrain';
import { recordEdits, replay, createBugReport, verifyBugReport, redactRecording } from '@johnhenry/constrain/recording';

const layout = createLayout({ bounds: { width: 700, height: 400 }, objects: { a: { x: 40, y: 40, width: 120, height: 80 } } });
const recorder = recordEdits(layout, { attempts: true });
layout.edit('a', { x: 90 });
layout.transaction(m => { m.edit('a', { y: 60 }); m.edit('a', { width: 140 }); }, { name: 'Nudge A' });
layout.undo();

const log = recorder.export();           // plain JSON: store it, send it, attach it to an issue
const played = replay(log, { diffs: true });
if (played.ok) console.log(played.values.a, played.entries.map(e => e.diff.paths));
```

The [workspace](https://johnhenry.github.io/constrain/workspace.html#recording) records **your real canvas session** (drags, key presses, undo, the generated controls) and, alternatively, a scripted one; it replays either to any entry and makes and verifies a bug report. It is the same code as above. The canvas edits snapshots through a worker, so it keeps a live copy of the accepted design, mirrors every accepted change onto it and records the copy; a change a command cannot express ends that segment and starts the next, and the page says why (`site/canvas-recording.mjs`).

## What a recording is

```js
{
  format: 'constrain-recording', version: 1,
  history: { limit },                      // the live model's history depth, so a replay keeps no more undo steps than it did
  origin: { format: 'constrain-state', version: 1, sequence: 0, snapshot: { /* where the log starts */ } },
  entries: [ /* accepted history, in order */ ],
  attempts: [ /* rejected commands, only when asked for */ ],
  checkpoints: [ { label, index } ],
  truncation: { folded, rebased },
  notes: [ { reason, dropped, lostCheckpoints } ],
  diverged: { reason, message, index, skipped }   // only when folding could not replay the log (see below)
}
```

- **`origin` is a complete state.** The entries replay from it without anything that came before. Every snapshot version it can hold is read through the [snapshot checks and migrations](lifecycle.md#validate-and-migrate-untrusted-snapshots), so a log recorded by an older build replays on a newer one, and a **newer** recording, origin state or snapshot is refused as `future-version` and never downgraded.
- **`entries` are accepted commands**, in the [core's command format](core.md#commands), plus undo and redo:
  - `{ kind: 'command', command, outcome?, stepped?, source?, at?, gesture? }`
  - `{ kind: 'undo' | 'redo', steps }`
- **`attempts` are rejected commands**, kept apart: `{ after, command, reason, category, message }`, where `after` counts the entries that preceded the attempt. Off by default (`attempts: true` keeps 100, `{ limit }` up to 1000). `replay(log, { attempts: true })` re-runs them and reports any that no longer refuse for the recorded reason.

## Rule IDs: exact replay

The core numbers rules itself, and a live model burns IDs the core never sees (an ID used inside `simulate` or a rolled-back transaction is never reused). That made a replay of the same commands able to number rules differently. A recorded `add` or `replace` now carries **`assign`**, the IDs the live model assigned, and the core honors it: `reduce(state, { type: 'add', rules, assign: ['r5'] })` gives the new rule exactly `r5`. `assign` must list one ID per rule, consecutive and above the highest ID ever issued, or the command is `invalid-input`. A later `replace`, `remove`, `enable` or `disable` that names `r5` therefore hits the same rule on replay. This removes the hazard [the core documented](core.md#compared-with-the-instance-api).

## What becomes an entry

| What happened on the model | Entry |
| --- | --- |
| `edit`, `add`, `replace`, `remove`, `enable`, `disable`, `toggle`, `clear` | one command (`toggle` becomes `enable` or `disable`, `clear` a `remove`) |
| a **transaction** | one `batch` command with the transaction's `name`; one undo step, as live. A transaction of a single unnamed edit is that edit. A rolled-back or throwing transaction is not an entry (a rolled-back one is an attempt) |
| a committed **gesture** | one `edit` entry with `gesture: { updates }`: the last accepted update stands for the whole gesture when replaying it alone from the gesture's start reaches the same state, which the recorder checks. Otherwise (or with `gestures: 'updates'`) the entry is a `batch` of every update with `gesture.expanded`. A cancelled gesture is nothing |
| `undo`, `redo` (also with `where`) | `{ kind: 'undo', steps }`: the number of whole steps that moved |
| `simulate` | nothing |
| a rejected call | an attempt, if attempts are kept |
| a call that changes nothing | an entry with `stepped: false` and no history step |

**Replay emulates history.** A replay holds the states of each step (no more than the live model's `history.limit`, which the recording stores), so undo and redo replay as they happened, and **branch invalidation** is exact: an edit after an undo clears redo, and a `redo` entry after it would fail at that index exactly as it did live. A step exists when the accepted state changed within solver tolerance, as for the live model.

## When the log is rebased

Some changes have no command: `resize`, `addObject`, `deleteObject`, `reset`, an undo or redo that travels past the start of the log, a call whose reference cannot be turned into a path, and edits made while recording was paused. The recorder never writes a log that replays to a wrong state. It **rebases**: the model as it is now becomes the new origin and the entries before it are dropped. A replay of the new log is exact; the earlier history is simply not in it.

**A rebase is never silent.** `recordEdits(model, { onRebase(info) {} })` is called with `{ reason, dropped, lostCheckpoints }` (the number of entries dropped and the label of every checkpoint that could not be kept), and the same goes into `truncation.rebased` and a `notes` entry. A checkpoint at the current position survives a rebase, re-based onto the new origin as index 0; an earlier one points into history that is gone, so it is named in `lostCheckpoints` and `replay(log, { to: label })` says `unknown-target` for it.

**A fold that cannot replay is evidence, not an error to hide.** If folding replays an entry the live model had accepted and the core refuses it (the replay and the live model disagree), the recorder does **not** rebase and throw the log away. It keeps every entry, stops folding, sets `recording.diverged` (`{ reason, message, index, skipped }`, and `stats.diverged`), and calls `onRebase` with `diverged: true`. The log may then grow to twice `limit`; entries after that are counted in `skipped`, not stored.

**Starting in the middle of a gesture.** A gesture changes the live values before it commits, so a recorder created while one is open has no committed state to start from. It waits (`recorder.waiting`, `stats.waiting`), records nothing, and takes its origin when the gesture ends, committed or cancelled. `export()` while waiting returns the model as it is, with no entries. A sync host started mid-gesture likewise sends the committed state when the gesture ends.

## Bounded logs

`limit` (1 to 100000, default 1000) bounds the entries. Past it the oldest entries are **folded into the origin**, at a cut after which the rest still replays on its own (no kept undo reaches into the folded part), and `truncation.folded` counts them. The log is therefore always independently replayable, and an old origin is never needed.

**Folding is off the edit path.** A fold replays the folded entries once, so it costs about as much as applying them. The edit that crosses the limit only asks for a fold: the work runs later, in slices of 32 entries per task, down to three quarters of the limit, so no single edit (or task) stalls. `schedule` is how it asks: a function that receives a task (the default is `queueMicrotask`; pass `task => requestIdleCallback(task)` or a test queue to control it). Until the tasks run the log may be past `limit`, and a loop that never yields to the event loop keeps growing it until it does. `recorder.export()` finishes any outstanding fold before it returns, so an export is always within the limit (unless it is diverged), and `size` and `stats` report what is held right now.

## Controls

| Call | What it does |
| --- | --- |
| `recorder.export()` | A detached copy of the log, plain JSON |
| `recorder.pause()` / `resume()` | While paused nothing is recorded. If the model changed meanwhile, `resume()` rebases the log (a replay across an unseen change would be wrong). If nothing changed it does not |
| `recorder.stop()` | Stops for good and removes the observer. Idempotent; `export()` still works. Also `using` |
| `recorder.clear()` | Drops the entries and makes the model as it is now the new origin |
| `recorder.checkpoint(label)` | Names the current position; `replay(log, { to: label })` stops there |
| `recorder.source = 'ui'` | Labels the entries recorded from now on (also the `source` option); `timestamps: true` adds `at` from `now()` |
| `recorder.size`, `recorder.stats`, `recorder.waiting` | Entries, attempts, folded, rebased, undoable and redoable steps, whether folding diverged, and whether a gesture that was open at the start has not ended |

## Replay

`replay(log, { to, diffs, attempts, solver })` validates the log first (`checkRecording` does only that), then applies each entry with `reduce`. Nothing live is touched: it reads data and returns data.

```js
{ ok: true, state, values, applied, entries: [{ index, kind, outcome, stepped, diff? }], history: { undo, redo } }
{ ok: false, reason, category, message, detail: { index, inner?, kind }, state, values, applied }   // the entry that failed
```

On a failure `detail.index` is the failing entry, `detail.inner` the failing command inside a batch, and `state`, `values` and `applied` are those of the last entry that applied, so the state before the bug is in hand. `to` takes a count (`0` is the origin) or a checkpoint label. A nonlinear model needs the same `solver` at record and replay time; without it the replay is `missing-solver`.

## Bug reports

```js
const { report } = createBugReport(log, { title: 'Left edge drifts' });   // recording + final snapshot + the diff of every entry
const checked = verifyBugReport(JSON.parse(text));                         // { ok, matches, differences, replay }
```

A report is plain JSON: the recording, the snapshot it must reach, and for each entry its outcome and [`diffSnapshots`](lifecycle.md#compare-snapshots) diff, so both the **final state and every intermediate state** are checked. `verifyBugReport` returns `ok: true` when the check could run and `matches: false` with `differences` (`final`, `sequence`, `length`, `outcome`, `diff`; `sequence` is the highest rule ID the replay issued against the one the report expects) when behavior differs. That makes a report a regression fixture: it fails to match when behavior changes, whichever direction the fix goes, and you refresh it. Tolerance defaults to `1e-6`.

## Redaction

A recording holds the **values, object and path names, rule names, transaction names, sources and error messages** of the session. Every report carries that warning in `warnings`. `redactRecording(log, { solver })` (the solver of a nonlinear recording) returns a copy without free text (rule names in commands and the origin, batch names, `source`, checkpoint labels, attempt messages, the message of a divergence) and marks it `redacted: true`. A preset instance's rule name (`preset:<id>:<instance>`) is an identifier the library made, not free text, so it stays and the redacted recording still says which preset it came from. It cannot remove what a replay needs: numbers, object names and rule shapes stay, so rename sensitive objects before you record.

## Limits

- Replay is exact for the state and history of a recording, not for timing, listeners or anything outside the model.
- A recording can be as large as its entries: 100000 at most, and each command is validated when applied.
- Recording a nonlinear model needs its solver (`recordEdits(model, { solver })`).
- `reduce` restores a model per command, so replaying thousands of entries takes seconds, not milliseconds ([benchmarks](benchmarks.md#pure-core-against-the-live-model)).
