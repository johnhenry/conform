# Language reference

A `.gss` file contains ordinary CSS and top-level `@layout` blocks. CSS outside those blocks passes through to the browser. Constraint syntax is processed by the Rust compiler; it is not native CSS.

## Regions and bindings

```css
@layout .card {
  image: one(> .image);
  image.inline-size == root.inline-size / 2;
}

@layout .canvas positioned {
  card: one(> .card);
  card.inline-start == 16px;
  card.block-start == 16px;
}
```

The default is `flow`, which permits DOM size constraints only. `positioned` also permits DOM position constraints. Internal numeric values and virtual rectangles have no DOM positioning side effects and can be used in either mode. The browser creates one instance for every matching root. A root may have one active layout controller in this release; combine rules into one block rather than declaring multiple overlapping blocks.

`root` is reserved and always refers to measured region geometry. Bindings use ASCII identifier names, including hyphens. Selectors remain browser selectors; use `> .child` for direct children. `one()` rejects zero or multiple matches. Forward references to declared bindings are supported. Two aliases may not select the same DOM element.

Simple statements require semicolons; collection and policy blocks end with a closing brace. Layout blocks must be top-level: nesting them in `@media`, `@container`, another layout, or a style rule is rejected. Native responsive CSS outside the layout block remains available.

## Geometry

| Property | Meaning | Accepted alias |
| --- | --- | --- |
| `inline-start` | Position on the inline axis | `left`, `x` |
| `block-start` | Position on the block axis | `top`, `y` |
| `inline-size` | Size on the inline axis | `width` |
| `block-size` | Size on the block axis | `height` |
| `inline-end` | Inline start plus inline size | `right` |
| `block-end` | Block start plus block size | `bottom` |
| `center-inline` | Inline start plus half inline size | `center-x` |
| `center-block` | Block start plus half block size | `center-y` |

The Rust model uses logical axes. The initial browser adapter supports horizontal-tb/LTR only. Root measurements describe the content box; element sizes describe border boxes. Root coordinates start at zero. Positioned offsets account for padding, borders, and root scrolling.

### Explicit inputs and outputs (recommended)

Use `@layout .card explicit` and declare `input image.width; output caption.width;`. Root geometry is implicitly read-only. Any access declaration enables strict checking for the whole layout, even without `explicit`. Undeclared element references are errors. `output caption.width as --caption-width;` routes that size output to a root CSS custom property; CSS must produce the declared border-box size from it. See [CSS-first layouts](css-first.md) for the full contract and migration examples.

`photo` in `photo.width` is a local binding name, not an ID or selector. Input dimensions remain browser-owned. Direct output dimensions are solver-owned.

### Legacy inferred ownership

An explicitly referenced element size becomes solver-owned. A start, end, or center reference makes the corresponding position solver-owned. Derived end/center properties use measured sizes unless a size is also explicitly referenced elsewhere in that layout.

For example, `below(caption, photo)` controls block positions but leaves both heights measured by the browser. `photo.block-size == 200px` additionally controls photo height. This lets text and aspect ratios retain native intrinsic sizing when height is not constrained.

References on both sides participate in solving; an equation is not a one-way assignment. `root` values remain fixed inputs. Uncontrolled properties retain their measured values.

## Expressions

```css
image.inline-size == root.inline-size * 0.6;
image.block-size == image.inline-size / 1.5;
image.inline-size <= root.inline-size - 2rem;
```

Supported relations: `==`, `<=`, `>=`. Strict `<` and `>` are not supported. Arithmetic follows normal precedence and supports parentheses, unary signs, and exponent notation.

Supported units: `px`, `rem`, `em`, `vw`, `vh`. Unitless numbers are scalars; unitless zero can be used as a length. Nonzero lengths need a unit. `rem` uses document font size, and `em` uses the layout root's font size, not each bound element's font size. `vw`/`vh` use viewport measurements.

Percentages are deliberately rejected: use `root.inline-size * 0.5` or another explicit reference. Native CSS outside layout blocks still supports its usual units and functions.

Multiplying two solved expressions or dividing by a solved expression is rejected. Lengths cannot be added to dimensionless scalars or multiplied together. A constant aspect ratio is linear and supported.

`calc()` groups an affine expression. `min()`, `max()`, and `clamp()` may depend on root measurements, explicitly declared inputs, and constants, but not solved outputs:

```css
image.inline-size == min(24rem, root.inline-size - 2rem);
image.inline-size == clamp(12rem, root.inline-size / 2, 30rem);
```

## Helpers

| Helper | Expansion |
| --- | --- |
| `center-inline(a, b)` | `a.center-inline == b.center-inline` |
| `center-block(a, b)` | `a.center-block == b.center-block` |
| `match-inline-size(a, b)` | `a.inline-size == b.inline-size` |
| `match-block-size(a, b)` | `a.block-size == b.block-size` |
| `below(a, b, gap: 1rem)` | `a.block-start == b.block-end + 1rem` |
| `above(a, b, gap: 1rem)` | `a.block-end == b.block-start - 1rem` |
| `beside(a, b, gap: 1rem)` | `a.inline-start == b.inline-end + 1rem` |
| `contain(a, b, padding: 1rem)` | Four edge inequalities keeping `a` within `b` |

Gap and padding default to zero. Optional arguments take expressions. Helpers can carry strengths, for example `center-inline(a, root) !strong;`. Containment does not resize unconstrained dimensions or choose a packing arrangement; incompatible required rules produce an error.

## Priorities and stability

```css
panel.inline-size >= 180px !required;
panel.inline-size == 280px !strong;
panel.inline-size == root.inline-size / 3 !medium;
panel.inline-size == 240px !weak;
```

Unmarked rules are required. Preferences minimize absolute equality error or one-sided inequality violation, separately for strong, medium, and weak tiers. Each optimum is retained while lower tiers are solved. A final stay objective favors measured geometry after all explicit preferences.

Residuals are divided by the largest absolute variable coefficient before optimization. Algebraically scaled spellings therefore have equivalent preference costs. Reported violation errors use the original expression's units. Required constraints and tier optima are subject to numerical tolerance (`1e-7` normalized feasibility tolerance).

Source order is not CSS specificity or a priority weight. Separate active constraints accumulate. Weights such as `!strong(2)` multiply error cost within a tier; they never outrank a higher tier. CSS-cascade emulation is not implemented. Equal-cost solutions can depend on the supplied measured geometry; stable ordering does not guarantee identical pixels across fonts or browser engines.

## Diagnostics and limits

Compiler and solver diagnostics include `code`, `message`, and `span` (`offset`, one-based `line`, one-based character `column`). Helper-generated rules retain their originating source location. Required conflicts identify a rule in the first infeasible required prefix, not a guaranteed minimal conflicting subset.

Limits: source size 1 MiB; 128 layouts per stylesheet; 128 bindings and 2048 expanded constraints per layout; expression nesting 64 levels. The solver validates finite inputs and supported numeric ranges. Large or ill-conditioned systems may fail with a numerical diagnostic even if the ideal mathematical system is feasible.

## Activation and named constraints

`@layout .workspace explicit when(min-width: 720px)` activates the browser controller only at or above the root's content width threshold. Below it, outputs are released and native CSS takes over. The condition accepts one nonnegative pixel threshold; it is not a general media/container-query parser. The browser resolves initial readiness even when inactive. Native solver callers handle activation themselves.

Name a comparison with `prefer-sidebar: sidebar.width == 240px !medium;`. Names must be unique; violations and conflict diagnostics retain them. Labels cannot be nested and do not apply to helpers. See the [CSS-first guide](css-first.md) for event and lifecycle details.

## Collections and pairing

```css
@layout .toolbar explicit {
  items: all(> .item);
  each(item in items) {
    output item.width;
    item.width >= 80px;
    preferred: item.width == 140px !strong;
  }
  sum(items.width) + max(0, count(items) - 1) * 12px <= root.width;
}
```

`all()` selects zero or more elements in DOM order. `each()` instantiates its body once per member. Collection references require iteration or aggregation: `items.width == 100px` is rejected rather than implicitly broadcast. No element may be selected by two bindings in one region. DOM insertion, removal, and reordering rebuild the membership and restore styles on former members.

`sum(items.width)` returns a length; an empty sum is `0px`. `count(items)` is a dimensionless scalar; an empty count is `0`. Clamp the gap count using `max(0, count(items) - 1)` so the empty case has no negative spacing. Summation can include solved outputs. `min(items.width)` and `max(items.width)` require measured inputs and a nonempty collection; empty extrema report `empty_aggregate`. They do not add nonlinear solving.

```css
adjacent(previous, next in items) {
  next.width == previous.width + 16px;
}
zip(label, field in labels, fields) {
  field.width == label.width + 32px;
}
```

`adjacent()` visits consecutive pairs, producing no constraints for zero or one member. `zip()` pairs two `all()` collections by index and rejects unequal lengths with `zip_cardinality`; two empty collections are valid. Aliases are local to the block, distinct, and cannot shadow layout bindings or `root`. Declare inputs/outputs in `each()` and use pairing blocks to add relationships. No Cartesian products, implicit broadcasting, or truncation are performed.

Collection blocks can contain access declarations, comparisons, and helpers. Binding and variable declarations stay at layout scope. Nested blocks are deliberately rejected. A region supports at most 128 expanded bindings (including internal variables), 128 template blocks, and 2048 expanded constraints. Template bodies are validated against synthetic members even when actual membership is empty; invalid syntax cannot hide in an empty collection.

## Internal length variables

```css
var gap: length;
output gap as --gap;
gap >= 8px;
gap <= 32px;
preferred-gap: gap == 24px !strong(2);
compact-gap: gap == 12px !strong;
```

Declare variables before their bare-name output declarations. `length` variables are nonnegative solved lengths, not DOM measurements, and automatically receive output ownership. Explicit ownership is therefore used for layouts containing variables; declare any referenced element inputs/outputs as well. An unexported variable stays internal. `output gap as --gap` writes pixels on the root without requiring a bound element to have that size. CSS may use it for gaps, Grid tracks, padding, or other lengths. Typed `number` and `signed-length` variables are also available; see [typed values](typed-values.md). Angle, color, and arbitrary string variables are not implemented.

Unlike geometry outputs, internal variable exports have no DOM size equality to verify. The normal write-ownership and bounded reconciliation rules still apply. Browser stays preserve the last committed internal value between solves. Read the typed value as `solution.values.gap` (`{ value, value_type }`). For compatibility with the geometry solver, the value also appears as `solution.boxes.gap.inline_size`; it is not a DOM box.

Preference weights are finite positive scalars up to 1000000; the default is 1. They multiply normalized residual cost within the chosen tier. For example, `!strong(2)` can beat `!strong`, but any strong preference still precedes all medium preferences. Weights do not relax required constraints. Each expanded preference has its own cost; adding members can change a tier's aggregate objective.

## Optional bindings and policy groups

```css
badge: optional(> .badge);
when present(badge) {
  output badge.width;
  badge.width == 140px;
}

group spacious {
  gap >= 20px;
}
```

`optional()` accepts zero or one element; more than one is a cardinality diagnostic. References and declarations for it must be inside its `when present()` block. Absence removes those constraints and ownership. Presence is not inferred by silently deleting unrelated constraints.

Named groups are enabled initially. `controller.setGroup('spacious', false)` disables the block and schedules a new solve. Any outputs declared only inside the disabled group are released. Shared access declarations should live outside groups. Groups are currently flat, contain comparisons/helpers/access declarations, and cannot nest iteration or presence blocks. General boolean/media query expressions and exclusive-group selection are not implemented. Source replacement remains available through compile/register or the native session API.

Expanded rule names retain user labels with block/index prefixes, and preserve source spans. Inspection exposes these actual expanded rules. Collection keys such as `@items/0` identify current DOM-order slots, not permanent element IDs.

## Typed application inputs and virtual rectangles

Version 4 adds `input pointerX: length;`, `input factor: number;`, `var amount: number;`, `var offset: signed-length;`, and `virtual area: rect;`. Virtual coordinates are signed; their dimensions are nonnegative. Required constraints remain the default. [Full syntax, dimensions, and examples](typed-values.md).
