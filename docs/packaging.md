# Installation and packaging

Install from npm: `npm install @johnhenry/constrain`. It needs **Node.js 26 or later** (`engines.node` is `>=26.0.0` in `package.json` and the lockfile root, and CI, the demo deployment and the publish workflow all run Node 26). Older Node versions are not tested. To work on the library, clone the repository and use `npm ci` and `npm run dev`. The README has a [table of the entry points](../README.md#entry-points).

Benchmark figures in [benchmarks](benchmarks.md) record the runtime they were measured on and are not updated when the baseline moves.

Import the unified API from `@johnhenry/constrain` or its equivalent `@johnhenry/constrain/model` subpath. Both have TypeScript declarations. The JavaScript engine is a pinned package dependency; there is no separate global-variable API or browser controller. `/relationships`, `/affine`, `/compiler`, `/vite`, and `/auto` are no longer package exports.

Specialized runners remain under `/extensions`, `/extensions/geometry`, `/extensions/diagram`, and `/extensions/physics`. Geometry needs `npm run build:extensions` before packaging. Diagram and physics need their optional peer dependencies. Main model imports do not load those engines.

`npm run test:package` installs a real tarball into an isolated consumer and checks the new API, removed entry points, and production browser use. `npm run test:package:extensions` checks all five engines under a nested base path and restrictive CSP. The tarball includes optional geometry assets, so its size is not the main JavaScript download size.

Runner objects support `[Symbol.dispose]()` as well as explicit `dispose()`. Native `using` syntax or suitable transpilation/runtime support is required; see [runner disposal](solver-lab.md#automatic-runner-disposal). The installed solver test compiles using declarations to ES2022 before browser verification.

## Standalone solvers

Run `npm run build:extensions` then `npm run pack:solvers` to generate private tarballs under `dist/packages/`. Install the desired .tgz file in a worker-capable bundler project. Use the same runner API with `@johnhenry/constrain-geometry`, `@johnhenry/constrain-diagram` or `@johnhenry/constrain-physics` as the import path. Each contains the shared runner and its own worker. Geometry includes the compiled module. Diagram pulls in ELK and physics pulls in Rapier. None requires the core. The combined package retains its original subpaths for compatibility.

Run `CONSTRAIN_STANDALONE=1 npm run test:package:extensions` to exercise all five problem families from these tarballs in a nested-path consumer.

The geometry build produces `constrain_geometry.js` and `constrain_geometry_bg.wasm` under `dist/geometry/`. The package file list includes only current geometry outputs and metrics. Use `CONSTRAIN_PACKAGE_ONLINE=1` to allow the extension consumer test to use normal registry caching instead of preferring offline installs.

`npm run test:package:windows` installs the tarball into a scratch project, first without Window Algebra (the adapter's own parts and the core must work) and then with it: Node imports, a strict TypeScript consumer and a production bundle in a browser. See [linked floating windows](window-algebra.md#versions) for the supported versions.
