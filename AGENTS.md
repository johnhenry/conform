# Agent playbook

`@johnhenry/constrain` is a JavaScript library of relationship models: owned property references, affine constraints solved with Kiwi, layout/scalar/palette models that share one lifecycle (`transaction`, `simulate`, history, snapshots), and optional specialized solvers (geometry in Rust/WASM, diagram with ELK, physics with Rapier) behind worker runners. One package, Node >= 26, `node:test`. The core (`model/`) is plain JavaScript with hand-written `.d.mts` declarations and one runtime dependency (`@lume/kiwi`). It must stay free of any dependency on `@johnhenry/window-algebra`; only the structural geometry types (`Point`, `Size`, `Rect`) are shared by convention. The demo and docs site lives in `site/` and is deployed to GitHub Pages by `pages.yml`.

`CLAUDE.md` in this directory is a symlink to this file.

## The verification loop (before every push)

1. `npm ci`, then `npm run build:extensions`. It needs `cargo` and `wasm-bindgen` 0.2.126 (`cargo install wasm-bindgen-cli --version 0.2.126 --locked`, or the release tarball as in `pages.yml`). Without them, skip this and everything that reads `dist/geometry/`, and rely on CI.
2. `npm run build` (the Vite demo), `npm run check:branding`.
3. `npm run check`: `tsc --strict` over `tests/signatures.types.mts` (its `@ts-expect-error` lines must fail to compile), then every `tests/*.test.mjs` with `node --test`. Nothing in it skips.
4. `npm run test:package` (packs a real tarball, installs it into an isolated consumer, runs the types and a production browser check) and `npm run test:package:extensions`. Then `npm pack --dry-run`: only `model/`, `extensions/*.mjs|*.d.mts`, `dist/geometry/constrain_geometry*` and `metrics.json`, `docs/*.md`, `docs/migration/*.md`, `LICENSE`, `README.md`, `THIRD_PARTY_NOTICES.md` and `tooling/package-check.mjs` should ship. `prepack` fails when the WASM build is missing.
5. Browser suites (`npm run test:browser`, `test:guides`, `test:css`, `test:affine:browser`) run Chromium, Firefox and WebKit. On a shared machine run only the affected script, one at a time, for example `node tests/relationships-browser.mjs` (`tests/sync-browser.mjs` runs the sync host and followers over a real BroadcastChannel in two pages). CI runs the full matrix, including a second pass with `CONSTRAIN_TEST_PRODUCTION=1`.
6. Rust changes: `cargo fmt --manifest-path extensions/rust/Cargo.toml --check` and `cargo clippy --manifest-path extensions/rust/Cargo.toml --all-targets -- -D warnings`.
7. Commit, push, open or update the PR, then poll `gh pr checks` until the checks exist and finish. An empty list right after a push is not success.

CI is `.github/workflows/ci.yml` (workflow name **Verify**): the whole gate as one job, plus a `workflow-lint` job that calls johnhenry/workflows' `workflow-lint.yml@v1`. It is not split onto the family's `ci.yml@v1` because that has no inputs for a Rust toolchain, wasm-bindgen or browser installs. Keep the Node version in `ci.yml`, `pages.yml` and `publish.yml` equal to the `engines.node` major (26); `workflow-lint` fails the build when `publish.yml` drifts.

## Repo-specific gotchas

- **`preview` was renamed `simulate` before publication, with no alias.** `simulate(fn)` and `transaction(fn, { name })` share one implementation in `model/lifecycle.mjs`; a simulation restores state, history, diagnostics (`trace.last`) and never notifies. The callback receives a guarded view of the model that throws after the call returns, so a deferred edit from an async callback cannot land. Rule IDs are never reused: a handle created in a rolled-back callback must stay invalid forever, so do not restore the ID counter on rollback (an earlier attempt did, and a stale handle then removed the wrong rule). The ordinary word "preview" in the UI and Vite's `preview()` server are unrelated and stay.
- **`Box` was replaced by `Rect`.** `Point`, `Size` and `Rect` default to `number`. Symbolic references are `Rect<Expression>` plus derived edges and centers. Numeric geometry rejects CSS lengths, numeric strings and non-finite values. Every exported type needs an entry in `tooling/type-guide.mjs`, and the names must be unique across entry points (`tests/api-reference.test.mjs`).
- **Public type declarations carry `/// <reference lib="esnext.disposable" />`** so `[Symbol.dispose]` types resolve for consumers on an ES2022 target. This is why JSR cannot take the package yet (see Releases).
- **`dist/` and `target/` are gitignored build output.** The packed tarball is built from them; nothing in `dist/` is committed.
- **`THIRD_PARTY_NOTICES.md` is generated** by `npm run licenses` (needs `cargo fetch --locked`). CI fails if it drifts.
- **Browser tests must wait for a page's final readiness signal, not its first element.** `workspace.html` renders its cards and then awaits a worker round trip (top-level `await` in `site/editor/index.mjs`) before it assigns `globalThis.workflow`; Start and Solver lab assign `apiDemo` and `solverLabs` the same way. Navigating away before that signal aborts a module worker and module script, which WebKit reports as the page error "Importing a module script failed" (the red Verify run on 2026-12-13, and again after an earlier `#canvas [data-id]` wait proved too early). `tests/demo-shell-browser.mjs` has one `ready(page, label)` helper that waits for `load`, the signal and network idle; use it after every navigation, and give any new async page a global signal.
- **Rule IDs are never reused, and the pure core keeps them that way.** The core state carries `sequence` (the highest ID ever issued) because a snapshot only holds the surviving rules; `restoreSnapshot` takes it as an internal `sequence` option (no module-global state) so a restored model continues after it. Neither the core nor the instance burns an ID on a plain rejected `add` or `replace` (no handle escapes). The instance does burn the IDs of rules added inside `simulate` or a transaction that later rolls back, because the callback held the handles; the core has no such handle, so a replay would number rules differently. Recorded `add` and `replace` commands therefore carry `assign` (the IDs the live model assigned), the core raises its counter to match through an internal symbol hook (`RAISE` in `model/internal.mjs`), and replay is exact. Never restore the ID counter on rollback.
- **Recipes may carry add-time checks, and the core runs them.** `inside` (item fits) and `span` with `order: 'fixed'` (members already in listed order) attach checks with `checked()` in `model/expressions.mjs`; a check is `{ low, high, message }` with a string template (`{low}`, `{high}`). `add`/`replace` run `enforceChecks` on required rules before assigning IDs and reject with `infeasible`. `portableRules` carries the checks as data on the portable rule (`checks`), and `reduce` runs them with `failedCheck` when the command applies, so the instance and the core agree (`tests/core-checks.test.mjs`). They are never stored in a snapshot's rules and are stripped from recorded accepted commands (a rejected attempt keeps them so its replay refuses for the same reason).
- **Recording, commands and sync read the lifecycle through one hook.** `model/lifecycle.mjs` emits events (`op`, `transaction`, `gesture`, `travel`, `attempt`) to observers registered under the `OBSERVE` symbol, and computes nothing while there are none. `model/entries.mjs` turns an event into a log entry (shared by `recordEdits` and `hostSync`); `model/replay.mjs` holds the recording format, the history cursor, bug reports and redaction. A recording must never replay to a wrong state: anything a command cannot express (`resize`, `addObject`, `deleteObject`, `reset`, an unreadable reference target, an undo past the start, edits made while paused) rebases the log onto the live model instead. A new mutation on the models needs an `observe.mjs` `commandOf` case or it rebases. `entryFromEvent`, `createCursor` and `originOf` are internal: the entry points export only what `tooling/api-reference.mjs` documents.
- **The pure core builds on the live models.** `model/core.mjs` restores a model, runs a `transaction` and reads the snapshot back, so a model change shows up in the core automatically; `tests/core.test.mjs` runs one scenario on the instance, `simulate` and `reduce` and must stay green. Benchmark with `npm run bench:core` before moving any interactive path onto it.

## Definition of done

A change is done when all of the following hold, not just when tests pass:

- A failing test came first and now passes; a bug fix has a regression test.
- Public changes are in the declarations (`model/index.d.mts`, `model/nonlinear.d.mts`, `model/recipes.d.mts`, `model/core.d.mts`, `extensions/*.d.mts`), in `tooling/api-reference.mjs` (the method reference, generated into the API page), in `tooling/type-guide.mjs` for new types, and in the relevant guide under `docs/`. `tests/api-reference.test.mjs` fails when they drift.
- Anything the feature does not do is stated in the README or the reference entry.
- Demo changes are checked in a real browser with the affected suite.
- `CHANGELOG.md` has an entry under `## Unreleased`.
- Verify is green, and `workflow-lint` too.

## Non-goals

A dependency on `@johnhenry/window-algebra` from the core. CSS length parsing or measurement (callers resolve units and pass numbers). A global-variable or controller API.

## Releases

Main is the release branch. `.github/workflows/publish.yml` (skipped until the repository variable `NPM_PUBLISH_READY` is `true`) calls `johnhenry/workflows/.github/workflows/npm-publish.yml@v1` on every push to `main` (and `workflow_dispatch`). It runs the full gate (WASM build, strict types, units, the three-engine browser suites, packed-consumer tests), checks `npm view @johnhenry/constrain@<version>`, publishes with `--provenance --access public` only when that version is not on npm, then creates the tag `v<version>` and a GitHub Release. Nobody tags or creates releases by hand. To release: bump `version` in `package.json` (and the lockfile root), move `## Unreleased` entries under a dated heading in `CHANGELOG.md`, and merge to `main`.

The gate runs inside the reusable workflow, not in a preceding job, because the tarball needs the `dist/geometry/` build produced in the same workspace. It installs the wasm target and wasm-bindgen with shell lines in `gate-commands`; keep that version in step with `ci.yml`, `pages.yml` and `extensions/rust/Cargo.lock`.

npm trusts one repository and one workflow filename per package. Never rename `publish.yml` without re-running `npm trust`.

### JSR (not prepared)

window-algebra ships a `jsr.json` with `@ts-self-types` headers. Constrain does not, on purpose: `npx jsr publish --dry-run` rejects `model/index.d.mts` (`banned-triple-slash-directives`) because of the `/// <reference lib="esnext.disposable" />` line above, and the extension entries depend on generated WASM and optional peer dependencies that JSR cannot see from a clean checkout. To revisit: replace the directive with documented `lib` guidance for consumers, then add a `jsr.json` for the core entries (`.`, `./model`, `./nonlinear`, `./recipes`, `./core`, `./recording`, `./commands`, `./sync`) with `"imports": { "@lume/kiwi": "npm:@lume/kiwi@0.4.4" }` and a `@ts-self-types` header in each of those `.mjs` files.

### First release checklist (nothing is published yet; the first release is `0.1.0`)

`package.json` already says `0.1.0`. The publish job is skipped (`if: vars.NPM_PUBLISH_READY == 'true'`) until the owner opts in, so `main` stays green before the package exists. In order:

1. **Hand-publish a `0.0.0` placeholder to create the package name.** Trusted publishing cannot create a new package. From a checkout, temporarily set `version` to `0.0.0` (do not commit it), run `npm run build:extensions` (the placeholder must pass `prepack`), then `npm publish --access public` logged in to the `johnhenry` scope with 2FA. Restore `0.1.0` afterwards.
2. **Set the trusted publisher:** `npm trust github @johnhenry/constrain --repo johnhenry/constrain --file publish.yml --allow-publish`.
3. **Enable the workflow:** `gh variable set NPM_PUBLISH_READY -b true -R johnhenry/constrain`. Then run `workflow_dispatch` on Publish to npm (or push to `main`). The workflow sees `0.1.0` missing from npm, runs the gate, publishes with provenance and tags `v0.1.0`.
4. `repository.url` must stay `git+https://github.com/johnhenry/constrain.git` (provenance compares it to the publishing repo). `homepage` is `https://opensource.johnhenry.me/constrain/`, which must be live on the opensource site before announcing. The GitHub Pages demo at `https://johnhenry.github.io/constrain/` stays as the live demo.
5. Before step 3, run the whole loop above, then `npm pack --dry-run` and `npm publish --dry-run`.
6. Afterwards: check the provenance badge on npmjs.com, and install the tarball into a scratch project to import each `exports` entry and its types.
