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
