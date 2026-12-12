# Affine backends: JavaScript versus Wasm

**The public affine API is now JavaScript-only.** The compatibility differences below were reviewed and accepted for this experimental library. Wasm is no longer a selectable or silently loaded affine backend.

This page retains the measurements that informed the migration. Historical Rust/GSS demos and the comparison harness remain in the repository; they are separate from the JavaScript API path. The broader legacy package still contains their Wasm artifacts, but importing or using `@gss/layout/affine` loads none of them.

```js
import {
  variable, equal, atLeast, solveAffine, createAffineSession,
} from '@gss/layout/affine';

const left = variable('left');
const right = variable('right');
const rules = target => [
  equal(left.plus(right), 600),
  atLeast(left, 80), atLeast(right, 80),
  equal(left, target, { strength: 'strong' }),
];

await solveAffine(rules(400)); // JavaScript, no Wasm

const session = createAffineSession();
try {
  await session.replace(rules(350));
  await session.replace(rules(420));
  console.log(session.values); // { left: 420, right: 180 }
} finally {
  session.dispose();
}
```

`replace` accepts a complete new constraint list; retained state is the last successful values. Rejected or invalid replacements return those values without committing the draft. Calls are serialized in invocation order, including invalid replacements. `values` returns a detached copy. Disposed sessions return an error on subsequent replacements. There is no automatic fallback, editor undo, or conflict-set reducer. Initialization is asynchronous; solving itself runs synchronously on the calling thread. Use a worker for expensive interactive models.

## Migration behavior and the historical compatibility gate

The differential harness runs 269 cases: weighted strength crossover, coefficient normalization and scale extremes, small/large weights, signed values, required infeasibility, soft inequalities, tolerance boundaries, ambiguous optima, reversed constraints, and 240 seeded coupled models. It checks required residuals independently and compares all priority-tier costs, the implicit zero-stay cost, and geometry. Comparison tolerance is absolute 1e-5 plus relative 1e-7; required residual validation is 1e-7.

Observed on December 11, 2026, Apple M4, Node 22.12.0:

| Check | Result |
| --- | --- |
| Cases | 269 |
| Differing status | 2 |
| Differing objective costs when both succeed | 0 |
| Differing coordinates at equivalent costs | 12 |
| Optimized Wasm versus original literal-source Wasm | 0 differences |
| Failed session replacement retains accepted values | Both pass |
| Recovery after rejection, queued operations, disposal | Both pass |

This is differential evidence over a finite suite, not a proof that all optimal results or all numerical failures match. Neither backend is treated as an oracle for mathematically ambiguous geometry.

Two counterexamples explain why faster is insufficient:

1. Required `x == 0` and `x == 1e-8`: JavaScript rejects; Wasm accepts zero within its numerical tolerance. The same status difference appears at 1e-7. These are numerical acceptance boundaries, not exact mathematical satisfiability agreements.
2. Required `x + y + z == 100`, with each variable nonnegative: both minimize the implicit sum of absolute zero stays to 100. JavaScript returns `(100,0,0)` while Wasm returns `(0,100,0)` in the pinned implementations. Both are optimal, but swapping them changes visible geometry. Ten seeded models also choose different equal-cost coordinates.

Adding a new tie-break rule or relaxing JavaScript constraints could make selected tests agree, but would change the existing policy or feasibility model. Neither was done. The subsequent migration deliberately accepts these differences and removes the Wasm backend. Calls that explicitly request Wasm now fail validation; no fallback disguises the change.

## A fair solver comparison

The JavaScript engine uses pinned `@lume/kiwi` 0.4.4 (BSD-3-Clause). Raw Cassowary numeric strength constants do not provide the existing strict priority contract. The adapter instead introduces explicit error variables, minimizes a tier, freezes its optimum with a required inequality, then optimizes the next tier. The ordering is strong, medium, weak, followed by zero stays. Constraint residuals are normalized by their maximum coefficient, matching the Rust solver's convention. Required constraints are never made soft merely to encourage agreement.

The historical Wasm session compiles a stable graph once and passes changed right-hand sides as typed inputs. Graph changes use engine replacement. When parameterization would exceed the core binding limit, it uses the original literal-source path, preserving the public 256-constraint limit. Rejection discards the failed backend instance but retains public accepted values; the next solve rebuilds it.

An incremental Kiwi tableau prototype was also measured. Removing and rebuilding the staged error objectives and locks was slower than starting a fresh tableau for the tested sizes. The selected JavaScript backend therefore rebuilds per solve, even inside a reusable API session. **A persistent session does not imply incremental optimization.** The internal reuse strategy remains in the benchmark to make this decision reproducible.

## Timings

Each Node benchmark cell has 10 warmups and 60 samples. Fresh solves include model preparation, compilation, allocation, solve, result validation, and disposal, but exclude already-loaded module initialization. Repeated sessions include the same preparation and validation; Wasm avoids compilation on unchanged graphs. Inputs are identical. The workload is an ordered chain with required spacing/bounds, weak original positions, and a strong first-object edit. Graph-edit cases alternate an additional spacing constraint. All repeated-edit geometry matched in these workloads.

Representative local medians (milliseconds):

| Variables / workload | JS fresh | Wasm fresh | JS session | Wasm session |
| --- | ---: | ---: | ---: | ---: |
| 3 / RHS edits | 0.10 | 0.42 | 0.09 | 0.28 |
| 8 / RHS edits | 0.27 | 1.01 | 0.27 | 0.65 |
| 16 / RHS edits | 0.69 | 2.18 | 0.71 | 1.61 |
| 16 / graph edits | 0.73 | 2.31 | 0.67 | 2.29 |

The initial incremental JavaScript prototype's session medians were approximately 0.40, 1.59, and 4.60ms for 3/8/16 variables. Rebuilding won here; this does not establish that incremental methods are inherently slower for other problem families or solver implementations.

The production demo also compares fresh solves and sessions in Chromium, Firefox, and WebKit, with five warmups and forty samples each. In the first browser run, Chromium's small two-variable case measured session p95 of 0.2ms JavaScript and 0.3ms Wasm; first use was about 6ms versus 15ms on localhost. Firefox/WebKit rounded many samples to zero or one millisecond, so their timers cannot support a useful fine-grained speed ratio. These are API timings, not physical interaction or paint latency. Browser runs execute JavaScript then Wasm, so order/warmup effects remain a limitation.

## Download cost

Initial production-build inventory, per-file gzip estimates:

| Assets | Gzip |
| --- | ---: |
| JavaScript backend, including Kiwi | ~4.5 KB |
| Wasm backend, glue, and core module | ~320 KB |
| Shared affine API and preload helper | ~2.6 KB |

The browser tests confirm that explicitly selecting JavaScript fetches no Wasm. The independent relationship/allocation APIs load neither affine backend. Npm still distributes both engines, and Kiwi is a pinned package dependency; tree-split browser loading is different from package installation size. Values are compression estimates, not measured network transfer under a particular hosting configuration.

## Reproduce

```sh
npm run build:example
npm run bench:affine
npm run test:affine:browser
npm test
```

Requires the existing built core Wasm and Playwright browsers. Artifacts:

- `test-results/affine-backends.json`: cases, mismatch witnesses with reproducible normalized models, fresh/session timing distributions, original-Wasm parity, and internal incremental prototype.
- `test-results/affine-browser.json`: browser versions, demo timing distributions, visible compatibility checks, and exact build asset inventory.
- `test-results/affine-{browser}.png`: mobile comparison screenshots.

The live home page now offers JavaScript unique/tied/tolerance cases and **Measure repeated edits**, comparing fresh calls with sessions. Regression tests verify the migrated default, explicit rejection of Wasm requests, and zero Wasm network requests. `bench:affine` uses the archived facade in `investigations/affine-backends/`, not a hidden public backend; the archive is excluded from the npm package. Current browser reports cover JavaScript only; the dual-backend numbers above are historical observations.
