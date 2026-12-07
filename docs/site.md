# Rebuilt demo site

The public demonstration lives in `site/`, built through `tooling/site.config.mjs`. It replaces the former multi-page exploratory site. `npm run dev` serves the new site; `npm run build:example` emits only `site/dist/`.

## Experience

1. **Overview and CSS comparison:** a native Flexbox example, available without JavaScript, establishes the default choice.
2. **Studio:** add/remove objects and arbitrary pair relationships; use all geometry helpers, ratios, strengths, and weights; edit position preferences by keyboard or drag-release; undo; introduce contradictions; choose hold/CSS draft recovery; export generated source and inspect ownership.
3. **Instruments:** collections, each/adjacent/zip, sum/count, measured min/max, internal variables and CSS-variable outputs, weighted preferences, groups, batches, optional presence, activation, refresh/disposal.
4. **Architecture:** explains the implemented planner boundary and distinguishes broader optional solver families.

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
