# Constraint Observatory

> Historical regression fixture. The public site has been replaced; see [the new site guide](site.md).

Run `npm run dev:fixtures -- --port 4180` and open `/workbench.html`.

## Guided tour

1. Start with the branching composition. The right-of, below, and center relationships determine positions together.
2. Choose independent objects, then add relationships between any pair. Change strengths and weights before adding them. Remove individual rules to change the graph.
3. Select an object and use arrow keys (Shift for 10 pixels), or drag and release. These edit weak position preferences; required relationships can override them. This demo solves on release, not every pointer move.
4. Add an impossible width. The draft is rejected before geometry is written. Make the last rule weak and inspect its residual: an unmet preference is a successful solution.
5. Undo/redo graph edits, add/remove objects, and resize the canvas. Removing an object removes builder rules referencing it. Membership changes invalidate the prior geometry snapshot.
6. Release to CSS, then resume. No competing controller owns the same root.
7. Edit/download the actual program. The advanced editor accepts one positioned `#board` layout with distinct direct-child `one()` bindings. Builder edits regenerate the source. Custom source has no inferred connector visualization, and source edits are not included in builder undo history.
8. Explore the collection instruments: add/remove/rotate members, batch DOM changes, toggle a group, change measured text, break/restore zip cardinality, remove an optional binding, and cross an activation threshold.

## Feature coverage

| Feature | Location |
| --- | --- |
| Explicit ownership, one(), positioned geometry, physical aliases | Main canvas and source |
| All eight geometry helpers | Relationship builder and generated containment |
| Required/strong/medium/weak, weights, named diagnostics | Builder, impossible width, residual list |
| Arithmetic, px/rem/em/vw/vh, measured min/max/clamp | Generated source and badge instrument |
| Groups, collection selectors, each, adjacent, sum/count | Shared-budget instrument |
| Internal variables, CSS-variable outputs | Gap and measured-width instruments |
| Input measurements, collection min/max, strict zip | Measurement/pairing instruments |
| Optional and presence guards, minimum-width activation | Presence/activation instrument |
| inspect, refresh, dispose/register, batch, setGroup | Inspector and lifecycle/instrument controls |
| Native CSS flow, text shaping and rendering | Entire application and CSS baseline |
| Inferred ownership, inline loader, repeated mounts, CSS override diagnostics | Linked `/lab.html` |
| Runtime benchmark and impossible-budget resizing | Linked `/compare.html` |

This is a broad interactive feature demonstration, not an exhaustive API conformance suite. The native Rust tests and other browser fixtures cover additional syntax, units, numeric limits, and integration details.

## Draft transactions

The main graph uses Rust compilation plus a separate Wasm `LayoutEngine` feasibility check before replacing its browser registration. That avoids applying algebraically impossible drafts. It then waits for browser reconciliation; a rendered failure attempts to restore the previous compatible program, otherwise releases to native CSS. Changing object membership invalidates the old program snapshot. A source error retains the diagnostic and distinguishes a held committed graph from a CSS baseline with no committed graph.

The preview snapshot adapter is deliberately limited to this untransformed, unpadded canvas and distinct direct-child bindings. It is not a general replacement for the browser adapter's measurement pipeline. Builder history stores application state, not solver history. Custom source is rendered by the same browser ownership/reconciliation mechanism as other examples.

These are application-level editing transactions. They do not implement the proposed library-level automatic CSS/hold/ordered-alternative recovery API. Automatic collision avoidance, packing, nonlinear constraints, edge routing, and live drag optimization are not implemented.

## Verification

`npm run test:observatory` runs Chromium, Firefox, and WebKit interaction checks. After `npm run build:fixtures`, use `GSS_TEST_PRODUCTION=1 npm run test:observatory` for the production bundle. Screenshots are saved in `test-results/`. The suite covers graph edits, rejected drafts, relaxation, builder undo/redo, keyboard focus, membership, lifecycle, invalid source, collection batching, zip errors/recovery, optional bindings, activation, and mobile page overflow. It is not a full accessibility or performance audit.
