# How much does an edit cost?

Run `npm ci` and `npm run bench:model`. This Node benchmark uses the same core modules as the browser. Each chain has one required equation per adjacent pair. Each edit changes the first variable and verifies the last. Times include the public API, solving, history and a result check. Each case warms up 25 times before 100 fresh constructions and 500 repeated edits.

**Historical record.** One local run on Apple M4, macOS arm64, Node 22.12.0, recorded before 0.2.0 and not re-recorded (the supported baseline is Node 26). Read it for the shape of the cost (it grows with chain length), not for absolute numbers; run `npm run bench:model` for figures on your machine. Milliseconds per operation. Other processes and garbage collection affect the tail.

| Variables | Build and add rules p50 / p95 | Repeated edit p50 / p95 |
| --- | --- | --- |
| 2 | 0.406 / 0.931 | 0.079 / 0.222 |
| 16 | 2.197 / 2.739 | 0.675 / 1.035 |
| 64 | 34.753 / 47.770 | 9.580 / 22.165 |

The full minified ESM entry including Kiwi measured 46,759 bytes or 16,706 bytes gzip with the benchmark's esbuild configuration. These measurements cover affine edits only. Recipes, the optional nonlinear adapter, other engines and UI assets are separate.

At 60 Hz a frame lasts about 16.7 ms. The 64-variable p95 exceeded that before rendering. Graph structure matters. Coalesce pointer events, keep models small and measure on target devices. Try [workspace replay](https://johnhenry.github.io/constrain/workspace.html#comparison) for worker and DOM costs. These are synthetic measurements. They establish no advantage over handwritten arithmetic.

Constrain builds a fresh Kiwi system for edits and preserves higher-priority optima while solving lower priorities. Direct Kiwi gives you more control over incremental updates. Constrain adds owned references, domain validation, transactions, history, subscriptions and portable snapshots. Use ordinary functions when one value always drives the others.

The core runs without the DOM. Floating-point results can differ within tolerance. Multiple valid solutions can depend on rule order. Use explicit tie breakers and check meaningful invariants within tolerance. Avoid exact financial arithmetic. See [model limits](model.md).

## Pure core against the live model

Run `npm run bench:core`. The same chain as above, on a different machine and one that is slower than the table above: Intel N150, Linux x64, Node 26.12.1. Milliseconds per operation as p50 / p95, 25 warm-ups, 500 repeats (200 for a gesture or batch of ten, 100 for creation). The "reduce" rows run `reduce` from a state with the rules already added, so each includes validating and restoring the state, solving it once to lock it, applying the edit, solving it and reading the next state back.

| Variables | live edit | live edit, `history: false` | live gesture, 10 updates | `reduce`, one edit | `reduce`, batch of 10 edits | `createState` + add rules |
| --- | --- | --- | --- | --- | --- | --- |
| 2 | 0.707 / 1.818 | 0.553 / 1.248 | 4.021 / 6.649 | 1.062 / 1.869 | 4.413 / 5.471 | 1.230 / 1.314 |
| 16 | 3.568 / 5.240 | 4.266 / 5.807 | 39.092 / 54.275 | 8.998 / 13.339 | 50.098 / 63.321 | 10.112 / 12.949 |
| 64 | 34.026 / 47.379 | 35.366 / 46.626 | 369.690 / 485.039 | 62.442 / 85.584 | 412.180 / 594.810 | 151.596 / 205.064 |

A single `reduce` costs about 1.5 times a live `edit` at 2 variables, 2.5 times at 16 and 1.8 times at 64: the restore adds a validation and one extra solve, and its share shrinks as the edit solve itself grows. A batch of ten edits costs about what ten gesture updates do, because one restore is shared. History costs nothing measurable at these sizes (turning it off was within noise). Decision: the interactive implementation is not changed. The core is for code that holds a value as data, not for pointer-rate editing; at 64 variables the live edit already exceeds a 60 Hz frame at p95 on this machine. These are synthetic measurements on one slow machine and no claim about another.

## Linked gestures

[Linked floating windows](window-algebra.md) solve a group per command. `npm run bench:linked` (Node, through a real Window Algebra manager) and `npm run bench:linked:browser` (real pointer events in Chromium on the [Compare page](https://johnhenry.github.io/constrain/compare.html)) measure what that costs and whether reusing solver state would help; the decision is in [0004](https://github.com/johnhenry/constrain/blob/main/docs/decisions/0004-incremental-solving-for-linked-gestures.md). Set `WINDOW_ALGEBRA` to a checkout when Window Algebra is not installed.

**Environment.** Node 26.8.1, Linux x64, AMD Ryzen Z1 Extreme (16 cores, 12 GB, shared with other jobs: load average about 6), Window Algebra **0.3.0 from npm**, Chromium 159 (Playwright), a 1440 x 1100 viewport. **Fixtures.** A deterministic random-walk pointer path (seed 20261214), chains of 2, 4 and 6 windows (the cap) of 120 x 90 with a gap of 8, equal widths and aligned tops, with and without native size limits (`minWidth` 60, `minHeight` 40, `maxWidth` 400: three rules per window), so 3 to 25 rules. The adapter and the kept-layout prototype carry **the same rules**. 120 moves after 20 warm-up moves, 5 fresh managers per cell. **Cold** is the first move of a fresh manager (module and JIT warm-up included); **steady** is the median and 95th percentile after warm-up.

### End to end through the manager (ms per pointer move, median / p95; cold in brackets)

| Fixture | Window Algebra alone (no links) | Adapter, fresh solve per move | Adapter, as shipped (memo) |
| --- | --- | --- | --- |
| 2 windows, 3 rules | 0.013 / 0.028 (0.064) | 0.96 / 1.52 (1.69) | 1.11 / 1.74 (1.23) |
| 2 windows, 9 rules | 0.011 / 0.023 (0.030) | 1.12 / 1.64 (1.27) | 1.12 / 1.47 (1.20) |
| 4 windows, 5 rules | 0.008 / 0.009 (0.016) | 2.04 / 3.04 (2.09) | 2.22 / 3.35 (2.18) |
| 4 windows, 17 rules | 0.004 / 0.008 (0.010) | 2.44 / 3.66 (2.06) | 2.32 / 3.60 (2.69) |
| 6 windows, 7 rules | 0.010 / 0.040 (0.044) | 3.56 / 5.63 (3.51) | 3.80 / 6.39 (3.52) |
| 6 windows, 25 rules | 0.007 / 0.009 (0.018) | 4.27 / 6.59 (4.18) | 4.33 / 6.70 (3.43) |

"Window Algebra alone" is the manager with no policies: it cannot link, so it is the floor, not an alternative. The memo only helps when the same question is asked again: with each position asked three times, 4 windows and limits measured 2.27 / 3.34 ms as shipped against 2.68 / 3.82 ms with the memo cleared. In ordinary single-ask gestures the two columns are equal within noise.

### Solver only: a layout per move against one layout per gesture (ms per move, median / p95)

| Fixture | A live layout rebuilt per move | One layout kept for the gesture (`layout.beginEdit`) |
| --- | --- | --- |
| 2 windows, 3 rules | 4.66 / 6.35 | 1.02 / 1.57 |
| 2 windows, 9 rules | 10.32 / 13.06 | 1.07 / 1.61 |
| 4 windows, 5 rules | 19.91 / 24.75 | 2.92 / 5.78 |
| 4 windows, 17 rules | 53.80 / 70.79 | 2.99 / 5.25 |
| 6 windows, 7 rules | 57.58 / 71.82 | 5.63 / 11.60 |
| 6 windows, 25 rules | 245.66 / 288.05 | 6.34 / 13.25 |

The kept layout is about as fast as the adapter at 2 windows (1.02 to 1.07 against 1.11 to 1.12 ms median) and slower from 4 windows up (2.9 to 3.0 against 2.2 to 2.3 ms at 4; 5.6 to 6.3 against 3.8 to 4.3 ms at 6), with a worse tail (13.2 against 6.7 ms p95 at 6 windows and 25 rules): the adapter's hot path (one raw solve, no live layout) wins where it matters, which is why no session was adopted. These are the layout and the manager running the same rules, held to each other by the parity checks below.

**Parity** of the kept layout with the manager, on the same fixture (4 windows, 17 rules), measured and asserted by the benchmark: over a 40-move drag the worst placement difference is 0 (tolerance 1e-6); a resize past the largest allowed width gives the same clamped answer (difference 0); a cancelled gesture returns every window to its origin on both sides; a committed drag replays to a state that deep-equals the live one (`replay` with the adapter's `extensionData`) and an undo returns to the start; and the same infeasible ask (a gap of 5000 on a 4000 wide stage) is refused by both and changes nothing.

**Observers** (4 windows, no limits, synchronous `wm.subscribe` observers, median / p95): none 2.37 / 3.55 ms, one 2.32 / 3.36, five 2.42 / 3.68. **Scheduled observers** ([#23](https://github.com/johnhenry/constrain/issues/23); a live layout taking one `layout.edit` per pointer move, a frame every second move): no observer 3.52 / 6.07 ms, one synchronous 3.82 / 6.28 (1.0 deliveries per move), one scheduled 3.90 / 6.74 (0.49 deliveries per move), five synchronous 3.80 / 7.03, five scheduled 3.62 / 6.26: a scheduled observer is notified half as often and costs the edit nothing measurable.

**Burst edits** (4 windows with limits, 20 separate commands in one synchronous tick, each its own history step): Window Algebra alone 0.12 ms for the burst (0.006 ms per command), the adapter 40.0 / 55.6 ms for the burst (2.0 / 3.3 ms per command): a burst costs the sum of its solves, because each command is judged on its own (the memo does not apply to different positions). **Cancelled gestures** (an edit session of the same drag, 4 windows with limits): per move 2.28 / 3.51 ms when ended by a cancel against 2.60 / 3.91 when committed; the cancel itself 0.30 / 0.79 ms (it puts back the recorded start, no solve) against 2.75 / 3.00 ms for a commit.

### In the browser (Chromium, real pointer events, 90 moves, 5 pages)

Latency is from the `pointermove` event to the end of the frame that renders it (a message posted from the next animation-frame callback); solving is the synchronous `wm.dispatch`; rendering is the renderer's `commit`.

| | Input to render (ms) | Solving and state per dispatch | Rendering per commit | Dropped frames | Cold first gesture, median latency |
| --- | --- | --- | --- | --- | --- |
| Window Algebra alone | 16.9 / 19.6 | 0.7 / 0.9 | 0.2 / 0.4 | 0 of 690 | 16.4 |
| With Constrain (links) | 17.8 / 23.4 | 2.8 / 4.8 | 0.3 / 0.4 | 0 of 695 | 15.4 |
| Links, overlay, persistent snap and groups on | 17.9 / 23.7 | 2.9 / 4.8 | 0.3 / 0.5 | 0 of 694 | 15.4 |

Medians / 95th percentiles; a frame is dropped when its interval exceeds 1.5 times the median (16.7 ms). Repeated attach and detach (200 cycles of creating and disposing a snap controller and a group controller, defining and removing a group) retained 202 KB, 1033 bytes per cycle, after forced collection (the previous measurement, 708 bytes, was on an earlier build): the controllers are released, and the retention is a few hundred bytes of caches per cycle, not growth that scales with windows.

### Download size

Minified ESM through esbuild, Window Algebra external: the adapter entry with the core and Kiwi it needs is 170,876 bytes (59,348 gzip, 51,595 brotli), of which the core alone (`model/index.mjs`) is 80,437 (28,281 gzip). The adapter's modules measured on their own, shared modules external: links and policies 19,228 (7,326 gzip), persistent snap 8,960 (3,934), inspect and overlay 12,042 (5,014), groups and conditions 20,223 (7,669). The snap, inspection and group modules this release adds are about 41 KB minified and 17 KB gzip together. A bundler that tree-shakes the entry drops the modules an application does not import.

