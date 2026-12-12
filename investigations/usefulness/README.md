# GSS usefulness investigation — 2026-12-09

## Finding

The strongest technical use case is **editing a user-authored graph of relationships with predictable transactions, continuity, and explanations**. The investigation does not establish market demand or show that the current GSS package is better than integrating a solver directly.

Do not expand the solver catalog or market this as a CSS replacement. A fixed relationship chain needs very little application code; an existing incremental solver handles the harder changing graph. Our possible contribution is the layer that makes those relationships safe and understandable to edit. That contribution is not yet complete.

## Investigation path

1. Eliminate ordinary layout and fixed formulas as reasons to adopt GSS.
2. Examine persistent relationships in an actual editor SDK.
3. Compare current GSS with a direct solver on the same changing inputs.
4. Add and remove a relationship to distinguish a fixed formula from a graph solver.
5. Inspect continuity and conflict explanations—the behavior an editor user experiences.
6. Identify what our architecture would need to change before building a larger editor.

This is a technical investigation with executable probes and primary-source research. It is not customer discovery, a complete competing editor implementation, or a usability study.

## 1. The useful boundary is global negotiation, not merely relationships

A persistent arrow endpoint, fixed gap, or one-way attachment is often a local update rule. tldraw already provides stored bindings, lifecycle callbacks, and cleanup when related shapes change or disappear. Its layout-bindings example demonstrates a constrained arrangement without establishing a need for a general simultaneous solver. This is evidence that the workflow exists, and evidence against claiming that persistent relationships alone differentiate GSS. [Bindings](https://tldraw.dev/sdk-features/bindings), [layout example](https://tldraw.dev/examples/layout-bindings).

The interesting threshold is when rules overlap: bounds, ratios, alignments, and priorities can no longer be maintained independently without deciding which other values should move. The classic Cassowary work addresses precisely cyclic systems, inequalities, preferences, and interactive editing. The underlying problem is real and long-established; our implementation is not discovering an unserved mathematical category. [Cassowary technical report](https://constraints.cs.washington.edu/cassowary/cassowary-tr.pdf).

A practical qualification question: **Can a developer implement the allowed relationships with a small, deterministic local rule or closed form?** If yes, start there. If users can create interacting relationships that require global tradeoffs, test a solver. That still does not answer which solver or whether a stylesheet language is useful.

## 2. What was tested

`probe.mjs` uses three implementations of a one-dimensional ordered chain:

- Fixed-formula JavaScript: clamp the first position, then `max(original, previous + gap)` for each following item.
- Direct `@lume/kiwi` 0.4.4: persistent solver, strong edit variable, weak original-position constraints.
- Current GSS: compiled program, typed pointer input, strong drag preference, weak original-position constraints, persistent `LayoutEngine` wrapper.

All share nonnegative first position, gap 12, a final boundary, and original positions spaced by 24. Every result is checked against the closed form. After 20 warmups, 100 changing-pointer samples are measured at 8, 24, and 48 variables.

Recorded on macOS ARM64 / Node 22.12.0:

| Variables | GSS p95 | Direct incremental solver p95 | Fixed formula p95 |
| --- | ---: | ---: | ---: |
| 8 | 0.734 ms | 0.029 ms | 0.0010 ms |
| 24 | 2.740 ms | 0.038 ms | 0.0016 ms |
| 48 | 7.736 ms | 0.089 ms | 0.0037 ms |

These are **local microbenchmark results**, not browser frame times. GSS includes JSON serialization/deserialization, validation, output metadata and its multi-pass priority behavior; direct Kiwi uses its normal in-process API. There is no DOM, layout, paint, compile, or setup cost inside these edit samples. This is a comparison of the actual APIs for this workload, not proof that JavaScript is faster than Rust or a universal solver ranking. Sub-millisecond samples are especially environment-sensitive. The chain includes clamped pointer requests as well as moving ones.

The code inspection explains an important part of the gap: `src/solver.rs` constructs a new LP for each priority stage of each solve. `Session` retaining the last solution is not an incremental tableau. Also, the public studio updates dragging on `pointerup`, not continuously on pointer movement; its current interaction is not evidence of sustained drag performance.

Core Wasm remains 926,426 bytes raw / 316,967 bytes gzip, excluding JavaScript. The specialized extension downloads are additional. No direct-solver bundle-size comparison was performed.

## 3. Runtime graph changes do justify a solver—but not specifically GSS

At 24 variables, the probe adds `x5 == x0 + 100`, checks that both solver implementations agree on the strong result and total weak-error objective, then removes the relationship and verifies the baseline returns. The fixed-chain formula does not support this extra relationship.

Both GSS and direct Kiwi passed. In the recorded single mutation, direct addition took about 0.226 ms; GSS took about 0.432 ms to compile the changed program plus 2.301 ms to replace/solve it. These individual mutation timings are not distributions.

This narrows the claim: **runtime graph editing earns a solver, but does not yet earn our parser, browser adapter, and current optimization backend.** When a UI generates rules from structured records, generating stylesheet strings may be unnecessary indirection. A typed, stable-ID relationship model is a more natural first-class interface; textual GSS could remain an optional authoring/import/export layer.

## 4. The promising work is in interaction semantics and explanations

### Continuity needs a policy

The probe solves `a + b == 100` with a strong preference `a == 70`, producing `(70, 30)`. Removing that preference while providing no DOM measurements or explicit stays produces `(100, 0)` in this run. The replacement is feasible, but it is a poor default expectation for an editor gesture ending.

Adding explicit weak stays at 70 and 30 preserves the pair. This is not a solver correctness defect: the remaining system was underdetermined, and the test deliberately supplied no policy for preserving the previous internal values. DOM-measured geometry has different stay inputs. What is missing is a clear editing lifecycle that defines temporary drag intent, persistent constraints, committed positions, undo, and which values should remain stable.

Ambiguity is a separate problem from impossibility. Apple's Auto Layout documentation describes both missing constraints and equal-priority conflicts as causes of ambiguous layouts, and exposes debugging methods for inspecting alternative solutions. This is useful precedent for making uncertainty visible instead of presenting any valid answer as uniquely intended. [Ambiguous layouts](https://developer.apple.com/library/archive/documentation/UserExperience/Conceptual/AutolayoutPG/AmbiguousLayouts.html).

### Explain the actual contradiction

For six required rules, only `a == 10` and `a == 11` conflict. GSS reports the full six-rule prefix, including unrelated rules about `b` and `noise`. It correctly rejects the transaction and preserves the previous solution, but the explanation is noisy.

A small research-only deletion pass reduces the conflict to those two rules in eight solver calls, including verification of irreducibility. This took about 0.626 ms on this tiny case. It is not a minimum-cardinality explanation algorithm, a general performance claim, or a newly shipped API. It does demonstrate a tractable next step: bounded explanation work when a transaction fails, with timeout/unknown semantics and source IDs.

Apple's documented runtime recovery may break constraints until a valid layout remains, and warns that the chosen break can lead to surprising behavior. Our transaction policy—retain the last accepted state and explain the rejected draft—is a useful alternative, though it is not unique and can be implemented around other solvers. [Unsatisfiable layouts](https://developer.apple.com/library/archive/documentation/UserExperience/Conceptual/AutolayoutPG/ConflictingLayouts.html).

### Preserve the semantic distinction when considering a faster backend

GSS's strict priority tiers are a real behavior difference. With `x == 0 !strong` and three `x == 100 !weak(1000000)` preferences, GSS returns 0. The direct Kiwi baseline, using the corresponding numeric strengths, returns 100. The original Kiwi documentation explicitly describes numeric strengths rather than lexicographic priority guarantees. [Kiwi internals](https://kiwisolver.readthedocs.io/en/latest/basis/solver_internals.html).

This is a deliberate stress example, not evidence that normal customers need extreme weights. It means we cannot silently swap backends and claim identical semantics. Either maintain the promised hierarchy, explicitly expose a different policy, or constrain/document the supported weight semantics. The matching chain benchmark avoids this crossover.

## 5. Product directions, ranked by evidence

| Direction | Assessment | Action |
| --- | --- | --- |
| Constraint editing with explanations and stable gestures | Strongest technical fit; user demand and usability still unproven | Investigate one real workflow, using a direct solver as the control |
| Renderer-independent relationship model and transaction layer | Plausible reusable library boundary | Keep stable IDs, input/output ownership, diagnostics and atomic updates; separate from DOM concerns |
| Textual GSS authoring | Potentially useful for authored templates and readable rule exchange | Keep optional until actual authors prefer it to structured records |
| CSS layout replacement | Little evidence of advantage for ordinary layouts | Stop positioning it this way |
| Universal solver hub | Working integrations, weak GSS-specific value | Retain as optional demonstrations; stop expanding the catalog |
| General CAD/physics/diagram engine | Existing specialized engines do the substantive work | Integrate directly when the application needs them |

Our DOM adapter's horizontal/untransformed geometry assumptions and lack of native Canvas/SVG adapters also matter. A real canvas editor often has its own world coordinates and rendering. For that use case, the relationship engine should accept application geometry; DOM measurement is optional. Do not build a whole editor framework to justify the adapter.

## 6. Recommended next experiment and exit criteria

Build one small **relationship-editing interaction**, not a new general demo site:

1. User aligns two objects, adds a minimum gap and a container bound, then changes one object's preferred position.
2. Drag updates continuously; on release, the selected persistence policy preserves the intended result.
3. Another relationship makes the draft impossible; the UI shows the small conflicting set and previews a deliberate relaxation before applying it.
4. Undo restores both the relationship graph and position intent. Deleting an object removes or clearly invalidates its references.
5. Run the same sequence through a direct incremental solver and the proposed GSS-facing API.

Proposed acceptance targets—not achieved results:

- Match the required relationships and documented preference semantics across both implementations.
- At 16 rectangles / 64 geometry variables, target p95 solve-plus-validation below 4 ms on the chosen reference machine, leaving room for rendering. Also measure actual input-to-paint behavior and slow devices.
- No unexplained movement when a gesture ends. Ambiguous cases must have a documented stability policy.
- A rejected edit preserves the accepted state; explanations identify an irreducible conflicting set or explicitly say the explanation budget was exhausted.
- Record the actual application code required for identities, mutation, ownership, rollback and explanations. Do not count fewer DSL characters as proof of lower maintenance cost.
- Have a small set of actual prospective users try the workflow. Can they create a useful relationship, predict its consequences, and recover from a conflict without learning solver internals?

If the direct-solver version remains just as understandable and cheaper to maintain, keep the useful transaction/debugging layer and stop pushing a new layout language. If users do not need persistent, overlapping relationships, stop this product direction entirely. A technical capability gap is not product validation.

## Reproduce

Build the existing core artifacts using the repository instructions, then:

```sh
npm ci --prefix investigations/usefulness
node investigations/usefulness/probe.mjs
```

The isolated baseline dependency is pinned in this folder's lockfile; it is not added to the application package. Raw results are written to `test-results/usefulness-probe.json` (ignored). The probe checks every compared result and contains the research-only conflict reducer. The application and public demo behavior were not changed by this investigation.

The host's Homebrew Node installations could not start because a shared simdjson library was missing during this run. Measurements used the official standalone Node 22.12.0 runtime in `/private/tmp`; no system runtime installation was repaired or modified.
