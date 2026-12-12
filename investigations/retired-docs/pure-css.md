# Pure CSS versus GSS

> Historical regression fixture. The public site has been replaced; see [the new site guide](site.md).

Run `npm run build`, then `npm run dev:fixtures -- --port 4180`, and open `/pure.html`.

The page renders three matched layouts with real CSS and GSS source:

| Example | Native CSS | GSS | Conclusion |
| --- | --- | --- | --- |
| Image and caption | One Grid track shares the width | Explicit width relationship | CSS is simpler |
| Equal navigation | Flex distributes available width | Collection equality and sum constraints | CSS is simpler |
| Prioritized panels | Ordered clamp formulas for four policies | Strengths and optional equality | GSS expresses changing priorities directly |

Both sides share content, painting, and Grid/Flex placement. CSS allocations do not use JavaScript measurements or child style writes. JavaScript controls the demonstration's width, content, item count, and policy attributes. The CSS layouts also work with JavaScript disabled. GSS requires Wasm, browser measurements, and reconciliation; it initializes asynchronously and can shift the initial layout.

The page displays all four native CSS policy branches and the currently selected GSS policy, labeled accordingly. A separate source view exposes the extra JavaScript used to recompile and register GSS when the policy changes. This is a comparison of policy expression, not a claim that GSS reduces total shipped code or improves performance. The payload panel reports the generated Wasm metrics; runtime JavaScript and glue are additional.

## Domains and verification

Image and navigation widths range from 240 to 720 pixels. Navigation has one to six items. Panel widths range from 444 to 900 pixels, keeping all four policies feasible, including equal sides. Below that domain CSS may overflow while required GSS constraints can fail; parity is not claimed there. Use `/compare.html` for the impossible-budget interaction and runtime benchmark.

`npm run test:pure` checks Chromium, Firefox, and WebKit across 102 geometry cases: width and content changes, collection sizes, both priority orders, and equality on/off. It also checks focus preservation during resizing, mobile page overflow, browser errors, and native layouts with JavaScript disabled. After `npm run build:fixtures`, run `GSS_TEST_PRODUCTION=1 npm run test:pure` against production output.

Geometry parity uses a 0.1 CSS-pixel tolerance. This is not a pixel-diff test, full accessibility audit, or cross-device performance study. The examples deliberately include cases where GSS is the worse choice.
