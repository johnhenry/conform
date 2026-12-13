# Demo site

The site has four public pages. Start (`/`), Workspace (`/workspace.html`), Solver lab (`/extensions.html`), and API (`/api.html`). `/editor.html` and `/studio.html` redirect to the workspace for existing bookmarks.

`tooling/demo-shell.mjs` renders shared navigation, active-page labels, section links, skip link, and footer into HTML during development and builds. `site/demo.css` owns common colors, typography, focus treatments, and responsive layout. Navigation works without client JavaScript; interactive examples require it.

The Start page explains owned property references, share/equation descriptors, and generic width/height distribution, with a separate scalar-affine example. Start also includes timeline, palette, product and per-method examples. API contains the method descriptions and links back to the corresponding examples. The workspace is a full layout editor. The editor uses the property model and adds worker scheduling, local persistence, editable JavaScript, and replay measurements. Applying code updates the same model and undo history as the forms; unapplied drafts are preserved. The lab independently validates specialized solver outputs and renders them directly in SVG. It does not run a second layout solver over the result.

## Commands

- `npm run dev`: serves the site on port 4173 by default.
- `npm run build:example`: builds `site/dist/`.
- `npm run test:demo-shell`: checks shared navigation, anchors, keyboard skip, mobile overflow, and navigation without JavaScript in three browser engines.
- `npm run test:api`: checks the API and its live examples.
- `npm run test:editor`: checks the editing workflow and replay.
- `npm run test:extensions`: checks specialized algorithms and their previews; requires prepared extension assets.

Set `GSS_TEST_PRODUCTION=1` after building to test production output. CI runs both development and production checks. The default site build does not compile source-language stylesheets or include the former studio runtime.

The API page includes a static method reference generated from `tooling/api-reference.mjs`, covering property-model, scalar-affine, and specialized runner APIs. Entries include signatures, arguments, limits, results, and failure behavior. Each entry links to its example on Start. The reference is readable without JavaScript. Solver lab exposes adapter/worker source on demand alongside each call example.

Solver sections are generated from `site/solver-section.html` by `tooling/solver-sections.mjs`, with family-specific IDs and independent client state.
