# Browser integration

## Vite

Build the local GSS package with `npm run build`. Install it into an application using a local path, then register `@gss/layout/vite` and import `.gss` files. See the root README and the public `site/` demo.

The plugin runs the packaged Rust/Wasm compiler under Node during development/build. An explicit `binary` plugin option selects a native compiler executable instead. It imports the extracted CSS through Vite so native asset handling remains available, and registers the compiled program automatically. The runtime and Wasm asset are bundled by Vite. Source diagnostics refer to the original `.gss` file; full CSS source maps are not implemented.

Hot reload disposes the previous registration before applying the replacement. The exported disposer remains usable across updates and forwards to the current registration. Hot reload may reset interaction state: preserving prior interaction state across changed programs is not implemented. Importing the runtime during SSR is safe; `register()` without a document returns an inert disposer. The server does not solve client text measurements, and client mounting remains necessary.

The build currently includes the Rust compiler in the Wasm artifact as well as the solver so runtime compilation remains available. A smaller solver-only distribution is planned.

### Initializing typed inputs with Vite

A plain `.gss` import auto-registers with no application inputs. It has no per-import `inputs` option; declared numeric inputs will diagnose as missing until supplied. For initial values before the first solve, use a raw import and explicit registration:

```js
import source from './signals.gss?raw';
import { compileAndRegister } from '@gss/layout';

const registration = await compileAndRegister(source, {
  inputs: (root) => root.matches('.source')
    ? { request: 0.65, shift: 0 }
    : { incoming: 0.65 },
});
await registration.ready;
// Dispose when this component or module is removed:
// registration();
```

This example assumes `.source` and target layouts declare exactly the corresponding names. It compiles in Wasm at runtime, injects extracted CSS, and requires application-owned cleanup/HMR handling. Alternatively, load a precompiled JSON program and call `register(program, { inputs })`. Do not auto-register and manually mount the same roots. The inline auto loader also has no application-input initializer; use explicit registration for that case.

## Compiled programs without Vite

```sh
./dist/bin/gss compile composition.gss -o public/composition.json
```

```js
import { register } from './vendor/gss/browser/index.mjs';

const program = await fetch('./composition.json').then((response) => response.json());
const unregister = register(program);
await unregister.ready;

// When this stylesheet is no longer in use:
unregister();
```

Copy `browser/` and `dist/wasm/` preserving their relative paths. Serve them over HTTP with `.wasm` served as `application/wasm`. `register()` injects the program's CSS unless `{ css: false }` is passed. Relative CSS URLs in this path resolve against the document; use absolute asset URLs or a build integration.

The returned callable disposer also exposes `ready`, `controllers`, and `refresh()`. `ready` resolves after initial controllers either stabilize, become inactive, or report diagnostics; it is not a success guarantee. Check each controller's `lastDiagnostic`, or use callbacks.

```js
const unregister = register(program, {
  onDiagnostic: (diagnostic, root) => {
    console.error(JSON.stringify({ ...diagnostic, root: root?.id }));
  },
  onLayout: (solution) => {
    console.log(JSON.stringify({ violations: solution.violations }));
  },
});
```

## Inline source without a build step

```html
<script type="module" src="/vendor/gss/browser/auto.mjs"></script>
<style type="text/gss">
  .card { width: 400px; }
  @layout .card {
    image: one(> .image);
    image.inline-size == root.inline-size / 2;
  }
</style>
```

The auto loader compiles inline `text/gss` styles through Rust/Wasm and observes their insertion, edits, and removal. It does not fetch arbitrary external stylesheet links. Source parsing occurs in the browser in this mode.

For explicit runtime compilation:

```js
import { compileAndRegister } from '@gss/layout';
const unregister = await compileAndRegister(source);
await unregister.ready;
```

## Manual mounting

```js
import { mount } from '@gss/layout';

const controller = await mount(element, program.layouts[0], {
  maxPasses: 8,
});
await controller.ready;
console.log(controller.lastSolution, controller.lastDiagnostic);
controller.refresh();
controller.dispose();
```

`mount()` receives one `Layout`, not the whole `Program`, and does not inject CSS. `maxPasses` must be an integer from 1 through 64. Manual controllers must be disposed by their owner. Automatic registration manages its own controllers. An `AbortSignal` passed to `register()` disposes the complete registration, including injected CSS; a pre-aborted signal returns an inert registration. A signal passed to `mount()` cancels that manual controller.

The controller dispatches bubbling `gss:layout` events with a `Solution` in `event.detail` after stabilization, and `gss:error` events with a `Diagnostic`. Successful roots have `data-gss-ready`; diagnostics set `data-gss-error`. The implementation owns those marker attributes.

## Lifecycle and scheduling

The adapter batches work in animation frames: resolve bindings, read geometry, solve in Wasm, then write changed properties. Each mounted controller observes root/bound-element sizes, mutations within the root, font completion, root image-load events, window resizing, and root/descendant scrolling. Automatic `register()` also watches document mutations, including ancestor/style changes. Manual `mount()` consumers should call `refresh()` after external changes that do not trigger these observations, such as an ancestor class change with no observed resize.

Changes to assigned width can alter intrinsic height, so the adapter remeasures. It detects repeated output states and imposes a bounded number of passes. Failure restores the last stable styles, or the original styles if initialization never stabilized. This policy prevents indefinite reconciliation; it is not a proof of convergence.

The runtime restores only properties it controlled, and avoids overwriting subsequent application edits during cleanup. Application code changing an owned inline property produces an ownership diagnostic. Dispose a controller before taking over those properties. Multiple layouts cannot own one root concurrently.

## Geometry contract

- The root content box defines available size and coordinate origin.
- Controlled element sizes are border-box sizes. The adapter sets `box-sizing: border-box` when necessary.
- Positions are relative to root content coordinates; padding, borders, and root scrolling are accounted for.
- Intrinsic dimensions remain browser measured unless explicitly constrained.
- The root is an input, not a solved output. Give positioned compositions a usable size; automatic enclosing height is not inferred.
- Horizontal-tb/LTR only. Vertical writing modes and RTL produce a diagnostic.
- Transformed elements/ancestors and CSS zoom are rejected. Transforms inside an element's content are allowed.
- Positioned elements must be direct children of their root. The flow mode can bind descendants for sizing.
- Rules such as min/max sizing, flex shrinking, transitions, or `!important` can prevent the browser applying the result. The adapter detects a material mismatch and reports `GEOMETRY_OVERRIDE` rather than falsely reporting success.

Closed shadow roots and cross-document geometry are not automatically traversed. Ordinary DOM reading and focus order stay unchanged; authors remain responsible for meaningful visual order and accessible content.

## Loading and deployment

```js
import { configure } from '@gss/layout';
configure({ wasmUrl: '/assets/gss_layout_bg.wasm' });
```

Call `configure()` before mounting if the Wasm asset needs a custom location. Normal Vite usage needs no configuration. A `moduleLoader` option exists for alternative integrations and tests.

The application must permit its JavaScript, Wasm, and styles under its deployment policy. Runtime stylesheet injection accepts `{ nonce }`; the inline auto loader forwards the source style element's nonce. Geometry still requires inline style updates. Strict environments that prohibit those updates need an alternative adapter; this implementation does not bypass browser policy.

## Explicit ownership and conditional activation

The runtime accepts program formats 1, 2, 3, and 4. Version 2 is emitted for explicit access declarations or activation guards; collections, variables, groups, and non-default weights emit version 3. Typed numeric inputs, signed/scalar variables, and virtual rectangles emit version 4. Update compiler and runtime together. Direct DOM outputs write declared positions or sizes; custom-property outputs write only root variables, then verify the bound element's rendered geometry when there is a DOM binding. Internal values and virtual geometry have no DOM equality check. Read-only inputs receive no style writes.

Controllers expose `active`; it reports whether the width guard passes, not whether a solve succeeded. `ready` also resolves for an initially inactive controller. `gss:activation` reports `{ active }`; `data-gss-active` reflects that state. Inactivity releases styles, clears solution/diagnostic state, and skips binding resolution while continuing to observe the root. On reactivation bindings and measurements are resolved afresh. See [CSS-first layouts](css-first.md).

## Collections, groups, inspection, and batches

```js
const controller = unregister.controllers[0];
controller.batch(() => {
  controller.setGroup('spacious', false);
  root.append(newCard);
});
const view = controller.inspect();
console.log(view.outputs, view.constraints, view.violations, view.diagnostic);
```

`batch()` accepts synchronous work and schedules reconciliation after the outermost batch. Nested batches are allowed. It is not an async transaction or a DOM rollback mechanism; normal DOM mutations are already coalesced at the next animation frame. `setGroup()` requires an existing group and a boolean. Policy changes release old outputs before measuring and solving the new policy. A failed new policy produces a diagnostic; it does not silently reactivate the old policy.

`inspect()` returns a detached snapshot with active state, named-group states, current binding keys, committed output values and targets, expanded constraints (including weights/spans), relaxed preferences, and the last diagnostic. No live DOM nodes are returned. Constraints, values, outputs, and virtual geometry describe the last committed solution; input and group snapshots describe current requested state. Wait for `gss:layout` after changing inputs before treating them as reconciled. State eligibility or group flags alone do not prove a successful solve.

Required LP conflicts include `diagnostic.related`, listing the named rules in the first infeasible required prefix. This is useful conflict context, not a minimal unsatisfiable subset or a claim that every listed rule is necessary. Constant contradictions also identify the offending rule in their message.

The browser resolves `all()` in DOM order and sends `@name/0`, `@name/1`, ... measurement keys to Rust. Rust expands and validates the templates, including strict zip cardinality. Membership changes restore prior inline styles on removed/reordered members before applying new ownership. Optional selectors skip absent bindings. Internal numeric values and virtual rectangles require no DOM element; exported variables still restore original inline values and priorities on disposal.

The live [collection workbench](http://127.0.0.1:4180/collections.html) demonstrates these APIs. `npm run test:workspace` tests both the CSS-first workspace and the collection workbench, in Chromium, Firefox, and WebKit; `GSS_TEST_PRODUCTION=1` switches that suite to built assets.

## CSS and JavaScript comparison

`tests/fixtures/composition/compare.html` implements the same three-panel policy twice: a small specialized JavaScript allocator and a GSS program. Both use identical CSS Grid, DOM structure, labeled controls, and measurement assumptions. The examples support protected-panel priority, a larger content minimum, and required equal side panels. Failure preserves the last successful widths on both sides; overflow in an infeasible region is an explicit shared limitation, not an automatic accessible fallback.

The native allocator deliberately exploits the small problem's structure. It does not implement a second general solver. GSS's potential benefit here is expressing a new relationship as a constraint, not a demonstrated speed advantage. The page displays original authoring source even in production; its line counts exclude shared UI, adapter lifecycle code, and library internals. The requirement-change table describes code changes, not measured developer effort.

The benchmark separates:

- Native page activation from GSS on-demand activation. These do not include equivalent network startup costs and must not be treated as a cold-start race.
- Actual Wasm raw/gzip artifact sizes, generated by `npm run build`, from browser-observed decoded/transfer bytes. Cache and server compression affect the latter; runtime/glue JavaScript is additional.
- Hot API calls: 20 warmups and 200 samples, alternating execution order. Native calls the specialized allocator; GSS calls the public Wasm solve API, including its JSON boundary and richer metadata. Tiny native calls can fall below timer resolution.
- Resize-to-settle: 16 width changes, starting both implementations together. Native completes on the frame after its writes; GSS completes on the stabilized layout event. Neither metric guarantees a completed paint. Every sample checks allocation parity.

The benchmark restores the selected width and reports errors rather than silently publishing mismatched measurements. Keep the page visible. Local headless results are smoke-test evidence, not representative device performance or a scalability benchmark. Keyboard checks cover matching control labels/order, textarea synchronization, focus retention during resizing, and diagnostic recovery; they are not a screen-reader or full accessibility audit. Native Tab navigation follows browser/platform keyboard settings; tests compare both implementations within each browser.

`npm run test:workspace` includes this comparison alongside the workspace and collection demos. Build first with `npm run build:fixtures` and set `GSS_TEST_PRODUCTION=1` to test built assets. The Vite config supplies readable original allocator source through a demo-only virtual module. Build artifact metrics live in ignored `dist/metrics.json`.

A recovered controller emits `gss:layout` even when the recovered solution matches its previous successful solution, so status displays can clear a diagnostic reliably.

Constraint-unit support remains `px`, `rem`, `em`, `vw`, and `vh`. Dynamic/small/large viewport units, other font metrics, container-query lengths, additional absolute units, and percentages are not implemented in GSS. Ordinary CSS remains browser-owned. Existing `vw`/`vh` derive from the window's dimensions, not a complete emulation of mobile CSS viewport-unit semantics.

Historical demo links use the regression fixture server: `npm run dev:fixtures -- --port 4180`. The rebuilt public site runs at port 4173; see [site.md](site.md).

## Numeric inputs and explicit composition

Initialize `register`/`mount` with `inputs`, update a controller with `setInputs`, and inspect solved numeric values through `lastSolution.values`. `connect({from, output, to, input})` provides a typed, one-way, cycle-checked link. [API contracts and failure semantics](typed-values.md).
