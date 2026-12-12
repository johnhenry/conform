# Portable local package

The npm package is still private and unpublished. These instructions produce a local tarball for evaluation; they do not publish to a registry.

## Build and pack from the source checkout

```sh
npm ci
npm run build
npm run build:extensions
npm run licenses
npm pack
```

The README lists Rust and wasm-bindgen prerequisites for this source build. `npm run licenses` reads downloaded Cargo license files; after dependency updates use `cargo fetch --locked` first. The prepack check fails if required generated artifacts or dependency notices are absent.

The allowlist includes `relationships/` (the pure JavaScript API, types, and explicitly optional affine wrapper), the browser adapter and types, Wasm module and glue, compiler/Vite tooling, documentation, and license notices. It excludes native executables, test fixtures, the demo site, and build caches. Wasm is included despite being gitignored. This avoids shipping a macOS executable to a Linux or Windows consumer.

## Install into an application

```sh
npm install /absolute/path/to/gss-layout-0.1.0.tgz
```

The consuming application needs Node 22.12+ for the tooling and its own Vite installation. It does not need Rust, wasm-bindgen, or GSS installation scripts. The `build` script in the source package is a contributor command, not an installation step inside `node_modules`.

```js
// vite.config.mjs
import { defineConfig } from 'vite';
import gss from '@gss/layout/vite';

export default defineConfig({
  base: '/application/',
  plugins: [gss()],
});
```

```js
import registration from './layout.gss';
await registration.ready;
// Check diagnostics; ready also resolves on a reported layout failure.
// Call registration() when the application no longer needs these layouts.
```

The plugin's build-time compiler runs the packaged Rust/Wasm module under Node. `compileFile(path)` from `@gss/layout/compiler` uses the same portable path. Native compilation remains available with `compileFile(path, { binary: '/path/to/gss' })` or `gss({ binary: '/path/to/gss' })`. The standalone native CLI is built separately in the source checkout.

Vite bundles the runtime and emitted Wasm asset. Direct browser integrations must preserve the `browser/` and `dist/wasm/` relative paths or configure their Wasm URL; see [browser integration](browser.md). For initial typed inputs, use the explicit-registration recipe there rather than auto-registering and then mounting a second controller.

## Verification

`npm run test:package` creates a fresh temporary application, installs the real tarball with scripts disabled, compiles through the installed module, and builds with its installed Vite. It serves the production build from `/audit/` and checks layout, policy changes, focus, asset URLs, and cleanup in Chromium, Firefox, and WebKit. The fixture uses only package imports and has no checkout symlink. It also uses a prototype-shaped binding name to cover generated-module serialization.

The package test uses npm's populated local cache for tooling dependencies. It is a clean application integration, not a demonstration that all dependencies can be installed without a cache or network. Generated reports live under `test-results/` and are uploaded by CI. The local audit passed on macOS ARM64 with Node 22.12.0 and 26.7.0; other operating systems remain verification gates in the [release-readiness report](release-readiness.md).

Optional extension entry points and their geometry Wasm are included in the tarball. ELK and Rapier are optional peer dependencies, not bundled into core: consumers install the matching peer only when using its adapter. Worker assets require a compatible bundler. The laboratory uses Vite; core-only consumers do not download extension engines.

`npm run test:package:extensions` additionally installs the optional engines into a fresh tarball consumer, builds package-imported workers under `/nested/solvers/`, and runs all five families with an HTTP CSP on both the page and worker assets. See [the exact tested policy and limits](solver-extensions.md#installed-package-and-csp-verification).

The isolated consumer test uses the npm cache by default. If registry metadata is absent, run `GSS_PACKAGE_ONLINE=1 npm run test:package` to allow dependency resolution from the registry; install scripts remain disabled.
