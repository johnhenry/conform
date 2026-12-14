# Demo site

The site has six public pages. Start (`/`), Workspace (`/workspace.html`), Solver lab (`/extensions.html`), Compare (`/compare.html`, an editor, a live preview and a console on a desktop with Window Algebra alone and with persistent relationships: snapping, the link inspector, groups and conditions), Windows (`/windows.html`, the Earth and Mars comparison of linked Window Algebra windows), and API (`/api.html`). `/editor.html` and `/studio.html` redirect to the workspace for existing bookmarks.

`tooling/demo-shell.mjs` renders shared navigation, active-page labels, section links, skip link, and footer into HTML during development and builds. `site/demo.css` owns common colors, typography, focus treatments, and responsive layout. Navigation works without client JavaScript; interactive examples require it.

The Start page explains owned property references, share/equation descriptors, and generic width/height distribution, with a separate scalar-affine example. Start also includes timeline, palette, product and per-method examples. API contains the method descriptions and links back to the corresponding examples. The workspace is a full layout editor. The editor uses the property model and adds worker scheduling, local persistence, editable JavaScript, and replay measurements. Applying code updates the same model and undo history as the forms; unapplied drafts are preserved. The lab independently validates specialized solver outputs and renders them directly in SVG. It does not run a second layout solver over the result.

## Interactive examples

[Start](https://johnhenry.github.io/constrain/#examples) puts four models side by side on wide screens. The envelope shares a fixed second, spacing tokens maintain ratios, the crop pins the opposite corner during resizing, and the headline accepts edits from either the viewport or the type size. The type preview scales the column to fit the card and renders the solved font size in CSS pixels. The CSS clamp example describes the one-way calculation in a real viewport.

In the [timeline](https://johnhenry.github.io/constrain/#timeline), drag the blue cut or focus it and use the arrow keys. Locking the total keeps the sequence at 12 seconds. Unlocking pins the current length of clip B instead. The cut control spans 1–11 seconds in both modes. The playhead switches from Earthrise to Mars at the cut. Before cut and At cut compare the last tenth of a second of A with the first frame of B. Both clips simulate pans across still images. No video file or decoder is needed.

The local asset [earthrise.jpg](https://github.com/johnhenry/constrain/blob/main/site/earthrise.jpg) is [Earthrise by William Anders, Apollo 8, NASA](https://science.nasa.gov/resource/image-earthrise/). Clip B uses [mars.jpg](https://github.com/johnhenry/constrain/blob/main/site/mars.jpg), a [Viking mosaic from NASA](https://science.nasa.gov/photojournal/global-color-views-of-mars/). The page renders the crop overlay and pans in CSS.

## Commands

- `npm run dev`: serves the site on port 4173 by default.
- `npm run build:example`: builds `site/dist/`.
- `npm run test:demo-shell`: checks shared navigation, anchors, keyboard skip, mobile overflow, and navigation without JavaScript in three browser engines.
- `npm run test:api`: checks the API and its live examples.
- `npm run test:editor`: checks the editing workflow and replay.
- `npm run test:windows`: drives the Windows page with real pointer drags, resizes, undo, the bypass, desktop resizing and narrow screens (`CONSTRAIN_ENGINES=chromium` limits the engines).
- `npm run test:extensions`: checks specialized algorithms and their previews; requires prepared extension assets.

Set `CONSTRAIN_TEST_PRODUCTION=1` after building to test production output. CI runs both development and production checks. Run `npm run test:browser` for all four current demo suites. After building extensions and the site, `npm run check:branding` checks source files, built assets and the npm package contents. The original MIT attribution and the previous workspace storage key are preserved.

The API page includes a static method reference generated from `tooling/api-reference.mjs`, covering property-model, scalar-affine, and specialized runner APIs. Entries include signatures, arguments, limits, results, and failure behavior. Each entry links to its example on Start. The reference is readable without JavaScript. Solver lab exposes adapter/worker source on demand alongside each call example.

Solver sections are generated from `site/solver-section.html` by `tooling/solver-sections.mjs`, with family-specific IDs and independent client state.

The API reference uses the TypeScript compiler in `tooling/type-reference.mjs` at build time to resolve overloads and link types to definitions. The browser receives static HTML. Restart the development server after editing declarations to refresh the cached signatures.

Each type needs a task group, summary and related method names in `tooling/type-guide.mjs`. The compiler resolves import paths through package exports. Shared entry points use the first public path as the displayed import. Private signature helpers keep stable links and explanations. Interfaces with a private unique-symbol brand show how to obtain their value. The generator omits their implementation shape and retains public protocol methods on ordinary interfaces.

Run `npm test` for coverage and link checks, `npm run test:package` to compile public type imports against the tarball, and `npm run test:demo-shell` for browser navigation.
