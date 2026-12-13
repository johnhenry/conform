# How much does an edit cost?

Run `npm ci` and `npm run bench:model`. This Node benchmark uses the same core modules as the browser. Each chain has one required equation per adjacent pair. Each edit changes the first variable and verifies the last. Times include the public API, solving, history and a result check. Each case warms up 25 times before 100 fresh constructions and 500 repeated edits.

One local run on Apple M4, macOS arm64, Node 22.12.0, milliseconds per operation. Other processes and garbage collection affect the tail.

| Variables | Build and add rules p50 / p95 | Repeated edit p50 / p95 |
| --- | --- | --- |
| 2 | 0.406 / 0.931 | 0.079 / 0.222 |
| 16 | 2.197 / 2.739 | 0.675 / 1.035 |
| 64 | 34.753 / 47.770 | 9.580 / 22.165 |

The full minified ESM entry including Kiwi measured 46,284 bytes or 16,517 bytes gzip with the benchmark's esbuild configuration. These measurements cover affine edits only. Recipes, the optional nonlinear adapter, other engines and UI assets are separate.

At 60 Hz a frame lasts about 16.7 ms. The 64-variable p95 exceeded that before rendering. Graph structure matters. Coalesce pointer events, keep models small and measure on target devices. Try [workspace replay](https://johnhenry.github.io/constrain/workspace.html#comparison) for worker and DOM costs. These are synthetic measurements. They establish no advantage over handwritten arithmetic.

Constrain builds a fresh Kiwi system for edits and preserves higher-priority optima while solving lower priorities. Direct Kiwi gives you more control over incremental updates. Constrain adds owned references, domain validation, transactions, history, subscriptions and portable snapshots. Use ordinary functions when one value always drives the others.

The core runs without the DOM. Floating-point results can differ within tolerance. Multiple valid solutions can depend on rule order. Use explicit tie breakers and check meaningful invariants within tolerance. Avoid exact financial arithmetic. See [model limits](model.md).
