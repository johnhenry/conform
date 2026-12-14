# 0004. Incremental solving for linked gestures

Status: accepted. Decision: **do not adopt incremental solving (a cached layout or edit session kept across a gesture) for the Window Algebra adapter.** Keep the per-command solve and its memo. Resolves [johnhenry/constrain#11](https://github.com/johnhenry/constrain/issues/11), which builds on [#1](https://github.com/johnhenry/constrain/issues/1).

## Context

The adapter solves a linked group afresh for every command so that `preview`, the committed edit and `replay` are the same pure function of the state they are handed (Window Algebra's policies must be pure). The worry was that rebuilding a layout per pointer move is wasted work, and that a session kept for the whole gesture (`layout.beginEdit(...).update(...)`, or a proposed session in the adapter) would be cheaper. The cost was never measured. `npm run bench:linked` and `npm run bench:linked:browser` now measure it.

## What was measured

Numbers are in [benchmarks.md](../benchmarks.md#linked-gestures) (Node 26.8.1, AMD Ryzen Z1 Extreme, 16 cores shared with other jobs, Window Algebra 0.3.0 from npm; Chromium 159). The fixtures are deterministic: a seeded pointer path, chains of 2, 4 and 6 windows (the cap), with and without native size limits (3 to 25 rules). The adapter and the prototype carry the same rules, and the benchmark asserts that they give the same answers (a 40-move drag, a resize past a limit, a cancel back to the origin, replay equal to the live state, the same infeasible ask refused by both) before it reports a time.

| Strategy | What it is | 6 windows, 25 rules: median / p95 per move |
| --- | --- | --- |
| Window Algebra alone | The manager with no policies (what native Window Algebra costs; it cannot link) | 0.007 / 0.009 ms |
| Adapter, fresh solve per move | The shipped adapter with its memo cleared before every move | 4.3 / 6.6 ms |
| Adapter, as shipped | The memoized per-command solve | 4.3 / 6.7 ms |
| A live layout rebuilt per move | `createLayout`, add every rule, edit once, per move (what "a fresh solve" costs through the live API) | 245.7 / 288.1 ms |
| One layout per gesture | `layout.beginEdit` kept open, `update` per move (the proposed session, as a prototype) | 6.3 / 13.2 ms |

At 2 windows (3 to 9 rules) the shipped path is 1.1 / 1.5 to 1.7 ms and the session prototype 1.0 to 1.1 / 1.6 ms; at 4 windows 2.2 to 2.3 / 3.4 to 3.6 ms against 2.9 to 3.0 / 5.3 to 5.8 ms. A burst of 20 commands in one tick costs 40 ms (2.0 ms each), a cancelled gesture costs 0.3 ms to end (no solve) and its moves the same as a committed one, and a scheduled observer is notified half as often as a synchronous one at no measurable cost. In the browser, a real pointer drag of a linked pair measured 17.8 ms median and 23.4 ms p95 input to render with the links (16.9 / 19.6 without), solving 2.8 / 4.8 ms per dispatch, rendering 0.3 / 0.4 ms per commit and no dropped frames in 695 frames.

## Why not

1. **The shipped path already is the cheap one.** The adapter's hot path writes the layout's own serialized rows and solves once, without building a live layout (`window-algebra-solve.mjs`). The 40 to 60 times more expensive "fresh" figure is the live-layout API, which the hot path avoids. Against that, keeping one live layout open (`beginEdit`) is **not faster**: its median is 0.9 to 1.3 times the shipped path's at 2 windows and 1.3 to 1.5 times at 4 and 6, with a worse tail (p95 13.2 against 6.7 ms at 6 windows and 25 rules).
2. **The memo already covers the repeated case.** A preview followed by its commit, and a replay, ask the same question; the policy and its requirement share one solve per command. Identical repeated edits (each position three times) measured 2.3 ms against 2.7 ms with a cleared memo: the rest of a command, not the solve, dominates there. Different positions in a burst get no help from it (2.0 ms each).
3. **Reuse would have to change behavior to be safe.** A cached session is state outside the manager. It must be invalidated on every change a policy can see: a rule or link edit, membership, a native limit, the stage, undo, redo, restore, a closed window, and another command's companion move. Missing one makes a preview and its commit disagree, or a replay differ from the live run: exactly what the per-command solve guarantees. The parity check in the benchmark (placement, rejection of an infeasible request, cancellation, undo and replay) passes for the prototype only because it never leaves a single uninterrupted gesture (it is asserted over a drag, a resize past a limit, a cancel, undo, replay and a refused ask, not over every interleaving a manager can see).
4. **The budget is met without it.** The 16.7 ms frame is not exceeded by the solve (p95 4.8 ms in the browser), the cap of 6 windows bounds the worst case, and synchronous observers add nothing measurable (0, 1 and 5 observers: 2.4, 2.3 and 2.4 ms median).

## If it is revisited

Adopt a session only if a workflow measurably exceeds the budget with the shipped path (a raised cap, a rule type that forces the live layout, a slow device) and the benchmark shows a gain at its p95, not its median. A session would then have to: be created at a gesture's `start` and dropped at `commit`, `cancel`, `restore`, undo, redo, load, restore, `reset`, window close, a stage change, a limit change and any link or rule edit; never be shared between managers; be released by `connection.dispose()`; and keep the per-command path as the reference, with the benchmark's parity check run against it.

## Consequences

No API is added. The benchmark and its fixtures stay in the repository (`tooling/bench-linked.mjs`, `tooling/bench-linked-browser.mjs`) so the decision can be checked again.
