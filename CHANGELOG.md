# Changelog

## Unreleased

The first release will be `0.1.0`. Nothing has been published to npm yet.

### Changed

- **`preview(fn)` is now `simulate(fn)` on layouts, scalar models and palettes (#12).** No alias remains. `simulate` and `transaction(fn, { name })` take the same synchronous callback and return the same candidate or failure from the same starting state. A simulation never commits values, rules, handles, history, diagnostics or notifications, including on rejection or throw. Nested, `async` and promise-returning callbacks throw, and the model passed to the callback is invalidated once the call returns, so a deferred edit cannot reach the live model. Handles created inside a rolled-back callback stay invalid; rule IDs may skip numbers. See [Editing state](docs/lifecycle.md#simulatefn-and-transactionfn--name-).
- **`Box` is replaced by `Rect` (#14).** New exported structural types `Point<T = number>`, `Size<T = number>` and `Rect<T = number>`. Layout bounds are a `Size`, resize patches `Partial<Size>`, edit patches `Partial<Rect>`, and object references are read-only `Rect<Expression>` with derived `left`, `top`, `right`, `bottom`, `centerX` and `centerY`. CSS lengths and other non-numbers are rejected as numeric geometry. The diagram extension reuses the exported `Point`. The core does not depend on Window Algebra.
- **Node.js 26 is the baseline (#13).** `engines.node` is `>=26.0.0` in `package.json` and the lockfile root; CI, the Pages deployment and the publish workflow run Node 26. Benchmark notes keep the runtime they were measured on.

### Added

- Publish setup: `publish.yml` (npm trusted publishing through johnhenry/workflows `npm-publish.yml@v1`, main is the release branch), a `workflow-lint` job, `publishConfig`, `bugs`, `keywords`, `author`, and `homepage` at `https://opensource.johnhenry.me/constrain/`. The package is no longer marked private. `AGENTS.md` documents the verification loop, definition of done and first-release checklist.

### Fixed

- The Verify workflow no longer fails when WebKit leaves `workspace.html` mid-load during the legacy redirect check.
