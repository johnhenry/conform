# Depth experiments: does GSS earn its place?

These experiments extend the matched editor comparison rather than changing its production editing policy. Run from the repository root:

```sh
npm run build:example
npm run bench:editor-depth
```

The commands require built core Wasm and installed Playwright Chromium. They write `test-results/editor-depth.json` and `test-results/editor-depth-browser.json`. Source and assertions live alongside this document. Observations below were collected on December 10, 2026, on an Apple M4 with Node 22.12.0; raw reports include the browser version. Existing editor regression tests remain `npm run test:editor`.

## 1. A shared width budget and competing preferences

Three panels must consume the entire available width and respect individual minimums. The objective has three strict priority levels:

1. Honor the selected panel's requested width as closely as possible.
2. Minimize `abs(a/r0 - b/r1) + abs(b/r1 - c/r2)` for the requested ratio.
3. Minimize movement from previous widths with weights 4, 2, 1.

The second rule makes “prefer the ratio” precise. Different mathematical definitions of that phrase can produce different results. It is not an intrinsic or universally desirable editor behavior.

Both implementations passed 600 seeded cases: ratios 2:1:1 and 3:2:1; no selected panel or each of three selections; varying minimums, total widths, and out-of-range requests; eight impossible minimum budgets. Accepted solutions matched all three objective levels and geometry. Required bounds and total width are checked independently. This is differential testing plus invariant checks, not a proof for every real-valued input. Inputs are generated within the documented positive finite domain; these research adapters do not add a public validation API.

With total 600 and minimums 80:

| Request | Both implementations produce |
| --- | --- |
| No selection | 300, 150, 150 |
| First panel requests 400 | 400, 100, 100 |
| Second panel requests 400 | 80, 400, 120 |

That last result is revealing. The precise pairwise absolute-error objective favors it over 120, 400, 80. An equation can be compact and still encode a policy users find surprising. GSS does not choose the right product semantics for us.

**Implementation burden:** the JavaScript prototype is 34 nonblank lines / 1,923 bytes, including its objective evaluator. It substitutes `c = total - a - b`, intersects bound and objective-kink lines, enumerates feasible vertices, and compares lexicographic costs. Correctness requires understanding why a convex piecewise-linear objective can be minimized at an arrangement vertex and how lower-priority objectives break ties. It is specialized to three panels; a fourth would require changing this algorithm. This is considerably more mathematical machinery than the original offset graph.

The GSS prototype is 22 nonblank lines / 1,592 bytes, including compilation, input transport, disposal, and error translation. The model is a total-width equality, lower bounds, two ratio preferences, and a gesture preference. Adding variables and affine relationships fits the same solver mechanism. The reusable GSS library and Wasm are excluded from these source counts, just as they were in the first comparison.

**Measured runtime:** in the initial local run, median solver-call time was about 0.007ms JavaScript versus 0.40ms GSS; p95 about 0.026ms versus 0.76ms. Compilation/setup is excluded, GSS JSON transport is included, and these pooled samples span varying cases. The first ten successful calls are discarded; this is not a separately warmed benchmark for every program shape. Sub-millisecond microbenchmarks are noisy. These are not editor interaction timings.

**Finding:** this is the first concrete modeling advantage for GSS in this experiment. It avoids writing an optimization algorithm, but does not win runtime or download cost. It does not establish that users need this particular objective. Ordinary proportional panel layouts may need a much simpler policy.

## 2. Predictability and history

Both engines gave the same findings:

- Reversing the example's relationship order preserved geometry.
- Reordering objects with conflicting desired top positions changed the preferred aligned top from 60 to 130. The priority is currently array order, not an explicit persistent priority field.
- Moving the linked group to 40 versus 180, then making the same edit to unrelated C, preserved those different group positions. This is intentional history dependence from committed-position preferences. It is not evidence of solver nondeterminism: the numeric input states differ.

**Action:** if object order can change for unrelated reasons, replace array-order priority with an explicit stable priority before expanding this editor. Explain that previous accepted positions are part of the model. A raw relationship list does not determine a unique design.

## 3. Boundary stability

For both engines, 300 fixed-baseline drag requests sweep forward and backward through the linked group's right containment boundary in 0.04px increments. Required constraints are verified at each result. Adjacent outputs move by no more than 0.04px, and reverse traversal produces the same coordinates. The existing editor suite separately verifies release stability across 100 seeded gestures.

An additional 960 panel perturbations sweep the selected width through its minimum and maximum in 0.02px increments. Both engines match. The largest coordinate change is 0.04px: when B and C both grow by 0.02px, A must shrink by 0.04px to preserve the total. Motion need not be one-to-one even without a discontinuity.

No discontinuous jump or hysteresis appeared in the editor boundary test. This is one constraint transition, not coverage of all degenerate affine systems or arbitrary dynamic graph changes.

## 4. Multiple simultaneous contradictions

The example receives two independent conflicts: fixed-gap versus left alignment on A/B, and two incompatible pins on C. Both reducers return the pin pair `r5, r6`. Removing one of those pins still leaves the A/B conflict and the retry remains rejected. That is correct for an irreducible conflict explanation, but it is not a complete repair plan.

The initial run took roughly 0.27ms JavaScript versus 7.1ms GSS including conflict reduction. This is a single observation, not a distribution. Core solver errors and the shared application reducer are distinct pieces.

**Action:** keep the UI's “other conflicting sets may exist” warning. If recovery becomes central, show the remaining conflict after each deliberate repair, or explicitly compute a repair set under a separate budget. Do not label one conflict set “the fix.”

## 5. Scale nodes, edge density, and redundancy independently

The engine-only harness tests 3, 8, 16, 20, and 32 cards with chains, all-pairs alignment, and five copies of chain constraints. There are five warmups and ten samples per cell; p95 is consequently the maximum of a small sample. Above eight cards or sixteen rules this bypasses the actual editor's validation cap and is **unsupported-capacity stress testing**.

Initial median observations before adding the explicit twenty-card boundary probe:

| Shape | JavaScript | GSS |
| --- | ---: | ---: |
| 8 cards, 7 edges | ~0.008ms | ~2.7ms |
| 8 cards, 28 edges | ~0.009ms | ~3.9ms |
| 16 cards, 15 edges | ~0.017ms | ~9.3ms |
| 16 cards, 120 edges | ~0.026ms | ~10.0ms |
| 32 cards | Solves | Compilation rejects generated preference weight |

The integration emits `2 ** nodeCount` for its largest weak weight. At 20 cards this exceeds the compiler's 1,000,000 ceiling; the follow-up run explicitly verifies that failure at both 20 and 32. This is a limit of the current priority encoding, not a general twenty-variable GSS limit. Blindly raising the demo cap would be wrong. Dense equality edges are largely redundant mathematically; these results do not represent arbitrary dense inequalities.

**Finding:** increasing capacity needs an explicit priority strategy and solver performance work. The simple graph algorithm retains a substantial advantage for the original equality vocabulary. No crossover in favor of GSS was observed.

## 6. Fresh startup and sustained browser interaction

The production browser probe performs three fresh Chromium-process runs per engine at normal CPU and three at a CDP page throttling rate of four. Engine order alternates. It drives 120 pointer updates at animation-frame cadence, checks the final accepted position, and records update timing, animation-frame intervals, accepted update counts, and requested-versus-accepted position lag.

The page starts with JavaScript. GSS activation is measured separately after that shared page is ready; zero JavaScript activation is therefore not a symmetric cold-engine benchmark. Fresh browser processes reduce browser cache reuse, but this is localhost with OS file caches, no network shaping, and Playwright orchestration overhead.

Observed normal-CPU results across three runs:

- Shared-page readiness: 31–76ms. Additional GSS activation: 37–41ms.
- Accepted-update input-to-DOM p95: JavaScript 2.0ms; GSS 4.5ms.
- After the first five intervals, neither engine had an animation-frame interval above 25ms in this small scene.
- Both had about 2px p95 lag in a sweep advancing 1px per frame. This includes observation order and the shared animation-frame scheduling; it is not physical pointer-to-photon latency.
- JavaScript recorded 120 accepted updates per run; GSS 119. Intermediate requests may be coalesced. Every final position matched.

At the four-times page throttle, shared-page readiness was about 101–105ms and additional GSS activation 56–60ms. Input-to-DOM p95 was about 3.2ms JavaScript and 3.1ms GSS. This does **not** reverse the solver finding: worker throttling coverage is not established, the sample is small, and runs show warmup/scheduling variation. It is a page-thread sensitivity probe, not an equivalent slower device. No post-warmup animation interval exceeded 25ms there either.

Pointerdown/up use browser input. Intermediate pointermoves are dispatched within the page; this avoids automation transport determining the input cadence but does not replicate real hardware. No physical phone, mobile network, compositor presentation timestamps, or power measurements were available. Those claims remain untested.

## 7. Independent developer comprehension — not yet measured

The author of both implementations cannot serve as an independent participant. No developer-hours or comprehension result is claimed. Use this study packet with developers unfamiliar with the implementation, counterbalance which version they see first, and give both identical documentation:

1. Predict the three example allocations above before running them; explain deviations.
2. Change the ratio and minimums, then add a fourth panel with a shared budget.
3. Diagnose the two-independent-conflict case and explain why the first repair still fails.
4. Explain the 60-versus-130 order-sensitive result and implement stable explicit priorities.

Record time to a passing solution, wrong predictions, edits, help needed, and ability to explain the final behavior. Run the same correctness tests, and keep policy changes distinct from implementation mistakes. Source lines alone cannot answer whether developers reason better with GSS.

## Decision supported by these experiments

Keep conventional JavaScript for the six-rule editor. GSS now has a demonstrated advantage in expressing a precise coupled optimization problem without hand-writing its solution procedure. That is narrower than a demonstrated product advantage. The next adoption gate is a real requirement for broader affine coupling and preferences, plus explicit priority/recovery semantics—not more showcase features or a claim that constraints make all layouts simpler.
