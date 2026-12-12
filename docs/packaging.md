# Local installation

This package is private and experimental. Use Node.js 22.12+, `npm ci`, and `npm run dev`.

Import the unified API from `@johnhenry/conform` or its equivalent `@johnhenry/conform/model` subpath. Both have TypeScript declarations. The JavaScript engine is a pinned package dependency; there is no separate global-variable API or browser controller. `/relationships`, `/affine`, `/compiler`, `/vite`, and `/auto` are no longer package exports.

Specialized runners remain under `/extensions`, `/extensions/geometry`, `/extensions/diagram`, and `/extensions/physics`. Geometry needs `npm run build:extensions` before packaging. Diagram and physics need their optional peer dependencies. Main model imports do not load those engines.

`npm run test:package` installs a real tarball into an isolated consumer and checks the new API, removed entry points, and production browser use. `npm run test:package:extensions` checks all five engines under a nested base path and restrictive CSP. The tarball includes optional geometry assets, so its size is not the main JavaScript download size.

Runner objects support `[Symbol.dispose]()` as well as explicit `dispose()`. Native `using` syntax or suitable transpilation/runtime support is required; see [runner disposal](solver-lab.md#automatic-runner-disposal). The installed solver test compiles using declarations to ES2022 before browser verification.
