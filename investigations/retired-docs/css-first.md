# CSS-first constraint layouts

Use CSS for structure, typography, flow, and responsive rearrangement. Add GSS when dimensions need to negotiate competing preferences. The [workspace demo](http://127.0.0.1:4180/workspace.html) uses Grid for placement and two solver-produced CSS custom properties for track sizes.

Run `npm run build` once, then `npm run dev:fixtures -- --port 4180`. Open `/workspace.html` on that fixture server. Try 760px and switch the protected panel; then drag below 720px or disable constraints entirely.

## Local aliases, not IDs

```css
@layout .composition explicit {
  photo: one(> .photo);
  caption: one(> .caption);

  input photo.width;
  output caption.width;
  caption.width == photo.width;
}
```

`photo` is a local alias selecting exactly one element inside each matching composition. It can select an ID using `photo: one(#hero-photo)`, but references still use `photo.width`. `#photo.width` is not GSS reference syntax. Forward binding declarations are allowed.

`input photo.width` reads a DOM measurement; a typed declaration such as `input pointerX: length` instead reads an application-supplied number (see [typed inputs](typed-values.md)). `output` grants write access. Both sides of an equation still participate in solving, but inputs are substituted as fixed values. Here the image retains its native CSS width; only the caption width is written.

## Are declarations optional?

Yes, for compatibility. A layout without `explicit` or any access declarations keeps its existing inferred-ownership behavior. Adding **either** `input` or `output` switches the entire layout to strict ownership. `explicit` also enables strict checking with no declarations, so accidentally missing declarations cannot silently infer ownership.

Every referenced element property must be declared. `root` is implicitly measured and read-only; do not declare it. A property cannot be both input and output, and aliases such as `width` and `inline-size` denote the same property. Output declarations are limited to primitive positions and sizes. Derived edges/centers can be inputs, or can be computed from declared primitive components in positioned mode. Inputs whose geometry depends on an output on the same box are rejected.

An output declaration grants ownership even if no equation mentions it; measured-value stays then preserve that dimension. Existing `positioned` layouts and helpers remain available. Mixed CSS/GSS files remain supported, and inline auto loading remains an optional import. No existing syntax was removed.

## Prefer custom properties when CSS owns layout

```css
.workspace {
  display: grid;
  grid-template-columns:
    var(--sidebar-width, 240px)
    minmax(0, 1fr)
    var(--inspector-width, 280px);
  gap: 16px;
}

@layout .workspace explicit when(min-width: 720px) {
  sidebar: one(> .sidebar);
  inspector: one(> .inspector);

  output sidebar.width as --sidebar-width;
  output inspector.width as --inspector-width;

  sidebar.width >= 160px;
  inspector.width >= 180px;
  sidebar.width + inspector.width + 312px <= root.width;

  prefer-sidebar: sidebar.width == 240px !medium;
  prefer-inspector: inspector.width == 280px !strong;
}
```

`as --name` writes a pixel value to a custom property on the layout root. It does **not** write inline width, position, or box-sizing on the bound element. CSS must consume the variable so that the element's actual border-box dimension matches the solved dimension. A disconnected mapping, a conflicting min-width, margins that reduce the track's item size, or an `!important` override can produce `GEOMETRY_OVERRIDE`.

These geometry outputs remain tied to a bound element's size. For an independent quantity, declare `var gap: length; output gap as --gap;`; internal length exports do not need a corresponding DOM box. Custom-property targets must be unique within a layout and use ASCII letters, digits, underscores, or hyphens after `--`. They are available on DOM size outputs, internal numeric values, and primitive virtual-rectangle outputs. Numeric exports use unitless values for `number` and pixels for lengths; virtual exports do not require a matching DOM box. Use direct `output caption.width` when a custom property adds no value.

The root is measured as its content box; bound element sizes are border boxes. Avoid incidental padding/borders or account for them explicitly. Direct dimension outputs set border-box sizing. Custom-property outputs leave box-sizing to CSS.

## Responsive activation and fallback

```css
.workspace-shell { container: workspace / inline-size; }
@container workspace (width < 720px) {
  .workspace { grid-template-columns: 1fr; }
}
```

`when(min-width: 720px)` activates at **root content width >= 720px**. It accepts one nonnegative finite pixel threshold, not a general CSS query. Put it last in the layout header; when combining modifiers use `positioned explicit when(...)`.

Below the threshold the browser controller releases all owned properties, restores their prior inline values/priorities, clears its last solution and diagnostic, and stops resolving bindings. It keeps observing the root so it can reactivate. Missing mobile-only bindings therefore do not cause errors while inactive. Application changes to owned properties are preserved during cleanup.

Match the CSS container query and the activation guard deliberately: the demo's container and layout root have the same content width. Native `solve()` operates on the supplied snapshot without evaluating browser activation; non-browser callers decide when to solve.

`controller.active` reports eligibility, not success. `ready` resolves on initial stabilization, diagnostic, **or inactivity**. `data-gss-active="false"` marks an inactive root. The bubbling `gss:activation` event carries `{ active: boolean }`; use `gss:layout` for a committed solution and `gss:error` for failures. Disposal removes the markers.

Inputs and outputs can still form feedback loops through CSS or intrinsic text wrapping. Bounded settling, cycle diagnostics, and rollback remain in place. Choose a root whose width is externally determined; output-dependent activation can oscillate and is not a supported breakpoint strategy.

## Named diagnostics

A comparison may have a unique identifier before `:`:

```css
prefer-sidebar: sidebar.width == 240px !medium;
```

The solution's `violations[].constraint_id` and conflict messages retain this identifier. Labels attach to a single comparison, not a helper or nested label. Unnamed constraints retain generated identifiers. Labels do not change priority or source order.

## Integration and verification

Import the stylesheet using the existing Vite plugin, or call `compile` and `register`. No new application framework or JavaScript configuration is required.

Compiled programs using access declarations or activation guards emit format version 2. Collections, variables, groups, and non-default weights emit version 3. Typed numeric inputs, signed/scalar variables, and virtual rectangles emit version 4. The current runtime accepts versions 1–4; older runtime builds can reject newer formats. This is a GSS runtime version, not a web-browser version. Legacy-only stylesheets continue emitting version 1. Update compiler and runtime artifacts together. Rust `Layout` now also has `access`, `min_width`, and `blocks` fields; callers constructing struct literals must initialize them (typically `None`, `None`, and an empty vector for legacy layouts).

```sh
npm run check
npm run test:workspace
npm run build:fixtures
GSS_TEST_PRODUCTION=1 npm run test:workspace
```

The browser tests cover real Grid geometry, named priority changes, responsive activation and binding recovery, read-only measurements, CSS override diagnostics, disposal, and mobile overflow in Chromium, Firefox, and WebKit. Existing composition and lab tests cover legacy compatibility. The demo uses separate `workspace.css` and `workspace.gss` files for clarity; separation is not required by the compiler.

See the [collection workbench](http://127.0.0.1:4180/collections.html) and the [language reference](language.md#collections-and-pairing) for dynamic collections, internal lengths, explicit pairing, optional bindings, and policy groups.

Historical demo links use the regression fixture server: `npm run dev:fixtures -- --port 4180`. The rebuilt public site runs at port 4173; see [site.md](site.md).
