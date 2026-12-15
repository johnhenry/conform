# Learn Constrain

Install with `npm install @johnhenry/constrain` (Node.js 26 or later; see [installation and packaging](packaging.md)), then start with the [two-way temperature converter](../README.md#let-either-field-lead). The README has a [table of the entry points](../README.md#entry-points).

## Build an editable model

1. [Decide whether you need constraints](decision-guide.md). Compare CSS, direct calculations and persistent relationships.
2. [Choose a solver](solvers.md). Decide whether you need synchronous edits or an asynchronous result.
3. [Write expressions](expressions.md). Combine refs, constants and collections, then add rules.
4. [Model properties](model.md). Understand ownership, dimensions, allocation, limits and migration.
5. [Manage state](lifecycle.md). Subscribe (optionally once per frame), group gestures, undo and redo (including filtered travel and save points), read result outcomes and conflict explanations, validate, migrate, compare and restore snapshots. Includes vanilla JavaScript, React, Vue and Svelte.

For typed projects, follow the [TypeScript guide](typescript.md) for inference, path checking, solver capabilities and result handling.

## Apply it

- [Recipes](recipes.md) for alignment, spacing, containment, aspect ratio, spanning and reusable rules.
- [Pure core](core.md) for reducers, workers and reproducible edits over plain-data states and commands.
- [Record and replay](recording.md) for portable edit logs, replay to a step, bug-report fixtures and redaction.
- [Command descriptions and presets](commands.md) for generated controls, disabled reasons and named, parameterized presets.
- [Sync](sync.md) for one authoritative editor and read-only inspectors over a MessageChannel, BroadcastChannel or your own transport.
- [Colors](colors.md) for OKLCH channels, complementary hues and gamut handling.
- [Workspace](editor.md) for an editor with persistent relationships and conflict recovery.
- [Measured 2D compositions](ecmanim.md) for the optional ecmanim adapter: scene conversion, anchors, collision-free placement, crowded labels, reversible repairs, variants across aspect ratios, bindings for animation, stable label motion and baked placements.
- [Linked floating windows](window-algebra.md) for the optional Window Algebra adapter: links through geometry policies and Window Algebra's extension-data slot, groups, bypass, reflow on desktop resize, history and saved workspaces, plus persistent snapping, the overlay and inspector, automatic groups and conditional activation.
- [Runners](runners.md) for workers, cancellation, deadlines, cleanup and custom adapters.
- [Specialized solvers](specialized-solvers.md) for five runnable examples with schemas and numerical limits.
- [Solver lab](solver-lab.md) for live editing, rendering and playback.

## Reference and maintenance

[Shared contract](shared-contract.md) (rectangles, spaces and failures shared with Window Algebra and ecmanim) · [Method reference](https://johnhenry.github.io/constrain/api.html) · [TypeScript declarations](../model/index.d.mts) · [Compatibility matrix](compatibility.md) · [Benchmarks](benchmarks.md) · [Demo site](site.md) · [Migrating to 0.2.0](migration/0.2.0.md)

After building the geometry assets and installing Playwright Chromium, run `npm run test:guides` to execute the JavaScript examples from the four solver guides.

### Decisions

1. [0001: shared geometry utilities](https://github.com/johnhenry/constrain/blob/main/docs/decisions/0001-shared-geometry-utilities.md)
2. [0002: shared history](https://github.com/johnhenry/constrain/blob/main/docs/decisions/0002-shared-history.md)
3. [0003: time-dependent parameters](https://github.com/johnhenry/constrain/blob/main/docs/decisions/0003-time-dependent-parameters.md)
4. [0004: incremental solving for linked gestures](https://github.com/johnhenry/constrain/blob/main/docs/decisions/0004-incremental-solving-for-linked-gestures.md)
