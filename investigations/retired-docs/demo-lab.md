# Constraint Lab

> Historical regression fixture. The public site has been replaced; see [the new site guide](site.md).

Run `npm run dev:fixtures -- --port 4180`, then open http://127.0.0.1:4180/lab.html. Build the Rust/Wasm artifacts first using the README setup instructions. The historical fixture index links to this page.

## Things to try

1. Move the available-width slider. Required minimums win before strong, medium, and weak preferences. The inspector shows actual solver violations and border-box geometry.
2. Change the region font or wrap more caption text. `em` follows the region font, `rem` follows the document font, and unconstrained text height stays browser-owned.
3. Show bounds or switch to native CSS. Disposing a registration releases the engine-owned inline properties; re-enabling mounts the same program.
4. Trigger each of the six failures, then restore. Required conflicts, missing/duplicate bindings, RTL, transformed coordinates, and CSS overrides produce real diagnostics. Last stable engine styles are retained; an external CSS override can still visibly affect those styles until removed.
5. Edit the source and compile it. Try changing the strong photo preference from `0.62` to `0.5`. Invalid compilation or an unsatisfiable preflight retains the existing registration. The editor accepts one `.studio` layout block; page CSS lives separately.
6. Add and remove flow rooms. Each matching region gets its own solver and local `one()` bindings. These constraints control widths while CSS retains flow positions and heights.
7. Edit, remove, and restore the actual inline `style[type="text/gss"]` element. The auto loader compiles changes and releases styles on removal.
8. Run the eight embedded checks. These invoke the real Wasm compiler and solver, including atomic replacement and manual mount/refresh/dispose.

## Feature map

| Feature | Exercise |
| --- | --- |
| All eight helpers | Studio: above, below, beside, contain, center-inline, center-block, match-inline-size, match-block-size |
| Logical properties and physical aliases | Studio mixes inline/block geometry with width, height, top, right |
| Coupled equations and scalar arithmetic | Photo and notes share the available width; embedded equation check |
| Required / strong / medium / weak | Studio preferences and embedded strict-priority check |
| Equality and inequalities | Studio minimum sizes, containment, embedded bounded preference |
| px / rem / em / vw / vh | Studio spacing and badge sizes; embedded numeric check |
| calc / min / max / clamp | Chip and badge sizes; embedded numeric checks |
| Intrinsic measurement and observation | Caption wrapping, sliders, viewport resizing, dynamic bindings |
| Source diagnostics and violations | Source editor, failure controls, inspector |
| Rust session solve / replace / last_solution | Embedded atomic replacement check |
| compile / register / mount / refresh / disposal | Editor, native toggle, repeated regions, embedded mount check |
| Vite compilation and inline Wasm compilation | Imported `.gss` files and actual inline stylesheet |
| Production assets | The fixture HTML entries are built by `npm run build:fixtures` |

This exercises the implemented feature families, not every syntax spelling, error code, or future feature. It is not legacy-GSS compatibility. This older lab does not exercise typed inputs, virtual rectangles, controller connections, or the full collection API; use the public site and dedicated fixtures for those. Nonlinear constraints, RTL/vertical positioned layouts, transformed coordinate systems, percentages, and arbitrary CSS functions remain unsupported. Vite hot replacement and native CLI behavior are covered by the existing test suite rather than a lab button.

## Files and verification

- `tests/fixtures/composition/lab.html`: accessible controls and document structure.
- `lab.gss`: native page CSS and scoped flow constraints.
- `studio.gss`: editable six-object composition.
- `lab.mjs`: runtime integration, diagnostics, and executable checks.
- `tests/lab-browser.mjs`: Chromium, Firefox, and WebKit interaction checks.

```sh
npm run test:lab
npm run build:fixtures
GSS_TEST_PRODUCTION=1 npm run test:lab
```

The automated checks cover all failure controls and recovery, source rejection/reset, repeated instances, inline edits/removal, native-style restoration, mobile page overflow, and all eight embedded checks. They do not constitute a performance benchmark or exhaustive accessibility audit.
