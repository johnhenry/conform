# Implemented behavior and future work

## Implemented

- Rust compiler, native CLI, public geometry model, and Wasm exports.
- Linear equalities and inequalities with strict priority tiers, subject to floating-point tolerance.
- Required-by-default semantics, explicit soft rules, and measured-value stays.
- Source-aware diagnostics, reported preference violations, transactional native updates.
- Top-level flow and positioned regions, `one()` bindings, helper expansion.
- Automatic browser registration, repeated instances, DOM/size observation, cleanup.
- Bounded intrinsic-size reconciliation, last-stable rollback, ownership diagnostics.
- Vite stylesheet imports and an inline-source browser loader.
- A public constraint studio and signal/collection instruments, plus historical composition, feature-lab, and CSS-first Grid regression fixtures with native/browser tests.
- Explicit read-only inputs, direct/custom-property size outputs, and named comparison constraints.
- Root minimum-width activation guards that release outputs below their threshold.

- DOM-order `all`/`each`, `sum`/`count`, measured collection extrema, `adjacent`, and strict `zip`.
- Internal nonnegative/signed length and scalar variables, typed CSS custom-property exports, and within-tier weights.
- Optional bindings, presence guards, flat named groups, synchronous batches, and ownership inspection.
- Required-prefix conflict context and limits on template expansion.

- Typed external inputs, virtual rectangles, and acyclic one-way controller connections.

## Not implemented

- Compatibility with historical CCSS/VFL syntax or implicit selector collection pairing.
- Arbitrary selector joins, implicit Cartesian products, `align` collection syntax, implicit virtual hoisting.
- A reusable graphical debugger, core drag API, or library-level undo/history API. The public demo implements numbered connectors, rule editing, enable/disable, residual feedback, drag-release, and application-state undo; `inspect()` is the core read-only inspection API.
- General nonlinear constraints, exact/general packing, disjunction search, or automatic collision avoidance in the core. The optional shelf planner can propose a non-overlapping arrangement for fixed-size rectangles, which GSS validates; failure does not prove infeasibility.
- Nested policy/iteration blocks, general boolean conditions, and layout blocks nested in container/media queries (flat named groups, optional presence guards, and root min-width activation are implemented).
- Full CSS units inside constraints or percentages with implicit reference boxes.
- Native CSS optimization/code generation for solvable Grid/anchor patterns.
- Incremental tableau reuse, connected-component partitioning, and core-solver background workers (the optional shelf planner runs in a worker).
- Root auto-height inference, nested positioned geometry, transforms, RTL/vertical writing modes.
- Browser-equivalent server-side text layout, native canvas/SVG adapters, or Taffy integration.
- Published npm packages, prebuilt native binaries for every platform, or a stable API guarantee.

## Migration from historical GSS

Use this as a new language/runtime, not a direct replacement script. Unmarked equations are required here; historical GSS defaulted to a soft strength. Bind elements explicitly with `one()` and declare positioned ownership. Units are dimension checked, strict inequalities are not approximated by a pixel offset, and ambiguous selectors fail instead of pairing implicitly.

The original [GSS project](https://github.com/gss/engine) remains useful design background. No claim is made that its historical browser tests or full source-language behavior have been reproduced.

## Recommended next slices

1. Improve root sizing and coordinate support with dedicated browser fixtures.
2. Extend the demo inspector with bounded minimal-conflict explanations and requested-versus-solved position markers.
3. Benchmark real editor interactions and optimize transport/solving based on evidence.
4. Extend flat policies and collection operations based on real application requirements.
5. Package reproducible releases and evaluate legacy syntax translation independently.
