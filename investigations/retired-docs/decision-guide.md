# When GSS earns its cost

The default is CSS. GSS is an opt-in coordinator for a bounded region whose relationships cannot be expressed adequately by a native layout primitive or a small maintained formula. The current pure comparison demos demonstrate equivalent results, not CSS failures.

## Decision rules

1. Use CSS for flow, text wrapping, intrinsic sizing, Grid/Flex distribution, aspect ratios, shared tracks, responsive breakpoints, viewport sizing, and anchored overlays. Try subgrid, container queries, and anchor positioning before adding measurements.
2. If the relationship is fixed and can be expressed by a short `calc`, `min`, `max`, or `clamp` formula, use CSS. Simultaneous-looking equations alone are insufficient justification: eliminate the variables first.
3. If only a small application state or measurement is missing, consider a small JavaScript adapter that writes one CSS variable. Compare its full cost with GSS, including initialization and failures.
4. Consider GSS when the application accepts an open-ended graph of linear relationships, changes that graph at runtime, prioritizes conflicting preferences, or needs explicit infeasibility reporting. Examples: user-authored alignment/size constraints in an editor, or configurable allocation tools with user-defined shared budgets.
5. Keep CSS responsible for rendering and ordinary layout. Give GSS only the few output properties it must coordinate. Measure native results as explicit inputs. Avoid feeding an output back into its own intrinsic input.
6. Adopt only after an actual feature demonstrates less policy/solver code, acceptable runtime cost, and defined failure behavior. The current Wasm artifact is about 317 kB gzip plus JavaScript. Source brevity alone does not pass this test.

## What CSS does and does not provide

| Requirement | Decision |
| --- | --- |
| Equal cards, equal navigation widths, photo/caption alignment | CSS Grid/Flex; demonstrated in `/pure.html` |
| Nested rows share content-sized columns | CSS subgrid |
| Adapt descendants to container width | CSS container queries |
| Size with the dynamic viewport | CSS `dvh`/`dvw`; GSS constraint-unit support is currently narrower |
| Place popup relative to trigger and flip if it overflows | CSS anchor positioning and position-try, where target browsers support them |
| Select based on a descendant's state | CSS `:has()` |
| Count/index all element siblings | CSS sibling functions where supported; not an arbitrary selector-filtered aggregation |
| A fixed three-panel priority allocation | CSS formulas work; our panel demo is not proof of a native capability gap |
| Arbitrary runtime equations with unknown values on both sides | CSS has no general equation-declaration/solve API; GSS is a candidate |
| Lexicographic preference optimization across an arbitrary constraint graph | GSS provides explicit strengths; CSS cascade priority is not optimization of geometric residuals |
| Report infeasibility with named constraint context | GSS diagnostics; CSS does not expose an equivalent general constraint-conflict API |
| Arbitrary packing, collision avoidance, nonlinear geometry | Neither this GSS implementation nor a generic CSS primitive solves the general problem |

A CSS limitation does not prove an image or arrangement is impossible to draw. Once someone computes a solution, CSS can display it. The capability gap is computing solutions to arbitrary supplied relationships without implementing a separate solver. Generating solved pixel values in JavaScript is a solver/application solution rendered with CSS, not CSS solving the relationships.

For example, `a + b + c = W`, `a = 2b`, `c = a - 60` reduces to `b = (W + 60)/5`. CSS can evaluate that fixed formula. GSS becomes more defensible when users can add/remove/reconnect these equations, add hard limits, and rank preferences without a developer deriving every new formula. This is a real capability gap, but a specialized product requirement. The public [studio](site.md) now lets users add, edit, disable, and remove relationships from a bounded rule vocabulary. It demonstrates the changing-graph workflow; it does not yet establish lower end-to-end product development cost or a performance advantage.

## Evidence

Run `npm run test:css`, `cargo test --test boundaries`, and `npm run test:pure`.

The CSS probes assert actual geometry and changes, not just `CSS.supports`. The recorded local Chromium 159.0.8154.6, Firefox 159.0, and WebKit 27.2 run passed subgrid after content changes, container queries after resizing, dynamic viewport units after desktop viewport resizing, `:has`, sibling count/index after insertion, and anchor sizing with overflow-triggered fallback. This is not a browser support matrix; mobile browser chrome, older versions, and assistive technology were not tested. Unsupported optional anchor/sibling features are reported explicitly rather than treated as proof that CSS lacks the feature.

A cyclic custom-property fixture used the fallback value instead of solving `a = b + 20`, `b = a/2`, as specified. Rust tests solve a simultaneous system over three budgets and compare it to its closed form; distinguish a hard conflict from a soft violation; and change the relationship graph. The existing matched demos pass 102 geometry cases across three engines. These tests demonstrate specific capabilities and counterexamples; finite browser tests cannot prove that no conceivable CSS encoding exists.

## Primary references

- [CSS Grid Level 2: subgrid](https://www.w3.org/TR/css-grid-2/)
- [CSS Conditional Rules: container queries](https://drafts.csswg.org/css-conditional-5/)
- [CSS Anchor Positioning](https://drafts.csswg.org/css-anchor-position-1/)
- [CSS Values Level 5: sibling functions](https://drafts.csswg.org/css-values-5/)
- [CSS Values Level 4: viewport units](https://www.w3.org/TR/css-values-4/#viewport-relative-lengths)
- [CSS custom property cycles](https://www.w3.org/TR/css-variables-1/#cycles)

Specifications, particularly editor's drafts, describe semantics and proposals; they do not establish browser availability by themselves.

## Demo site location

The current site is `/` and its guide is [site.md](site.md). The historical `/pure.html` and `/compare.html` examples referenced above are now regression fixtures; run `npm run dev:fixtures -- --port 4180` to view them.

## Depth-first usefulness investigation

The [2026-12-09 investigation](../investigations/usefulness/README.md) compares a fixed formula, a direct incremental solver, and current GSS on the same checked workload, then probes graph changes, continuity and conflict explanations. It supports focusing on editable relationship semantics and diagnostics, while leaving the case for adopting GSS over a direct solver unproven. See the report for measurements, limitations and proposed exit criteria.
