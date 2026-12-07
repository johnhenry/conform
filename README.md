# GSS for Rust

A Rust compiler and linear constraint solver, a WebAssembly browser adapter, and Vite integration. CSS handles ordinary layout and painting. GSS handles explicitly owned geometry when changing relationships and competing preferences justify a solver.

Experimental: not an official release of historical [Grid Style Sheets](https://gss.github.io/) or a compatible drop-in replacement. Packages are local development packages, not published releases.

## Run the site

Prerequisites: Rust 1.93+, Node.js 22.12+, and npm.

```sh
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version 0.2.126 --locked
npm ci
npm run build
npm run dev
```

Open [the rebuilt demo site](http://127.0.0.1:4173/). The site contains a native CSS comparison, an editable constraint studio, collection/measurement instruments, typed-value connections, and an architecture guide.

The studio supports all eight helpers, strengths and weights, drag-release and keyboard preferences, numbered relationship connectors, in-place rule edits, enable/disable, custom gap/padding, object changes, undo, per-rule residuals, diagnostics, source export, and explicit hold/CSS draft recovery. Enable **Plan first** to load a shelf-planning worker. Its candidate is translated into required linear separation choices, solved in Rust, then checked against rendered geometry.

The planner is a bounded heuristic, not an optimal packing solver. No fit means **unknown**, not proven infeasible. The worker is optional; it never writes DOM styles. Application-level draft recovery is not a new core recovery API. See [site architecture](docs/site.md).

## When to use it

Use native CSS for Grid/Flex distribution, shared tracks, intrinsic sizing, responsive adaptation, and fixed formulas. Consider GSS for user-configurable graphs of linear relationships, priority optimization, and explicit conflict reporting. Source brevity alone does not justify the runtime cost. See the [tested decision guide](docs/decision-guide.md).

```css
@layout .card explicit {
  photo: one(> .photo);
  caption: one(> .caption);
  input photo.width;
  output caption.width;
  caption.width == photo.width;
}
```

`photo` is a local selector binding. Inputs remain measured; only outputs are written. Route a solved size through a CSS custom property with `output sidebar.width as --sidebar-width;`. Declarations are optional for legacy inferred ownership; explicit ownership is recommended.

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

CSS supplies the gap and flow. Collection cardinality and empty aggregates are explicit. See the [language reference](docs/language.md).

## Integration

```js
// vite.config.mjs
import { defineConfig } from 'vite';
import gss from '@gss/layout/vite';
export default defineConfig({ plugins: [gss()] });
```

```js
import registration from './layout.gss';
await registration.ready;
// registration() disposes all instances and restores owned styles.
```

These imports assume a local link/workspace installation of this repository. The build creates the native compiler under `dist/bin` and Wasm under `dist/wasm`; generated artifacts are ignored. The wasm-bindgen CLI version must match Cargo.toml.

Module APIs include `configure`, `compile`, `compileAndRegister`, `register`, `mount`, and `connect`. Controllers expose `setInputs`, `refresh`, `dispose`, `setGroup`, `batch`, and `inspect`. See the [browser API](docs/browser.md), [CSS-first ownership guide](docs/css-first.md), and [limitations](docs/limitations.md).

## Verification

```sh
npm run check
npm run test:css
npm run test:site
npm run test:typed
npm run build:example
GSS_TEST_PRODUCTION=1 npm run test:site
npm run build:fixtures
GSS_TEST_PRODUCTION=1 npm run test:typed
```

Install Playwright browsers with `npx playwright install chromium webkit` if needed. The new site's production output is `site/dist/`.

Earlier exploratory pages are retained only under `tests/fixtures/composition/` to preserve regression coverage. They are not part of the new site's output. Run `npm run dev:fixtures -- --port 4180` to inspect them. Their existing browser suites remain in CI; `npm run build:fixtures` prepares their production output.

Native CLI example:

```sh
cargo run --locked -- check tests/fixtures/composition/composition.gss
cargo run --locked -- compile tests/fixtures/composition/composition.gss -o /tmp/composition.json
cargo run --locked -- solve tests/fixtures/composition/composition.gss tests/fixtures/composition/snapshot.json
```

## Architecture and roadmap

- `src/`: Rust parser, model, compiler, and linear solver.
- `browser/`: measurement, ownership, events, and reconciliation.
- `planners/`: optional DOM-free planning algorithms; currently one shelf heuristic.
- `site/`: the rebuilt site and worker adapter.
- `tests/fixtures/`: historical regression surfaces, separate from the site.

[Documentation index](docs/README.md) · [Core architecture](docs/architecture.md) · [Optional solver architecture](docs/solver-extensions.md) · [Proposed core recovery policies](docs/recovery-design.md)

The optional planner demonstrates the integration boundary. General nonlinear solving, exact packing, and edge routing remain separate future extensions, not capabilities of the current core.

## Typed inputs and virtual geometry

The studio now updates position preferences with `controller.setInputs()` without recompilation. Version 4 adds virtual rectangles, signed lengths, unitless numeric outputs, and typed, cycle-checked `connect()` links between controllers. Explore [the signal demo](http://127.0.0.1:4173/#signals) and [the full API guide](docs/typed-values.md).
