# Solver lab

[Choose a solver](solvers.md) · [Runner lifecycle](runners.md) · [Models, results and limits](specialized-solvers.md)

`/extensions.html` demonstrates five optional algorithm families behind JavaScript worker interfaces:

| Family | Engine / method | Result |
| --- | --- | --- |
| Packing | Bounded corner search | A feasible arrangement; exhausted search is unknown |
| Graph layout | ELK | Node coordinates and orthogonal connector routes |
| Quadratic preferences | Clarabel | A numerical optimum for weighted squared error and linear constraints |
| Nonlinear geometry | Bounded local fitting | Coordinates satisfying tested residuals, or unknown |
| Physics | Rapier | A simulated snapshot, not a static optimum |

These are specialized dependencies, separate from the relationship and affine APIs. They load on demand. The geometry adapter needs prebuilt `dist/geometry/` assets; contributors generate them with `npm run build:extensions` using the toolchain specified by that script. ELK and Rapier are installed by `npm ci`. An unavailable asset produces an explicit error and retains the last accepted preview.

The page validates results against the submitted model through `site/scene-model.mjs`, then draws SVG rectangles, routes, and rotations directly. Rejected, cancelled, or stale work cannot replace an accepted preview. Failed searches do not automatically prove impossibility. Physics uses model-space units and converts them to pixels for display.

Editable JSON, model-specific explanations, difficult-case presets, diagnostics, accepted scene coordinates, and the actual page stylesheet are visible on the page. Engine time includes worker startup and execution; total time also includes module loading, validation, and rendering work. These are local observations, not controlled benchmarks.

## Physics playback

In the Physics section, press Play simulation to compute and play a recording at simulated speed. Pause, Restart, and the time slider inspect the same run. Run model shows its final snapshot. Editing or resetting the physics model clears playback. Other sections run independently. Hiding the tab pauses playback. Failed runs retain the displayed scene.

The physics runner accepts `record: true` to return `frames` with step, seconds, and bodies. Recording includes the initial and final states and at most 241 snapshots. Longer runs are sampled uniformly by step; playback displays recorded states without interpolating contacts. Recording is opt-in for API callers.

## JavaScript models

Expand Edit the model with JavaScript to build `const model` with variables, loops, and calculations. Run code converts it to JSON and runs that section’s adapter. Invalid or timed-out model-building leaves JSON and the accepted scene unchanged; solver rejection leaves the accepted scene unchanged while retaining the submitted JSON for correction. Unapplied code survives JSON changes. Use current JSON regenerates the code explicitly. JavaScript runs off the UI thread with a two-second model-building budget, separate from the solver budget. Run trusted code only.

## Rendering

Neither relationship models nor solver runners bind themselves to DOM nodes. The workspace reads geometry and assigns HTML element styles; this lab validates results with `toScene`, then sets SVG rectangle, path, and rotation attributes. The application owns mapping model identifiers to rendered elements and deciding when accepted output replaces the previous scene.

## Solver JavaScript source

The result panel shows its adapter import and `runner.run(model, options)` call. Expand Actual runner and worker source to read the exact files used by the demo, loaded on demand. Each section shows its own family’s source. The geometry worker delegates to a compiled engine, the diagram worker calls ELK, and the physics worker configures and steps Rapier; these panels distinguish integration code from the engines themselves.

## Five independent sections

Packing, diagram routing, quadratic preferences, nonlinear fitting, and physics are all visible on the Solver lab page. Anchor navigation jumps to a section; no family dropdown is needed. Each section owns its JSON, JavaScript draft, worker, timeout, accepted scene, diagnostics, and source viewer. Editing or cancelling one section leaves the others intact. Physics alone exposes playback controls. Engines load only when their section runs; expanding a source viewer loads source text, not the engine.

## Automatic runner disposal

All runner factories implement the synchronous disposable protocol:

```js
import {createGeometryRunner} from '@johnhenry/constrain/extensions/geometry';

const solve = async model => {
  using runner = createGeometryRunner();
  return await runner.run(model, {timeoutMs:5000});
};
```

`using` calls `[Symbol.dispose]()` when its lexical scope exits, including early returns and exceptions. The method is identical to `.dispose()`: it cancels pending work, terminates its worker, removes its timer and abort listener, and closes the runner. Repeated disposal is safe. Subsequent runs resolve with `cancelled`.

Keep `return await`: returning the promise directly exits the scope before the solve completes, so disposal cancels that run. Ordinary `using` is sufficient; cleanup is synchronous even though solving returns a promise. No asynchronous disposal method is needed.

The same pattern works with `createDiagramRunner`, `createPhysicsRunner`, and custom `createRunner` factories. The Solver lab source panels show scoped examples for all five families.

### Browser and build support

Native `using` support is not universal. Use a supported runtime or compile the syntax for your browser targets. The installed-package tests compile it to ES2022 and exercise all engines in Chromium, Firefox and WebKit. TypeScript declarations reference `esnext.disposable`.

Syntax transformation and symbol support are separate concerns. Runners use native `Symbol.dispose` when present, otherwise the `Symbol.for('Symbol.dispose')` fallback used by downlevel tooling. The library does not modify global Symbol properties. TypeScript's emitted disposal helper requires `Symbol.dispose`; on older runtimes, install a standards-compatible polyfill before using that emitted code. Changing a compiler target alone does not supply all required runtime APIs.

### Runners retained across UI events

A runner used by later event handlers must outlive the function that installs those handlers. Do not declare it with function-scoped `using` there. Keep explicit cleanup for that lifecycle:

```js
const runner = createGeometryRunner();
const run = async model => await runner.run(model);
const cleanup = () => runner.dispose();
// Call cleanup when the owning view unmounts.
```

The lab retains its runners so Cancel, model changes and page teardown can reach them. Those lifecycle cleanup calls remain explicit. For runtimes without supported `using` syntax or transpilation, `try/finally` with `runner.dispose()` remains an equivalent scoped alternative.

Reference: [JavaScript using declarations](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Statements/using).

## Live JSON

Each section automatically solves JSON edits after a 400 ms pause. Reset and difficult cases also schedule a solve. Run model starts immediately, Cancel clears pending work, and the checkbox disables automatic runs per section. Invalid JSON retains the accepted scene. Editing JavaScript never executes a draft automatically. Use Run code for trusted drafts.
