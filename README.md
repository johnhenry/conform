# GSS for Rust

A working constraint-layout library with a Rust stylesheet compiler and solver, a WebAssembly browser runtime, and a Vite integration. Native CSS handles typography, painting, and content layout; GSS supplies explicitly controlled geometry.

This is an experimental implementation inspired by [Grid Style Sheets](https://gss.github.io/), not an official release or a drop-in port of its historical engine. The npm and Cargo package names in this repository are local development packages, not published releases.

## Run the example

Prerequisites: Rust 1.93 or newer, Node.js 22.12 or newer, and npm.

```sh
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version 0.2.126 --locked
npm ci
npm run build
npm run dev
```

Open <http://127.0.0.1:4173>. Resize the composition, change the caption, or add another instance. Geometry is solved in Rust/Wasm; caption text wraps in the browser.

For a larger interactive example, open [Constraint Lab](http://127.0.0.1:4173/lab.html): six connected objects, all eight helpers, a live source editor, priority readouts, failure recovery, repeated flow regions, inline stylesheets, and executable Wasm checks. See the [demo guide](docs/demo-lab.md) for a feature map and test commands.

The build produces a native compiler in `dist/bin/` and a browser module in `dist/wasm/`. The pinned wasm-bindgen CLI version must match `Cargo.toml`. These generated artifacts are not committed.

## Compare with CSS + JavaScript

Open the [side-by-side comparison](http://127.0.0.1:4173/compare.html). Both versions use the same CSS Grid and accessible controls. Switch priorities, reserve more content space, require equal panels, or trigger an impossible budget. The page shows the actual policies and checks their results agree.

GSS loads only when requested. Run the local benchmark to compare hot API calls and resize-to-settle timings; the page separates those from activation time, source compilation, and actual Wasm artifact size. Results are browser/device-specific, and source-line counts are not development-time measurements. See the [comparison methodology](docs/browser.md#css-and-javascript-comparison).

## CSS-first layouts

Open the [CSS-first workspace](http://127.0.0.1:4173/workspace.html) for the recommended approach: CSS Grid handles placement while GSS negotiates panel widths. Switch priorities at 760px, then shrink below 720px to hand control back to a native container query.

```css
@layout .composition explicit {
  photo: one(> .photo);
  caption: one(> .caption);
  input photo.width;
  output caption.width;
  caption.width == photo.width;
}
```

`photo` is a local selector alias, not an ID. Inputs stay measured; only declared outputs are written. For Grid tracks, route a size output through `output sidebar.width as --sidebar-width`. Existing layouts can omit declarations to preserve inferred ownership. See the [CSS-first guide](docs/css-first.md) for activation guards, named constraints, custom properties, and compatibility.

## Collections and policies

Open the [collection workbench](http://127.0.0.1:4173/collections.html). Add, remove, reorder, or clear cards; inspect ownership; toggle a policy; and exercise measured extrema, strict zip pairing, adjacent relationships, and optional bindings.

```css
@layout .toolbar explicit {
  items: all(> .item);
  each(item in items) {
    output item.width;
    item.width >= 80px;
    item.width == 140px !strong;
  }
  sum(items.width) + max(0, count(items) - 1) * 12px <= root.width;
}
```

CSS supplies the 12px gap and native flow. See the [collection language reference](docs/language.md#collections-and-pairing) and [browser lifecycle APIs](docs/browser.md#collections-groups-inspection-and-batches). `npm run test:workspace` covers both newer demos.

## Author a layout

Write normal CSS alongside scoped layout rules:

```css
/* composition.gss */
.composition { display: grid; justify-items: center; gap: 1rem; height: 30rem; }
.photo { width: min(24rem, 100%); aspect-ratio: 3 / 2; }
.caption { text-align: center; }

@layout .composition positioned {
  photo: one(> .photo);
  caption: one(> .caption);

  photo.inline-size == min(24rem, root.inline-size - 2rem);
  photo.block-start == 2rem;
  center-inline(photo, root);
  below(caption, photo, gap: 1rem);
  center-inline(caption, photo);
  match-inline-size(caption, photo);
}
```

```html
<figure class="composition">
  <div class="photo">...</div>
  <figcaption class="caption">Somewhere worth getting lost.</figcaption>
</figure>
```

Each matching `.composition` is an independent region. `one()` requires exactly one matching element in that region. `positioned` explicitly permits absolute positioning of controlled coordinates; omitting it allows size constraints while retaining native flow.

Register the integration once:

```js
// vite.config.mjs
import { defineConfig } from 'vite';
import gss from '@gss/layout/vite';

export default defineConfig({ plugins: [gss()] });
```

Then import the stylesheet:

```js
// index.mjs
import './composition.gss';
```

For another local app, first build this repository and install it using `npm install /absolute/path/to/gss-rs`. The plugin compiles `.gss` with the native Rust executable and emits a CSS import plus automatic runtime registration. It handles hot reload, repeated roots, and removal. You do not need to initialize Wasm or call a solver in application code.

## Required rules and preferences

```css
@layout .workspace {
  panel: one(> .panel);
  panel.inline-size <= root.inline-size;
  panel.inline-size >= 12rem;
  panel.inline-size == 20rem !strong;
  panel.inline-size == root.inline-size / 3 !weak;
}
```

Unmarked equations and inequalities are **required**. Soft constraints use `!strong`, `!medium`, or `!weak`. Tiers are optimized separately: a large number of weak preferences cannot outweigh a strong preference. Previous measured geometry supplies a final, lower-priority stability objective. Numerical feasibility uses floating-point tolerances.

A failed solve does not partially apply a new result. Native sessions retain their last successful solution; browser controllers retain the last stable styles or restore the original CSS when no stable result exists. An impossible layout emits a structured diagnostic with a source location.

## Rust and CLI

```sh
cargo test --locked
cargo run --locked -- check examples/composition/composition.gss
cargo run --locked -- compile examples/composition/composition.gss -o /tmp/composition.json
cargo run --locked -- solve examples/composition/composition.gss examples/composition/snapshot.json
cargo doc --locked --no-deps --open
```

The Rust library exports `compile`, `solve`, `Session`, and the serializable model types. See the executable rustdoc example in `src/lib.rs` and [architecture](docs/architecture.md).

## Tests

```sh
npm run build
npm run check
npm run test:browser
npm run build:example
GSS_TEST_PRODUCTION=1 npm run test:browser
```

Browser tests use Chromium and WebKit. If they are not installed, run `npx playwright install chromium webkit` first. The tests exercise actual Wasm in both engines; screenshots go to `test-results/`.

## Documentation

- [Language reference](docs/language.md): grammar, helpers, units, priorities, and diagnostics.
- [Browser integration](docs/browser.md): automatic registration, manual API, no-build loading, lifecycle, and geometry boundaries.
- [Architecture and implementation](docs/architecture.md): compiler, solving semantics, Rust API, Wasm interface, and testing.
- [Compatibility and planned work](docs/limitations.md): implemented behavior versus future work.

## Current boundaries

The browser adapter supports horizontal left-to-right layouts with untransformed coordinates. Positioned bindings must be direct children. It diagnoses unsupported writing modes, transforms, ambiguous bindings, ownership conflicts, and browser CSS that prevents a solved value from being applied.

This version supports `one`, `all`, and `optional` bindings, explicit iteration/pairing, internal lengths, named policies, weights, and ownership inspection. It does not implement nested policy blocks, a full graphical debugger, legacy GSS syntax, automatic packing, or general nonlinear constraints. The Rust solver rebuilds a small linear program for each update; it is not yet an incremental Cassowary tableau. The compiler preserves ordinary CSS but does not yet lower constraint patterns into Grid or anchors. These limits are documented rather than silently approximated.

MIT licensed. The original GSS project provided the inspiration; this implementation uses [microlp](https://github.com/Specy/microlp) for linear optimization.

### Pure CSS comparisons

Open [three matched CSS/GSS layouts](http://127.0.0.1:4173/pure.html): a captioned image, equal navigation items, and prioritized panels. The first two favor native CSS; the third demonstrates declarative priorities as requirements change. See [comparison methodology](docs/pure-css.md) for scope and tradeoffs.

### Choosing CSS or GSS

See the [tested decision guide](docs/decision-guide.md) for genuine capability gaps, cases where native CSS is preferable, and reproducible browser probes. The [recovery design](docs/recovery-design.md) proposes CSS fallback, held outputs, and ordered alternatives; these recovery APIs are not implemented yet.

### Constraint Observatory

[Open the interactive constraint editor](http://127.0.0.1:4173/workbench.html): build relationships, edit priorities, reject impossible drafts, inspect compromises, and explore collection/lifecycle instruments. See the [guided tour and feature coverage](docs/observatory.md) and [architecture for optional packing, graph, and nonlinear solvers](docs/solver-extensions.md).
