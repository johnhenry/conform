# Documentation

Start with the repository [README](../README.md) for build prerequisites and the public demo. This is an experimental local package, not a published historical-GSS-compatible release.

## Current implementation

| Guide | Covers |
| --- | --- |
| [Decision guide](decision-guide.md) | When native CSS is sufficient and when a solver may justify its cost |
| [Language](language.md) | Syntax, ownership, geometry, units, strengths, collections, and limits |
| [CSS-first layouts](css-first.md) | Measured DOM inputs and CSS custom-property outputs |
| [Typed values](typed-values.md) | Application inputs, signed/scalar variables, virtual rectangles, connections, and migration |
| [Browser API](browser.md) | Vite, runtime compilation, registration, mounting, events, and cleanup |
| [Architecture](architecture.md) | Rust model/compiler/solver, native API, Wasm, and expansion |
| [Public site](site.md) | Relationship editor, optional worker, signal demos, recovery, and verification |
| [Limitations](limitations.md) | Implemented behavior versus unsupported features |

## Proposals and extension boundaries

[Configurable core recovery](recovery-design.md) is a proposal; its option names are not callable API. [Solver extensions](solver-extensions.md) separates the implemented shelf heuristic from candidate external backends, which are not integrated.

## Historical regression fixtures

[Constraint Lab](demo-lab.md), [Constraint Observatory](observatory.md), and [CSS comparison](pure-css.md) describe retained test fixtures, not pages in the public site. The workspace, collection workbench, and allocator comparison are documented in the CSS-first/browser guides.

| Surface | Development command | Production build | Output |
| --- | --- | --- | --- |
| Public site | `npm run dev` (port 4173) | `npm run build:example` | `site/dist/` |
| Regression fixtures | `npm run dev:fixtures -- --port 4180` | `npm run build:fixtures` | `tests/fixtures/composition/dist/` |

Run `npm run build` first to create the native compiler, Wasm, and payload metrics. Browser tests launch their own server and require Playwright Chromium/WebKit. `npm run check` covers Rust formatting, Clippy, native tests, rustdoc, and Node tests; it does not run browser tests. Set `GSS_TEST_PRODUCTION=1` for browser suites after building their corresponding surface. `npm run test:css` probes native CSS directly and needs no site build. See [CI](../.github/workflows/ci.yml) for the full development/production matrix.
