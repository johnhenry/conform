# How much does an edit cost?

Run `npm ci` and `npm run bench:model`. This Node benchmark uses the same core modules as the browser. Each chain has one required equation per adjacent pair. Each edit changes the first variable and verifies the last. Times include the public API, solving, history and a result check. Each case warms up 25 times before 100 fresh constructions and 500 repeated edits.

One local run on Apple M4, macOS arm64, Node 22.12.0, milliseconds per operation. Other processes and garbage collection affect the tail.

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

[Linked floating windows](window-algebra.md) solve a group per command. `npm run bench:linked` (Node, through a real Window Algebra manager) and `npm run bench:linked:browser` (real pointer events in Chromium on the [Compare page](https://johnhenry.github.io/constrain/compare.html)) measure what that costs and whether reusing solver state would help; the decision is in [0004](decisions/0004-incremental-solving-for-linked-gestures.md). Set `WINDOW_ALGEBRA` to a checkout when Window Algebra is not installed.

**Environment.** Node 26.8.1, Linux x64, AMD Ryzen Z1 Extreme (16 cores, 12 GB), Window Algebra 0.3 development build (commit `c5464c7`), Chromium 159.0.8154.6 (Playwright), a 1440 x 1100 viewport. **Fixtures.** A deterministic random-walk pointer path (seed 20261214), chains of 2, 4 and 6 windows (the cap) of 120 x 90 with a gap of 8, equal widths and aligned tops, with and without native size limits (3 to 19 rules). 120 moves after 20 warm-up moves, 5 fresh managers per cell. **Cold** is the first move of a fresh manager (module and JIT warm-up included); **steady** is the median and 95th percentile after warm-up.

### End to end through the manager (ms per pointer move, median / p95; cold in brackets)

| Fixture | Window Algebra alone (no links) | Adapter, fresh solve per move | Adapter, as shipped (memo) |
| --- | --- | --- | --- |
| 2 windows, 3 rules | 0.012 / 0.026 (0.046) | 0.81 / 1.45 (1.33) | 0.85 / 1.48 (1.02) |
| 2 windows, 7 rules | 0.009 / 0.012 (0.016) | 0.87 / 1.37 (0.85) | 1.12 / 1.48 (1.09) |
| 4 windows, 5 rules | 0.005 / 0.010 (0.008) | 2.06 / 3.13 (2.09) | 1.83 / 2.81 (1.58) |
| 4 windows, 13 rules | 0.005 / 0.006 (0.009) | 2.46 / 3.73 (2.31) | 2.33 / 3.66 (2.08) |
| 6 windows, 7 rules | 0.006 / 0.011 (0.013) | 4.20 / 6.83 (3.57) | 4.20 / 6.54 (3.92) |
| 6 windows, 19 rules | 0.005 / 0.010 (0.009) | 4.57 / 7.18 (4.35) | 4.54 / 7.19 (4.24) |

"Window Algebra alone" is the manager with no policies: it cannot link, so it is the floor, not an alternative. The memo only helps when the same question is asked again (a preview then its commit, a replay): with each position asked three times, 4 windows and limits measured 2.32 / 3.78 ms against 2.66 / 3.90 ms with the memo cleared.

### Solver only: a layout per move against one layout per gesture (ms per move, median / p95)

| Fixture | A live layout rebuilt per move | One layout kept for the gesture (`layout.beginEdit`) |
| --- | --- | --- |
| 2 windows, 3 rules | 4.77 / 6.52 | 0.93 / 1.50 |
| 2 windows, 7 rules | 8.03 / 10.96 | 1.02 / 1.64 |
| 4 windows, 5 rules | 19.05 / 24.98 | 3.21 / 6.39 |
| 4 windows, 13 rules | 49.76 / 59.80 | 3.28 / 5.36 |
| 6 windows, 7 rules | 59.64 / 69.46 | 5.49 / 11.57 |
| 6 windows, 19 rules | 179.64 / 216.09 | 6.83 / 14.41 |

The adapter's hot path (one raw solve, no live layout) is faster than the kept layout at every size, which is why no session was adopted. **Parity** of the kept layout with the manager over 40 moves: worst placement difference 0 (tolerance 1e-6), an infeasible request refused, a cancelled gesture restoring the layout, undo and replay equal to the live run. **Observers** (4 windows, no limits, median / p95): no observer 2.31 / 3.51 ms, one synchronous observer 2.11 / 3.57, five 2.38 / 3.55.

### In the browser (Chromium, real pointer events, 90 moves, 5 pages)

Latency is from the `pointermove` event to the end of the frame that renders it (a message posted from the next animation-frame callback); solving is the synchronous `wm.dispatch`; rendering is the renderer's `commit`.

| | Input to render (ms) | Solving and state per dispatch | Rendering per commit | Dropped frames | Cold first gesture, median latency |
| --- | --- | --- | --- | --- | --- |
| Window Algebra alone | 17.2 / 20.7 | 0.8 / 1.0 | 0.5 / 0.7 | 0 of 692 | 16.7 |
| With Constrain (links) | 18.4 / 24.7 | 2.6 / 5.1 | 0.6 / 0.9 | 0 of 703 | 15.4 |
| Links, overlay, persistent snap and groups on | 18.9 / 24.9 | 2.8 / 4.7 | 0.6 / 0.9 | 0 of 696 | 15.4 |

Medians / 95th percentiles; a frame is dropped when its interval exceeds 1.5 times the median (16.7 ms). Repeated attach and detach (200 cycles of creating and disposing a snap controller and a group controller, defining and removing a group) retained 138 KB, 708 bytes per cycle, after forced collection: the controllers are released.

### Download size

Minified ESM through esbuild, Window Algebra external: the adapter entry with the core and Kiwi it needs is 166,680 bytes (57,470 gzip, 50,066 brotli), of which the core alone (`model/index.mjs`) is 80,437 (28,281 gzip). The adapter's modules measured on their own, shared modules external: links and policies 18,564 (7,098 gzip), persistent snap 7,770 (3,439), inspect and overlay 10,970 (4,520), groups and conditions 18,642 (6,787). The snap, inspection and group modules this release adds are about 37 KB minified and 15 KB gzip together. A bundler that tree-shakes the entry drops the modules an application does not import.

