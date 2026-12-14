# 0001. Shared numeric geometry utilities

Status: accepted. Recommendation: share the contract and a fixture suite, not an implementation.
Resolves [johnhenry/constrain#17](https://github.com/johnhenry/constrain/issues/17). Third-consumer input from [johnhenry/ecmanim#200](https://github.com/johnhenry/ecmanim/issues/200).

## Context

Constrain, Window Algebra and ecmanim all talk about rectangles. Constrain#14 and window-algebra#21 already made the **declarations** match: `Point<T = number>`, `Size<T = number>` and `Rect<T = number>` (`Rect` extends both). Matching declarations do not prove the runtime behavior matches, so the question here is whether a separate dependency-free package of numeric geometry (intersect, union, inset and so on) would remove real duplication.

Inspected revisions: constrain `20d0303` (main), window-algebra `e4ed3b0` (main) and `origin/feat/wa-1-geometry-refs-edits` (head `7991547`), ecmanim `fed9107` (main, 0.16.1). `src/geometry/rect.mjs` is byte-identical on window-algebra main and on the branch; the branch adds `src/geometry/space.mjs` (marked "branch only" below). ecmanim main has no `Rect` or `Insets` type yet.

## Inventory

"Real" means executable numeric code that computes the operation. Paths are relative to each repository. "Site only" is demo code outside the published package.

| Operation | constrain | window-algebra | ecmanim |
| --- | --- | --- | --- |
| Translation | None numeric. Symbolic: `plus` / `minus` on an affine `Expression` (`model/expressions.mjs:11,17-23`); gaps in `rightOf` / `leftOf` / `above` / `below` (`model/recipes.mjs:25-31`). Site only: drag moves `box.x+dx` (`site/visuals.mjs:55`) | `translate(r, dx, dy)` (`src/geometry/rect.mjs:135`); CSS `translate` style (`src/css/compile.mjs:202`); world and viewport shifts in `convert` (`src/geometry/space.mjs:188-199`, branch only) | `Mobject.shift` / `moveTo` on 3D point arrays (`src/mobject/Mobject.ts:164-170`) |
| Scale | None numeric. Symbolic: `times` (`model/expressions.mjs:24-26`), row scaling `scale(item,n)` (`model/layout.mjs:9`), `scaled` (`model/scalars.mjs:18`). These scale linear forms, not rectangles | Uniform viewport scale only, `convertRect` (`src/geometry/space.mjs:201-207`, branch only) | `Mobject.scale` about a point, scalar or per axis (`src/mobject/Mobject.ts:172-186`), `stretch` (`:188`), `V.scale` (`src/core/math/vector.ts:19`) |
| Inset | Container `inset` is a required **constraint** per object, `x >= inset` and `x + width <= width - inset` (`model/layout.mjs:16,20`). One number, no per-side values, no rect result | `inset(r, number \| {top,right,bottom,left})` returns a rect and clamps size at 0 (`src/geometry/rect.mjs:31-35`); CSS padding from the `inset` modifier (`src/css/compile.mjs:121`) | None. `buff` is a scalar gap in `nextTo` / `toEdge` (`src/mobject/Mobject.ts:296-357`); Yoga padding in `FlexGroup` (`src/mobject/flex_group.ts:140`) |
| Expansion | None (`width` / `height` are solver variables) | `inset` with a negative amount (`rect.mjs:30`, doc comment) | `buff` / `padding` only, as above |
| Centers | Symbolic: `centerX`, `centerY` (`model/expressions.mjs:49`); `alignCenterX/Y`, `centerOn` (`model/recipes.mjs:20-35`) | `center(r)` returns a Point (`rect.mjs:10`); `"center"` placement resolves to `(extent - length) / 2` (`space.mjs:36`, branch only) | `getCenter()` from the bounding box (`Mobject.ts:250`), `center()` (`:313`), `V.midpoint` (`vector.ts:49`) |
| Corners and edges | Symbolic: `left`, `top`, `right`, `bottom` (`expressions.mjs:49`). No corner object. Site only: corner handles in the editor (`site/visuals.mjs:40-77`) | `right`, `bottom` (`rect.mjs:8-9`); `physicalEdges`, `logicalEdges`, `physicalEdge`, `logicalEdge` (`space.mjs:100-122`, branch only). No corner function | `getBoundaryPoint(direction)` / `getCorner(dir)` take a direction vector (`Mobject.ts:257-285`); `toCorner` (`:309`) |
| Containment | None numeric. `between` / `within` / `atLeast` / `atMost` are rules (`model/relations.mjs:35-40`); layout bounds are solver rows (`model/layout.mjs:20`) | `contains(r, point)`, half-open (`rect.mjs:12-13`); `clamp(r, container)` (`rect.mjs:122-133`). `containsLeaf` is tree membership, not geometry (`src/layouts/tree.mjs:25`) | Polygon ring nesting for contours (`src/layout/contours.ts:124`), winding number (`src/core/math/vector.ts:259`). No rect containment |
| Intersection / overlap | Solver side: packing overlap check in Rust, gap-aware, no tolerance (`extensions/rust/src/lib.rs:195-200`). Site only: the same test with a `1e-6` tolerance (`site/scene-model.mjs:19`) | `intersects` (strict, positive area) and `intersection` (`rect.mjs:15-22`); popup overflow arithmetic (`src/geometry/positioner.mjs:54-55`) | Line and polygon intersection, not rect: `lineIntersection`, `findIntersection` (`vector.ts:229-257`); boolean ops via a polygon library (`src/mobject/boolean_ops.ts:167,184`); circle overlap for packing (`src/layout/hierarchy.ts:1189`) |
| Union | None | `union(a, b)` bounding box (`rect.mjs:24-28`) | Bounding box over points (`Mobject.ts:235-248`); polygon union (`boolean_ops.ts:167`) |
| Distance | Solver and site: `Math.hypot` residuals (`extensions/rust/src/lib.rs:330`, `site/scene-model.mjs:37`); expression `hypot` (`model/relations.mjs:68`, evaluated at `model/nonlinear.mjs:37-40`) | `Math.hypot` for pinch and drag slop (`src/interaction/pinch.mjs:7`, `src/browser/touch.mjs:258`, `src/browser/input.mjs:1191`); axis `Math.abs` for edge snapping (`src/interaction/snap.mjs:37-40`) | `V.distance` on 3D vectors (`vector.ts:31`) |

Constrain's only numeric rectangle code is **site-only or solver-internal**: the demo overlap assertion, the Rust packer and `Math.hypot` evaluation. The published `model/` API has no rectangle predicates at all.

## Findings

**1. There is almost no actual duplication.** Real duplicates, same meaning and same input:

- Axis-aligned rectangle overlap: window-algebra `intersects` (strict, no tolerance), the Rust packer (touching is allowed once `gap` is added, so the same strictness) and `site/scene-model.mjs:19` (adds `1e-6` slack). Three implementations of one predicate, but one is a site assertion and one is Rust. A JavaScript package could replace at most the site line.
- Point distance by `Math.hypot`: one-liners in four places. Not worth a dependency.

Everything else is a **look-alike**, same name and different object:

- `inset`: Constrain's is a container-edge constraint on solver variables; window-algebra's returns a new rectangle. `Insets<T>` exists only in window-algebra.
- `center`: Constrain `centerX` / `centerY` are expressions (`x + width * 0.5`) usable inside rules; window-algebra `center` returns a numeric Point; ecmanim `getCenter` is the midpoint of a 3D bounding box in Y-up.
- `translate` / `scale`: Constrain's operate on affine expressions, window-algebra's on rects, ecmanim's on point sets of arbitrary mobjects, including rotation and 3D.
- `contains`: window-algebra tests a point against a rect; ecmanim contours test ring nesting; Constrain has none.

**2. Affine symbolic operations are a different category from numeric ones.** Constrain's translation, scale, centers, edges, gaps, `average`, `lerp` and `mirror` are *affine* (`constant + sum(coefficient * variable)`), which is what lets the solver invert and re-solve them. A numeric rect function cannot stand in for them. The rest is **nonlinear or discrete**: `min`, `max`, `clamp`, `abs`, `hypot`, `sqrt` (`model/nonlinear.mjs`, only with a nonlinear solver) and packing (discrete search). Rect `intersection`, `union` and `clamp` are compositions of `min` / `max`, so a symbolic version would need the nonlinear solver. None exists and none is proposed.

**3. Semantics differ where a shared function would have to pick a side.**

| Aspect | constrain | window-algebra | ecmanim |
| --- | --- | --- | --- |
| Origin and Y | Container top-left, Y down (`docs/model.md`, "Coordinate convention") | Stage top-left, Y down; rects are physical (left-origin), only a placement's `x` is logical | Scene center, Y up, Z toward the viewer (`vector.ts:69-79`) |
| Rect shape | `{x,y,width,height}`, `x/y` top-left | Same | No rect. `BoundingBox {min:[x,y,z], max:[x,y,z]}` (`Mobject.ts:27`) |
| Dimensions | 2D | 2D | 3D |
| Edge inclusivity | Packing: touching allowed. No point predicate | Point: left/top inclusive, right/bottom exclusive. Rects: touching is not an intersection | Bounding box edges inclusive by construction |
| Degenerate rects | Layouts enforce `minSize > 0` (`model/layout.mjs:16`) | `inset` clamps size at 0 and keeps `x + left`; `union` includes a zero rect's position; zero-size rects never intersect or contain | Empty mobject returns a zero box at the origin (`Mobject.ts:247`) |
| Non-finite input | `finite()` rejects NaN, Infinity and magnitude over 1e6 on every expression (`model/expressions.mjs:2`) | No guard in `rect.mjs`. NaN makes predicates false and arithmetic NaN | No guard; `Math.max(1e-12, ...)` avoids divide by zero in `replace` (`Mobject.ts:207-212`) |
| Tolerance | Exact in the solver, `1e-6` in the demo | Exact | `equals(a, b, eps = 1e-8)` (`vector.ts:51`) |
| Rounding | None | None | None |
| Spaces | One plane; adapters convert | stage, output, viewport, world (translation plus uniform scale) | local, world, camera; projection stays in the renderer |

Two differences are intrinsic: Y direction (Y-up scene versus Y-down UI) and dimensionality (3D points). Both belong to the adapter, which is the position all three repositories already take.

**4. 3D points and transforms have one consumer.** Only ecmanim uses 3D points or general transforms (rotation, camera projection). Window-algebra restricts itself to translation plus uniform scale, and Constrain to axis-aligned affine rows. A shared 3D or transform type is **not** justified. Measurement, shaping and camera projection stay in the renderer, as ecmanim#200 says.

**5. Round-trip fixtures are the shareable asset.** The prototype tests convert a centered Y-up box, a top-left Y-down rect and an RTL stage through each other and back, with exact equality for representable values and under `1e-12` for a 1.1 viewport scale. That is the behavior that matters when rectangles move between the libraries, and a fixture expresses it without coupling the packages.

## Prototype

`tooling/geometry-eval/geometry.mjs` (104 lines, no dependencies) implements `rect`, `right`, `bottom`, `center`, `corners`, `translate`, `scale`, `inset` / `expand` with `Insets<number>`, `contains`, `containsRect`, `intersects` / `intersection` / `overlapArea` with an optional `epsilon`, `union`, `distance`, `rectDistance`, and explicit conversions `fromCenteredYUp` / `toCenteredYUp`, `mirrorInline`, `toViewport` / `fromViewport`.

`tooling/geometry-eval/geometry.test.mjs` has 19 tests: half-open containment, touching rects, zero, negative and NaN rects, over-inset, `0.1 + 0.2` slivers with and without `epsilon`, inverse-translate drift, Y direction, RTL mirror as its own inverse, viewport round trip, a full chain, and agreement with window-algebra's real `rect.mjs` (a verbatim copy, `wa-reference.mjs`, used only as an oracle). Run `node --test tooling/geometry-eval/*.test.mjs`. Neither the folder nor this document is in the package `files` list.

Rules the prototype pins, which any shared code would have to agree on: half-open point containment; touching is not intersecting; an empty rect contains and intersects nothing; no rounding, with an explicit `epsilon` for overlap. It has one deliberate divergence from window-algebra: `union` skips an empty rect, where window-algebra's stretches the bounds to the empty rect's position (`WA.union(a, zero rect at 20,20)` grows to 20 by 20). The test "documented divergences" records both results.

## Costs

**Bundle** (esbuild 0.28.2, `--bundle --minify --format=esm`, then `gzip -9`):

| Artifact | Minified | Gzip |
| --- | --- | --- |
| Prototype, all exports | 2,410 B | 1,014 B |
| Prototype, six operations (intersects, intersection, union, inset, contains, rectDistance) | 1,065 B | 492 B |
| window-algebra `rect.mjs` today (also has `constrainSize`, `clamp`, aspect and increment hints) | 2,505 B | 1,058 B |
| `@johnhenry/constrain` model entry, for scale | 47,095 B | 16,748 B |

A shared module costs about 0.5 to 1 KB gzipped where used. Size is not the objection; the benefit is. Constrain would take a dependency to ship code its published API never calls.

**Maintenance:**

- **Release coupling.** A semantic fix (for example the empty-rect `union` rule) would wait on one package release before three repositories could adopt it. Versions today: window-algebra 0.1.4 with a breaking 0.2.0 queued, Constrain 0.1.0, ecmanim 0.16.1 with a lockstep sibling. Each has its own publish flow; a fourth stream with trusted publishing and a lockstep policy is recurring work for about 100 lines.
- **Versioning.** Changing a default in `intersects` (for example adding an `epsilon`) is breaking for all consumers at once, where today each library can change alone. Structural types avoid this, because TypeScript compares shapes.
- **Verification.** The 19 tests cost the same whether code is shared or copied. Copying roughly 30 lines per repository is cheaper than the release machinery.
- **Constrain's rule.** The core takes no runtime dependency on window-algebra or ecmanim (`docs/model.md`). A shared package would be the first runtime dependency of `model/`.

## Recommendation

**Share the contract and a fixture suite. Do not extract an implementation package.**

1. **No geometry package now.** There is one true duplicate worth sharing (rect overlap); it lives in different languages and layers, and Constrain's published code needs none of it. The cost is a fourth release stream for under 100 lines.
2. **Keep structural compatibility.** `Point<T = number>`, `Size<T = number>` and `Rect<T = number>` stay exactly as shipped by constrain#14 and window-algebra#21. `Insets<T>` stays a window-algebra type. This holds whatever is decided here: it needs no package and no import in either direction, and the prototype is written against exactly those shapes.
3. **The convention is the shared asset.** Top-left origin, Y down, half-open, empty rects, no implicit rounding, and explicit adapters for Y-up, RTL and viewport are already documented in `docs/model.md`. Window-algebra and ecmanim should link to it and keep their own implementations.
4. **Reuse the tests as a conformance fixture** if another implementation of rectangle operations appears. The agreement test against window-algebra's `rect.mjs` and the Y-up / RTL / viewport round trips can be copied into any consumer with no dependency. ecmanim#203's round-trip fixtures can adopt the same cases (centered Y-up, top-left Y-down, RTL).
5. **No 3D points or transforms** in any shared surface. Only ecmanim uses them.
6. **Revisit when** a fourth consumer needs `intersection` / `union` / `inset` at runtime, when two repositories hit a bug caused by differing edge or empty-rect rules, or when Constrain exposes numeric rectangle helpers in its public API. Then extract the prototype (about 1 KB gzipped) with its tests unchanged.

If the empty-rect `union` rule should be unified, file it as a window-algebra issue; it needs no new package.

## Structural compatibility

Unchanged by this decision. Constrain's `Point`, `Size` and `Rect` (`model/index.d.mts:5-9`) and window-algebra's (`src/types/state.d.mts`, branch) share names, defaults and `Rect extends Point, Size`, so a numeric `Rect` passes between the libraries with no import. The differences recorded in `docs/model.md` ("Coordinate convention") stand: no `Insets` in Constrain, physical edges only, `centerX` / `centerY` as expressions.
