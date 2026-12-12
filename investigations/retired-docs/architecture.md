# Architecture

## Modules

| Location | Responsibility |
| --- | --- |
| `src/model.rs` | Serializable program, geometry, expressions, diagnostics, solutions |
| `src/compiler.rs` | CSS extraction, layout grammar, validation, helper expansion |
| `src/solver.rs` | Affine lowering, priority optimization, transactional sessions |
| `src/lib.rs` | Rust API and wasm-bindgen exports |
| `src/main.rs` | Native compiler/check/solve CLI |
| `browser/index.mjs` | DOM measurements, ownership, observation, reconciliation |
| `browser/auto.mjs` | Inline source registration |
| `tooling/vite.mjs` | Portable Rust/Wasm build-time compilation and module lifecycle |

## Compiler

The compiler scans the stylesheet with awareness of balanced delimiters, quoted strings, and comments. It preserves native CSS outside top-level layout blocks. Constraint statements are parsed into a typed expression tree with source positions. Validation rejects unknown bindings/properties, incompatible dimensions, unsupported nonlinear operations, and excessive input sizes.

Helpers lower to the same expression representation as equations. Legacy programs carry format version `1`; programs using explicit access or activation carry version `2`. Collections, variables, groups, and non-default weights carry version `3`. Typed external inputs, signed-length/scalar variables, and virtual rectangles carry version `4`. The browser accepts versions 1–4 and rejects unknown versions; each program uses the highest version needed by any of its layouts. Source positions are byte offsets plus one-based line and character column, not generated-JavaScript locations.

## Solver

Each layout is solved independently. In explicit mode, output declarations determine owned variables and input geometry is substituted from a measurement snapshot. Legacy layouts infer ownership from referenced geometry. Derived edges and centers expand into affine expressions. Root geometry is always substituted as fixed input.

Required rules form the feasible system. Each optional rule receives a nonnegative error variable. Strong, medium, and weak weighted total error objectives are optimized in separate passes; each optimum is constrained while later objectives are solved. A final objective favors the measured values of owned variables. This preserves priority tiers without encoding them as large floating-point weights.

The optimizer is microlp, a pure Rust linear-programming implementation. This release rebuilds the LP for each solve. It does not claim Cassowary-style incremental tableau updates or partition a region into connected components. The browser updates regions reactively, which is separate from solver-level incremental optimization.

Residual normalization divides by the largest absolute variable coefficient. Variables are ordered deterministically. The solver checks feasibility and reports relaxed preferences in original expression units. Results remain subject to floating-point tolerance and measurement differences.

`Session::solve` and `Session::replace` commit only after success. An error leaves the prior layout/result available. Conflict diagnostics locate an early required rule that makes a prefix infeasible; they are not a complete or minimal explanation graph.

## Rust API

```rust
use gss_layout::{compile, solve, Rect, Snapshot};
use std::collections::BTreeMap;

let program = compile("@layout .card { image: one(.image); image.width == root.width / 2; }")?;
let snapshot = Snapshot {
    inputs: BTreeMap::new(),
    root: Rect { inline_size: 600.0, block_size: 400.0, ..Rect::default() },
    boxes: BTreeMap::from([("image".into(), Rect {
        inline_size: 100.0, block_size: 80.0, ..Rect::default()
    })]),
    rem: 16.0, em: 16.0,
    viewport_inline_size: 1200.0, viewport_block_size: 800.0,
};
let result = solve(&program.layouts[0], &snapshot)?;
assert!((result.boxes["image"].inline_size - 300.0).abs() < 1e-5);
// In a function returning Result<(), gss_layout::Diagnostic>:
Ok(())
```

The corresponding example in `src/lib.rs` is tested by rustdoc. Native callers can construct `Layout` and `Expr` values directly; solver validation still applies. Native consumers supply their own measurements and rendering. No DOM dependency exists in the solver.

## Wasm boundary

The generated module exports `compile_gss(source)` and `LayoutEngine`. Its constructor accepts serialized `Layout`; `solve(snapshotJson)` returns serialized `Solution`. `replace(layoutJson, snapshotJson)` is transactional. `last_solution()` exposes the last successful result. Source-aware errors cross as JSON diagnostics.

This version batches snapshots and results as JSON. It does not make per-variable browser calls from Rust. Typed-array transport, core-solver worker execution/cancellation, and a compiler-free runtime build are possible later optimizations, not implemented core features. The optional shelf planner already uses a cancellable worker; it does not run the core solver.

The adapter retains the last browser-stable result separately from the solver's most recent feasible result because intrinsic browser measurement may require several passes.

## Validation

Rust tests cover parser preservation, Unicode/diagnostics, units, helper expansion, priorities, many weak preferences versus a stronger one, cycles, immutable inputs, intrinsic heights, invalid values, and session rollback. Node tests cover loading, SSR safety, diagnostics, and the native compiler bridge. Real Chromium/Firefox/WebKit tests exercise the compiled example, dynamic content, resizing, instance insertion/removal, runtime compilation, fallback, and cleanup. Production builds are tested separately from development serving.

No performance advantage over native CSS or JavaScript solvers is claimed. Benchmark complete input-to-paint behavior before choosing this library for large or latency-sensitive layouts.

## Dynamic template expansion

Collections and policy blocks are typed Rust model data, not JavaScript source rewriting. `compiler::expand` lowers them to the existing primitive layout model for a supplied snapshot. Compile-time validation uses representative collection members and enabled groups so invalid bodies fail even when actual membership is empty. Expansion preserves source spans and prefixes identifiers with block/member context, checks zip cardinality, and enforces binding/constraint limits.

Native callers supply collection measurements under contiguous keys `@name/0`, `@name/1`, ...; no keys represents an empty collection. Optional measurements use the normal binding name when present and omit it when absent. Every declared external numeric input is supplied through `Snapshot.inputs`. Internal variable and virtual-rectangle measurements are optional and default to zero; a caller can supply the prior solved rectangle to preserve measured-value stays. The browser does that automatically. Set group `enabled` flags in the layout before native solve/replace; the browser controller exposes `setGroup`.

Expansion rebuilds the LP after membership or policy changes. It does not promise incremental tableau updates, stable member IDs across reorder, minimal conflict sets, or performance gains over CSS. Solution metadata carries expanded constraints and output targets for browser writes and inspection, plus typed numeric `values`. Virtual rectangles remain in `boxes`. See [typed inputs and connections](typed-values.md) for native migration details and the browser composition contract.

## Optional external algorithms

`extensions/` exposes cancellable worker runners and a revision-checked `commitInputs` boundary. Rust packing, quadratic, and local nonlinear algorithms live in the independent `extensions/rust` crate and `dist/geometry` Wasm artifact. ELK and Rapier use separate worker entry points and optional peer dependencies. No extension is imported by core GSS. See [models, limits and result semantics](solver-extensions.md).
