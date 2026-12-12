# Typed inputs, virtual geometry, and region connections

These features compile to program version 4. Versions 1–3 remain supported. They use the existing linear solver and browser ownership system; they do not add nonlinear optimization or incremental tableau reuse.

## Application inputs

```css
@layout .canvas positioned explicit {
  input pointerX: length;
  card: one(> .card);
  output card.x;
  follow-pointer: card.x == pointerX !strong;
}
```

```js
import { compile, register } from '@gss/layout';

// source contains the complete @layout block above.
const program = await compile(source);
const registration = register(program, { inputs: { pointerX: 40 } });
await registration.ready;
const controller = registration.controllers[0];
controller.setInputs({ pointerX: 120 });
```

`setInputs` validates a partial update atomically and schedules a solve. It does not recompile source, create another controller, or replace the solver session. It returns synchronously; observe `gss:layout`/`gss:error` for the outcome. `ready` still describes initial readiness, not every subsequent update. Identical input values do not schedule additional work. `batch` coalesces updates with other synchronous changes.

Inputs are immutable during a solve. A soft relationship to an input may be violated; the input itself never changes. Length values passed from JavaScript are CSS pixels, including negative positions. `number` inputs are dimensionless. `input shift: signed-length` is also accepted; both length input types permit signed fixed values. The nonnegative bound belongs to solved `var name: length` values, not external inputs. Values must be finite and at most 1e12 in magnitude. Unknown keys and invalid values throw before any value in the patch is applied. Every declared numeric input needs a value, even if currently unused. Missing input values produce a `missing-input` diagnostic; they can be supplied later to recover.

`controller.inputs` and `inspect().inputs` are detached snapshots. For a program managing different regions, initialize each scope explicitly:

```js
register(program, {
  inputs: (root, layout) => root.matches('.source')
    ? { request: 0.65, shift: 0 }
    : { incoming: 0.65 },
});
```

Native Rust callers pass a `BTreeMap<String, f64>` in `Snapshot.inputs`. Older JSON snapshots may omit it. Native callers constructing Rust struct literals must now initialize that field. Manually constructed `Binding` values also require `value_type` (`None` for ordinary DOM bindings). Input dimensions come from declarations, not numeric JSON values.

## Typed solved values

```css
input request: number;
input shift: length;
var intensity: number;
var offset: signed-length;
output intensity as --intensity;
output offset as --offset;
intensity == clamp(0, request, 1);
offset == shift;
```

`var name: length` retains its existing nonnegative semantics. `signed-length` permits negative lengths. `number` is a signed dimensionless scalar. Neither new type has arbitrary rectangle properties. Multiplying two solved unknowns remains nonlinear and is rejected; a fixed numeric input can multiply a solved length.

Numeric CSS outputs serialize without units; lengths serialize with `px`. Styling stays in CSS:

```css
.preview {
  opacity: var(--intensity, 1);
  translate: var(--offset, 0px) 0;
}
```

Solved numeric values are available in `solution.values` and `inspect().values` as `{ value, value_type }`. Serialized `value_type` is `length`, `signed_length`, or `number` (the source spelling remains `signed-length`). Existing internal `boxes` storage remains for compatibility; use `values` for new numeric consumers. Input values are read through `controller.inputs`, not `solution.values`. Constraints still accumulate and required remains the default; value type does not change strength semantics.

## Virtual rectangles

```css
virtual safeArea: rect;
safeArea.left == 24px;
safeArea.top == 24px;
safeArea.width == root.width - 48px;
safeArea.height == root.height - 48px;
contain(card, safeArea);
```

Virtual geometry automatically owns its four primitive position/size properties. Positions may be negative; dimensions remain nonnegative. Virtuals need no DOM node, selector, or measurement. They work with edges, centers, helpers, and explicit CSS-variable exports. They appear in `solution.boxes` and `inspect().virtuals`; the browser never applies element styles to them.

A virtual rectangle can exist in a flow region because it has no DOM positioning side effects. Actual element position outputs still require positioned mode. Virtuals share the same root coordinate space and horizontal-LTR adapter restrictions as the surrounding layout; they do not introduce transformed coordinate systems. They are layout-local, with no implicit hoisting or global names.

The studio exports its virtual safe rectangle to CSS variables and paints it with a pseudo-element. That visual guide is not a bound DOM box. Its inset and each object's target positions are external inputs; moving a target or adjusting the inset without planning reuses the compiled controller.

## Explicit one-way connections

```js
import { connect } from '@gss/layout';

const link = connect({
  from: sourceController,
  output: 'intensity',
  to: targetController,
  input: 'incoming',
});

// Explicitly owned primitive DOM or virtual geometry is also supported:
// connect({ from: panel, output: 'card.width', to: chart, input: 'availableWidth' });

link.dispose();
```

An output is either a solved numeric variable or an explicitly owned primitive property of a `one()` binding or virtual rectangle. Derived edges/centers, measured inputs, and collection member paths are not connection outputs in this version. The target must be a declared numeric input. Number-to-length connections are rejected; signed and unsigned length declarations share length dimensions.

A target input has at most one connection owner. Manual writes to it throw `INPUT_OWNED` until disconnected. Multiple independent inputs can be connected between the same controllers. Directed cycles, including self-links, are rejected before the new connection changes anything. Put truly bidirectional relationships in one layout/solver graph.

`link.state` is typed as `waiting`, `connected`, `stale`, or `disposed`; initial transfer runs synchronously, so a returned link normally starts connected or stale. Connected means a finite source value was delivered, not that the target has finished or succeeded in solving. Observe target `gss:layout`/`gss:error` independently. A source with no successful active solution, a failed source solve, or an inactive source makes the link stale. The target retains the last delivered value; before the first delivery it retains its supplied initial value or missing-input diagnostic. Recovery delivers the next successful output. This is deliberately a hold-last-value policy, not an automatic guarantee that downstream data is current.

Disconnection leaves the last delivered input in place and releases its ownership. Disposing either controller disconnects its links automatically. CSS output restoration still respects application modifications and previous declaration priorities. Controller connections validate only their explicit dependency graph: arbitrary feedback through CSS measurements or application code remains subject to normal reconciliation limits.

## Demo and verification

Open `/studio.html#studio` for live position inputs and virtual geometry. Open `/studio.html#signals` for unitless CSS output, signed offsets, linked controllers, disconnect/reconnect, and cycle rejection. The authoring UI labels required rules **Must hold** and soft tiers **Prefer strongly / Prefer / Prefer gently**.

- `cargo test --test typed`: input immutability, session reuse, sign/dimension checks, virtual geometry, fixed numeric coefficients.
- `npm run test:typed`: browser input validation, scalar serialization, negative lengths, virtuals without DOM nodes, ownership, types, cycles, stale recovery, activation, cleanup.
- `npm run test:site`: studio/controller identity and interactive signal demonstrations, alongside existing site behavior.
- Production fixtures: `npm run build:fixtures`, then `GSS_TEST_PRODUCTION=1 npm run test:typed`.

The implementation does not claim a minimal conflict set, a general reactive dataflow language, nonlinear solving, or implicit cross-stylesheet globals.
