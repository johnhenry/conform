# The matched relationship editor

Open `/editor.html` with `npm run dev`. The home page links to it. Choose JavaScript or GSS above the canvas; switching preserves the design. **Replay both and measure** executes identical requirement changes and restores your work afterward.

## What the workflow includes

Drag cards, resize their corner handles, add/edit/remove persistent relationships, delete cards, resize the canvas, and undo/redo whole transactions. Arrow keys move the focused card; Shift + arrows resize it; Alt uses one-pixel steps. Escape cancels the current gesture. Accepted designs persist locally across reloads; undo history lasts only for the current session.

The six relationship types are aligned left edges, aligned tops, equal widths, equal heights, fixed horizontal gaps, and pinned horizontal positions. The editor supports up to eight cards and sixteen relationships. It deliberately does not promise general non-overlap or arbitrary constraint syntax in the JavaScript implementation.

The replay drags and resizes related cards, adds a relationship, changes a gap, removes an object and its references, introduces a contradiction, removes a conflicting relationship explicitly, then shrinks the container. Every step compares accepted geometry, relationships, and acceptance/rejection across engines.

## The exact shared contract

1. Solve dimensions first: minimum size 48px, canvas bounds with 16px padding, and equal-size rules.
2. Freeze those dimensions and solve positions: alignment, gaps, pins, containment.
3. Prefer the active gesture strongly. Otherwise prefer earlier cards in model order using descending powers-of-two weights. This makes the bounded relationship graph deterministic.
4. Make accepted coordinates the preferences for the next operation. Releasing a gesture therefore does not remove its final placement.

An arrangement that cannot fit its chosen dimensions is rejected; the editor does not secretly shrink it or remove a rule. Unrelated objects can overlap. These are application decisions, not properties a solver chooses for you.

Both engines run in workers with one request in flight and one coalesced pending update. Stale responses cannot overwrite newer state. A five-second worker deadline prevents indefinite pending UI. A failed command holds the last accepted design. Pointer previews are accepted intermediate designs; Escape restores the pre-gesture design, and release commits the final accepted preview as one undo step.

## Independent implementations

`site/editor/engines/javascript.mjs` has no solver dependency. It finds connected components of offset equalities, detects inconsistent cycles, intersects allowed intervals, and chooses the preferred feasible position for each component. It implements the bounded vocabulary directly.

`site/editor/engines/gss.mjs` generates two affine GSS programs, uses typed inputs, required constraints, strong gesture preferences, and weak weighted stays. It caches compiled programs. The shared renderer writes geometry through CSS. This comparison exercises the Rust solver through Wasm, not the browser DOM measurement/mount adapter.

The UI, model, CSS renderer, history, storage, validation, output verification, worker protocol, and conflict reducer are shared. Most editing complexity is here. GSS does not eliminate it.

## Understandable failures

The UI keeps a rejected draft separate from accepted state. A shared deletion reducer seeks a user-relationship set that remains infeasible and becomes feasible when any one member is removed, under the required bounds and size policy. This is irreducible, not necessarily the smallest set, nor a list of every conflict. Removal can change preferred dimensions, so the reducer restarts after each deletion. It has a 200ms budget checked between solves; an individual solve may exceed that budget. Incomplete explanations are labeled candidates. The worker deadline is the outer limit.

Each named relationship offers an explicit remove-and-retry action. The draft can also be discarded. Validation errors and unexpected engine errors are distinguished from impossible constraints. No automatic silent relaxation occurs.

For debugging, inspect the accepted model and generated GSS programs in the page. The JavaScript engine has a smaller, specialized algorithm to inspect; GSS adds generated source, input bindings, Wasm, and solver semantics. Conflict explanations here come from shared application code, not a claimed native minimal-conflict API.

## What the experiment says

For this bounded workflow, conventional JavaScript is the better default. Initial source inventory: 64 nonblank lines / 3,515 bytes for JavaScript versus 68 lines / 3,810 bytes for the GSS integration, including each worker entry. These counts exclude shared application code and the reusable GSS implementation. They measure source volume, not developer hours, readability, or debugging time.

The production JavaScript worker is roughly 2 KB gzipped. GSS adds roughly 321 KB gzipped for its worker and core Wasm. Shared page assets are additional for both. The baseline is tested not to fetch GSS. Values are separate-file gzip estimates, not measured network transfer; caches and server compression matter.

The first local production run measured warm input-to-DOM p95 around 2ms for JavaScript in Firefox/WebKit, versus about 4ms for GSS across the three browsers. Both produced matching outcomes. These are small-scene, headless, local observations, not device-wide performance claims. Browser timer resolution can round sub-millisecond solves to zero. The replay records cold startup separately, then five warmups and forty samples, including worker execution, input-to-DOM time, and next animation-frame opportunity. The last measure is not proof of paint or physical input latency.

The six supported relationship changes require no engine changes in either implementation: both consume the same persistent model. General affine coupling, inequalities, and competing soft preferences could favor GSS as requirements grow, but this experiment does not establish that crossover. Do not sell this workflow as evidence that GSS is simpler or faster. It establishes a reproducible baseline and dependable editing semantics against which a harder, real requirement can be judged.

## Reproduce and inspect

```sh
npm run build
npm run build:example
npm run test:editor
GSS_TEST_PRODUCTION=1 npm run test:editor
```

Install the repository's Playwright browsers if needed. Tests cover real pointer and keyboard edits, undo/redo, persistence, conflict recovery, deletion, container resize, cancellation, and mobile page overflow in Chromium, Firefox, and WebKit. Unit tests also compare 100 seeded gestures and release stability. Automated keyboard checks do not replace a screen-reader usability study.

Generated artifacts (ignored by Git):

- `test-results/editor-comparison.json`: browser versions, every replay state, conflicts, and timing distributions.
- `test-results/editor-burden.json`: exact current source inventory and raw/gzip production assets.
- `test-results/editor-{browser}.png`: browser screenshots.

`npm run build:example` regenerates the downloadable burden inventory used by the page. Rerun measurements after changes; source formatting, compiler versions, hardware, and browser versions affect results. This is an engineering comparison, not a controlled developer-productivity study.

## Follow-up experiments

[Depth experiment results](../investigations/editor-depth/README.md) cover a shared panel-width budget, priority/history sensitivity, boundary stability, independent contradictions, scaling limits, and fresh-process browser measurements. They demonstrate a narrower modeling benefit for GSS while retaining the runtime and download advantage of specialized JavaScript. Physical-phone and independent-developer studies remain unperformed.
