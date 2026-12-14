# Compatibility between Constrain and Window Algebra

Neither core imports the other. `@johnhenry/constrain/window-algebra` is structural (it never imports Window Algebra) and Window Algebra knows nothing of Constrain, so a change in one can break the other without either repository's own tests noticing. The compatibility matrix ([#16](https://github.com/johnhenry/constrain/issues/16)) installs real builds of both into a throwaway consumer and checks them against each other.

## Run it

```bash
node tooling/compat-matrix.mjs                         # packed dev Constrain and published 0.1.0 (the older release, for the `unsupported` rows), against published and development Window Algebra, and none
node tooling/compat-matrix.mjs --json report.json      # also write every version, commit ID and check
node tooling/compat-matrix.mjs --constrain dev --window-algebra published,main,feat/some-branch
WINDOW_ALGEBRA=/path/to/checkout node tooling/compat-matrix.mjs
node tooling/compat-matrix.mjs --composition           # the optional composition matrix (below)
node tooling/compat-matrix.mjs --keep                  # keep the consumers for inspection
```

It needs Node 26, `npm` with network access and, for a development Window Algebra, `git`. Both repositories are public; no token is involved. `--constrain` takes `dev` (an `npm pack` of this checkout), `latest` or a published version; `--window-algebra` takes `published`, a version, `none`, `path:/checkout` (or `WINDOW_ALGEBRA`) or a git ref cloned from `johnhenry/window-algebra` (`main` is `dev`). The dev tarball is packed with `--ignore-scripts` (the WASM build `prepack` demands is the geometry extension's, which this matrix does not use). The report records the exact versions, the commit IDs of anything built from a checkout, the tarball digest and the registry integrity of anything published.

In CI it is the **Compatibility** workflow (`.github/workflows/compat.yml`): run it by hand (`workflow_dispatch`, with the Window Algebra ref to test), or set the repository variable `COMPAT_MATRIX` to `true` to run it on a weekly schedule and on pushes that touch the adapter. It is not part of **Verify**, so a Window Algebra change cannot turn this repository red unasked, and it uploads the JSON report as an artifact.

## What it checks

Each combination is its own consumer with only those packages installed.

- **Runtime exports match declarations**, for every entry point of each package that has an `import` and a `types` condition (browser-only entries are skipped without a DOM): the names `import()` returns and the value names the installed `.d.mts` declares are the same set, both ways.
- **Strict types** (`tooling/compat/types.mts`, `tsc --strict`): numeric `Rect` assignability in both directions with no conversion; a Window Algebra `Placement` (which may be `"center"` or a CSS length) is not a numeric Constrain `Rect`; a symbolic `Rect<Expression>` is not a numeric rectangle and the reverse; handler parameters are inferred (`wm.subscribe`, `layout.subscribe`); callback signatures reject a non-function. The `@ts-expect-error` lines must fail to compile.
- **The adapter against the manager**: linking and repeated edits from both sides, simulation (`connection.preview`, Window Algebra's `simulate`, changes nothing and agrees with the committed result), rollback and a refused edit (state and log untouched, a `conflict` with a reason), undo and redo of a link edit and its placements together, serialization (`serialize`, a fresh manager, `connection.restore`, a malformed string), `replay`, right-to-left, a cancelled edit session, a stale link handle and disposal (idempotent, then `disposed`).
- **This release's features** (persistent snap, groups): a group defined by predicate, a window closing, a snap controller proposing and disposing.
- **Independent installs**: Constrain without Window Algebra (the adapter still loads and says what is missing) and Window Algebra without Constrain.

## Unsupported is not a regression

A check reports one of `pass`, `fail`, `unsupported` or `skipped`. Only `fail` makes the exit code 1.

`unsupported` is decided **by comparing versions and nothing else**: never by reading an error message, never by testing whether an export exists. `tooling/compat/classify.mjs` holds a table of the first published release that has each capability (the Window Algebra extension-data slot is `0.3.0`; the `window-algebra` entry, the previous value passed to a listener and the declared peer range arrived in Constrain `0.2.0`). For each capability:

- A **published** build older than the capability's first release is `unsupported` for it, and the report says which versions it compared (`window-algebra 0.2.0 is a published release older than 0.3.0, where the extension-data slot arrived`). Published Constrain 0.1.0 therefore has `unsupported` adapter checks, while 0.2.0 and later are expected to have them.
- A **development** build (this checkout packed with `npm pack`, a Window Algebra git ref or a checkout) and any release at or past the capability's version is *expected* to have it. A build that lacks what its version says it has is a `fail`: a development build missing a feature cannot excuse itself as old.
- The **peer range** is the documented support. A Window Algebra outside the range Constrain declares (`^0.3.0`) is `unsupported` for the peer-range check, and a check that fails between the two in such a combination is reported `unsupported` with the failure and the range in the detail. Inside the range a failure is a `fail`.

When a release ships a capability, set its `since` in `classify.mjs` (use `null` for one that no published release has yet); from then on that release and every later one must have it. `tests/compat-classify.test.mjs` holds the rule.

## The composition matrix

`--composition` is a separate, optional matrix for the ecmanim adapter ([#30](https://github.com/johnhenry/constrain/issues/30), [johnhenry/ecmanim#200](https://github.com/johnhenry/ecmanim/issues/200)), staged independently of the Window Algebra checks. For core only, Window Algebra only, ecmanim only, core with each, and all three, it installs the packed Constrain and checks, in a fresh process with a resolve hook that records every package a module graph touches, that importing one package does not load an unrelated peer (`@johnhenry/constrain` loads none, `@johnhenry/constrain/window-algebra` does not load Window Algebra, Window Algebra and ecmanim load no Constrain), and that every combination's entries bundle for a browser with esbuild. Node versions: Constrain requires Node 26 or later (`engines.node`), so the matrix runs the Node it is started with; run it again under another Node to cover it. Pinned geometry fixtures for ecmanim sit with that adapter's own tests (`tests/fixtures/`); this matrix distinguishes a version incompatibility (a check that passed against one release and fails against another) from a font or renderer difference (those are measured by ecmanim's own tolerance, not here) by never measuring text.
