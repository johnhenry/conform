# Demo pages

The public demonstration lives in `site/`, built through `tooling/site.config.mjs`. The home page focuses on the JavaScript API; the comparison, language reference, and optional laboratory remain separate pages. `npm run dev` serves the new site; `npm run build:example` emits only `site/dist/`.

## Shared demo workspace

All four public pages use the same header, navigation, footer, theme, content width, and focus treatment. The active page is identified with `aria-current="page"`; each page also has section links and a keyboard skip link. Navigation renders into HTML through `tooling/demo-shell.mjs` during both development and production, so it works without client JavaScript. `site/demo.css` owns the shared theme and shell; page styles retain only their specialized layouts and visualization rules.

The four pages are JavaScript API (`/`), Engine comparison (`/editor.html`), Solver lab (`/extensions.html`), and GSS reference (`/studio.html`). Shared context text distinguishes the JavaScript-only API from experiments that load optional or historical engines. Page navigation stays ordinary browser navigation; existing URLs, anchors, and the comparison editor's local storage continue working.

`npm run test:demo-shell` verifies navigation, active states, section targets, keyboard access, theme consistency, mobile overflow, and no-JavaScript navigation in Chromium, Firefox, and WebKit. Set `GSS_TEST_PRODUCTION=1` after `npm run build:example` for built-output verification.

## JavaScript-first home page

`/` now demonstrates `@gss/layout/relationships`: a draggable/resizable pair using direct model-object references, visible method calls and accepted values, undo/redo, rejected alignment and deliberate recovery, and a separate shared-width allocator. The optional affine example dynamically imports `@gss/layout/affine` only on demand. It is JavaScript-only, with unique/tied/tolerance cases and a fresh-versus-session replay. The migration deliberately accepts the documented tolerance and equal-cost coordinate differences; the home page never loads Wasm. The graph solver is shared with the comparison page; there is no duplicate demo-only implementation.

`/editor.html` retains the matched JavaScript/GSS editing comparison. `/studio.html` retains the previous GSS-language home page, instruments, and planner. `/extensions.html` remains the explicitly optional solver laboratory. Navigation distinguishes these roles. The new home page is covered by `npm run test:relationships` in Chromium, Firefox, and WebKit, including keyboard/pointer interaction, cancellation, recovery, undo, no-Wasm loading, and mobile overflow. Its code snippets and semantics are documented in [the public API guide](relationships.md).

## Reference studio experience (`/studio.html`)

1. **Overview and CSS comparison:** a native Flexbox example, available without JavaScript, establishes the default choice.
2. **Studio:** add/remove objects and arbitrary pair relationships; use all geometry helpers, ratios, strengths, and weights; edit position preferences by keyboard or drag-release; undo; introduce contradictions; choose hold/CSS draft recovery; export generated source and inspect ownership.
3. **Instruments:** collections, each/adjacent/zip, sum/count, measured min/max, internal variables and CSS-variable outputs, weighted preferences, groups, batches, optional presence, activation, refresh/disposal.
4. **Architecture:** explains the planner boundary and links to the solver laboratory.
5. **Solver laboratory (`/extensions.html`):** editable models, actual worker execution, SVG previews, difficult-case presets, cancellation, deadline controls, retained accepted previews, and validated result-to-GSS scenes for all five families. See [extension contracts](solver-extensions.md).

The studio intentionally exposes generated source rather than arbitrary source execution. Legacy source-editing and loader/ownership regression surfaces remain test fixtures. It is not a replacement for all language conformance tests.

## Optional planner contract

`planners/shelf.mjs` is a DOM-free fixed-orientation shelf heuristic. The page lazily imports a worker adapter only when **Plan first** is enabled. The worker receives finite dimensions, identifiers, a root extent, and an input revision. It returns `feasible`, `unknown`, or `invalid-model`, a revision, placements, and diagnostic text. It does not claim optimality or mathematical infeasibility.

The adapter terminates superseded workers and imposes a 1500ms wall-clock limit. The studio rejects obsolete revisions. If an input revision changes during browser reconciliation, the superseded registration is released before the next draft runs; its output cannot become the held snapshot. Successful candidates retain measured widths/heights and become pairwise required separation choices plus preferred coordinates. Rust preflight checks the combined user/planner constraints. Only the browser adapter applies output styles; the page then checks rendered separation again with a small rounding tolerance.

The chosen ordering stays fixed during linear refinement. If user rules contradict that ordering, the draft is rejected; the demo does not search alternative shelf orderings or automatically weaken rules. The planner measurements describe the currently rendered sizes, which may come from a previously committed GSS solution. They are not a simulated no-GSS intrinsic-layout pass.

## Failure and ownership

Preflight failures do not replace the active controller. Hold retains its committed output; CSS recovery disposes it and restores native styling. An initial failure has no snapshot and uses CSS. A rendered failure attempts the prior compatible program under hold, otherwise releases. Membership changes invalidate the old program. Diagnostics distinguish planner uncertainty from linear infeasibility.

These are application policies, not newly exported recovery options in the library. The snapshot adapter is deliberately scoped to an untransformed, unpadded stage with direct children. Runtime event handlers continue to surface browser geometry failures. Holding does not assert that historical geometry satisfies current measurements.

## Verification and fixtures

`npm run test:site` exercises development and `GSS_TEST_PRODUCTION=1 npm run test:site` exercises built output. Tests include lazy worker loading, non-overlap geometry, hard conflicts, hold/CSS recovery, all helper choices, keyboard/focus, pointer-release editing, membership, rapid revision changes, instruments, narrow viewports, and JavaScript-disabled native CSS.

Planner unit tests cover dimensions, bounds, pairwise gaps, identifiers, empty inputs, invalid input, and unknown/no-fit semantics. They do not establish globally optimal packing. Screenshots are stored in `test-results/`; there is no claim of a complete accessibility audit.

The old site lives under `tests/fixtures/composition/` and is built with `npm run build:fixtures`. Its tests retain their names and run against a separate fixture server. `npm run dev:fixtures -- --port 4180` is for regression inspection only.

## Live values and virtual regions

The studio generates named external inputs for target positions and the safe-area inset, and paints a solver-owned virtual rectangle through CSS-variable exports. Position edits call `setInputs()` on the existing controller. The signal instrument demonstrates scalar and signed-length outputs, explicit input initialization, one-way connections, and cycle rejection. See [typed-values.md](typed-values.md).

## Relationship inspector

The studio renders numbered connectors over current browser geometry. Click a connector or the corresponding rule button to highlight its endpoints and load it into the editor. Save changes to replace that rule; cancel to return to adding rules. Gap/padding, strength, and soft-rule weight are editable. Disable/enable preserves a rule for comparison, remove deletes it, and Undo restores changes. The rule list provides keyboard access equivalent to the pointer-only SVG overlay.

Each enabled rule maps to its compiled constraints, including every comparison produced by a helper. Feedback reports satisfied or compromised (maximum residual across that rule's comparisons). Disabled rules are excluded from compilation. A rejected draft is labeled as rejected against held output, never as satisfied based on the previous program. Dashed connectors describe unapplied relationships. These connectors illustrate endpoints, not direction or an exact distance measurement. Diagnostics still report a required prefix, not a minimal conflicting set.

The browser tests cover selection from the list and canvas, editing without duplication, custom gaps, disabling and undo, soft conflict residuals, self-reference form validation, keyboard focus after toggling, and idle rendering without repeated solves.

The solver laboratory is a second production entry point. Build the optional Wasm with `npm run build:extensions` before building or serving it. `npm run test:extensions` covers all five engines in three browser engines; set `GSS_TEST_PRODUCTION=1` after the site build to test bundled workers.

Each solver candidate is staged through typed GSS inputs and virtual rectangles before replacing the accepted scene. The lab exposes generated constraints and a deliberate GSS-rejection control. Failed or stale candidates retain both the SVG reference preview and the last accepted GSS scene. See [integration and hardening](solver-extensions.md#end-to-end-gss-scenes-and-failure-recovery) for ownership, limits, and checks.

## Reading the solver laboratory

The laboratory explains the four-stage path from an external solve through validation, GSS reconciliation, and accepted-scene replacement. Each family has a concrete preset explanation and expandable guidance for its input fields, algorithm, outputs, GSS contribution, CSS alternatives, suggested edits, and difficult-case behavior. The SVG reference and GSS scene are labeled as two renderings of the same accepted candidate, with different viewport scaling. A status glossary separates unknown, infeasible, simulated, invalid, and interrupted results; timing guidance distinguishes wall-clock engine/pipeline time from simulated duration.

The extension page’s **CSS and GSS source** panel shows the loaded page stylesheet, each accepted object’s inline CSS expressed as an equivalent selector rule, the root custom properties written by GSS, and the generated GSS program. Styles are read from the browser’s stylesheet and accepted DOM rather than duplicated snippets, so production bundles and active values stay accurate. These are read-only views; failed candidates retain the previous accepted source.
