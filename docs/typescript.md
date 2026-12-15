# TypeScript guide

Install the package with `npm install @johnhenry/constrain` (see [installation and packaging](packaging.md)). Every entry point in the package `exports` map includes ESM declarations. Use TypeScript 5.4 or newer for `NoInfer`. The repository tests TypeScript 5.9 with strict checking, NodeNext resolution and an ES2022 target. In a bundled application, use your bundler's ESM resolution. No separate types package is needed.

The [API reference](https://johnhenry.github.io/constrain/api.html) shows overloads, optional settings and return types. Expand a method and select a type name to inspect its definition. Each example here is a separate module.

## Reading type definitions

The [type index](https://johnhenry.github.io/constrain/api.html#types) groups definitions by task. A public entry shows the package path for `import type`. Follow a related method to see its inputs and outputs. [Signature helpers](https://johnhenry.github.io/constrain/api.html#types-7) explain how the compiler infers a result. They have no public import.

Two types carry private TypeScript brands. A brand prevents an unrelated object with similar fields from satisfying the type. You never supply the brand yourself.

- [Rule](https://johnhenry.github.io/constrain/api.html#type-Rule) comes from a rule builder. The model recognizes the original object by identity. Copying or serializing a rule loses that identity. To save relationships, serialize the installed model’s snapshot.
- [NonlinearSolver](https://johnhenry.github.io/constrain/api.html#type-NonlinearSolver) comes from `nonlinear()` in `@johnhenry/constrain/nonlinear`. Its type is exported by `@johnhenry/constrain`. Pass the adapter itself when constructing or restoring the model.

## Infer names and paths

```ts
import { constrain, type NumericPath } from '@johnhenry/constrain';

const model = constrain({ clip: { start: 0, duration: 5 } }, {
  bounds: { 'clip.duration': { min: 1 } }
});
type Path = NumericPath<typeof model.values>;
const duration: Path = 'clip.duration';
const ref = model.variable(duration);
const result = model.edit(ref, 8);
if (result.ok) console.log(result.values.clip.duration);
else console.warn(result.reason, result.message);
```

The path union is `'clip.start' | 'clip.duration'`. The branch `'clip'` is an object, so it cannot be edited as a number. The same check applies to bounds, subscriptions, inspection, gestures and `variables([...])`. Read `model.refs.clip.duration` for direct access. Numeric literals widen to `number` because edits can change them.

## Distinguish rules, results and handles

```ts
import { createLayout, type Rect, type Rule } from '@johnhenry/constrain';
import { equalWidth } from '@johnhenry/constrain/recipes';

const objects = {
  photo: { x: 20, y: 20, width: 160, height: 90 },
  caption: { x: 20, y: 130, width: 160, height: 50 }
} satisfies Record<string, Rect>;
const layout = createLayout({ bounds: { width: 500, height: 300 }, objects });
const { photo, caption } = layout.refs;
const rule: Rule = equalWidth([photo, caption]);
const added = layout.add(rule);
if (added.ok) {
  layout.edit('photo', { width: 200 });
  console.log(layout.value('caption.right'));
  const stored = layout.rules.find(item => item.id === added.handle.ids[0]);
  const inspected = layout.inspect('photo.width').constraints;
  console.log(stored?.type, inspected.map(item => item.satisfied));
  layout.remove(added.handle);
}
```

`equalWidth` constructs a rule. `add` returns an outcome with a handle on success. `edit` takes a patch for an object or a number for a property. `container.width` is a valid path. The canvas is available as `layout.container`. Gestures follow the same distinction and close with commit or cancel.

## Narrow results, edit intent and snapshots

Every result is a discriminated union. Check `ok`, or switch on `outcome`, and TypeScript narrows the fields.

```ts
import { createLayout, type Result } from '@johnhenry/constrain';

const layout = createLayout({ bounds: { width: 600, height: 400 }, objects: {
  photo: { x: 100, y: 100, width: 200, height: 100 }
} });

const describe = (answer: Result): string => {
  switch (answer.outcome) {
    case 'applied':
    case 'unchanged':
      return answer.outcome;
    case 'adjusted': // answer.ok is true here, so edits exists
      return answer.edits.map(e => `${e.path}: wanted ${e.requested}, got ${e.accepted}`).join('; ');
    case 'rejected': // answer.reason is a FailureCode
      return `${answer.reason}: ${answer.message}`;
  }
};
console.log(describe(layout.edit('photo', { width: 900 })));
```

`answer.reason` does not exist on an accepted result and `answer.edits` does not exist on a rejected one, so the compiler flags code that reads either without checking. The `switch` above is exhaustive: add a new outcome to it and an unreachable branch becomes an error. `category` narrows too: layouts report `'invalid' | 'missing' | 'conflict'`, scalar models and palettes also report `'failed'`. With `{ context: true }`, `simulate` and `transaction` type `change` as present on an accepted result.

Edit intent is checked. Only layouts accept it, and misspelled anchors or options are compile errors:

```ts
import { createLayout } from '@johnhenry/constrain';

const layout = createLayout({ bounds: { width: 600, height: 400 }, objects: {
  photo: { x: 100, y: 100, width: 200, height: 100 }
} });
layout.edit('photo', { x: 60 }, { preserve: 'right' });
const corner = layout.beginEdit('photo', { preserve: ['right', 'bottom'] });
corner.update({ x: 60, y: 70 }, { aspect: true });
corner.commit();
// @ts-expect-error 'middle' is not an anchor
layout.edit('photo', { x: 60 }, { preserve: 'middle' });
```

Snapshots from storage are `unknown`. The check, migrate and restore functions narrow by `ok`, then by `kind`, and `diffSnapshots` compares two snapshots:

```ts
import { createLayout, restoreSnapshot, diffSnapshots } from '@johnhenry/constrain';

const layout = createLayout({ bounds: { width: 600, height: 400 }, objects: {
  photo: { x: 100, y: 100, width: 200, height: 100 }
} });
const before = layout.snapshot;
layout.edit('photo', { width: 240 });

const loaded = restoreSnapshot(JSON.parse(JSON.stringify(layout.snapshot)));
if (!loaded.ok) {
  console.warn(loaded.reason, loaded.path); // 'malformed' | 'future-version' | ...
} else if (loaded.kind === 'layout') {
  console.log(loaded.model.values); // Layout
}
const changes = diffSnapshots(before, layout.snapshot);
if (changes.ok) console.log(changes.diff.paths);
```

Use `satisfies` to keep literal names. A mutable layout's initial type cannot track membership changes made later through `addObject`, deletion or undo. For dynamic collections choose `createLayout<string>(...)` or supply a `Record<string, Rect>`. Re-read refs and check for missing members after mutations. Runtime validation checks model ownership and stale references.

## Infer color channels

```ts
import { createPalette } from '@johnhenry/constrain';

const palette = createPalette({
  colors: { brand: { lightness: 0.65, chroma: 0.06, hue: 30 } }
});
palette.edit('brand.hue', 60);
palette.edit(palette.refs.brand, { alpha: 0.8 });
const background: string = palette.css('brand');
```

The color name and its channels autocomplete independently. The alpha channel is available even when omitted initially. Check the edit result for gamut rejection.

## Choose expression capabilities

```ts
import { constrain, equal, product, type NonlinearExpression } from '@johnhenry/constrain';
import { nonlinear } from '@johnhenry/constrain/nonlinear';

const model = constrain({ width: 12, height: 6, area: 72 }, { solver: nonlinear() });
const { width, height, area } = model.refs;
const computed: NonlinearExpression = product([width, height]);
model.add(equal(area, computed));
const restored = constrain.from(model.snapshot, { solver: nonlinear() });
console.log(restored.value(restored.refs.area.sqrt()));
```

Affine refs support numeric scaling, division by constants, addition, subtraction and negation. An editable divisor, a second editable factor, roots and local extrema require the optional adapter. Pass an affine product as an inline tuple or `as const` so TypeScript can count factors. A general array cannot prove it has at most one editable factor. Passing a value through a broader `Expression` annotation preserves only common methods.

A nonlinear snapshot requires the adapter again on restore. Keep `solver` required in reusable nonlinear settings so inference can see it. JSON and untrusted strings need runtime validation. Types cannot guarantee convergence, numeric domains, nonzero divisors or that references belong to one model.

## Await worker outcomes

```ts
import type { RunOptions } from '@johnhenry/constrain/extensions';
import { createDiagramRunner, type DiagramModel } from '@johnhenry/constrain/extensions/diagram';

const graph: DiagramModel = {
  nodes: [{ id: 'input', width: 80, height: 40 }], edges: []
};
const options: RunOptions = { revision: 1, timeoutMs: 5000 };
const runner = createDiagramRunner();
try {
  const result = await runner.run(graph, options);
  if (result.status === 'feasible' && result.graph) {
    console.log(result.graph.children);
  }
} finally {
  runner.dispose();
}
```

The promise resolves to a family-specific outcome. Check the status and optional output fields before use. See [runners](runners.md) for cancellation and scoped disposal and [specialized solvers](specialized-solvers.md) for complete schemas.

## Verification

`npm run test:types` compiles positive and expected-error examples. `npm test` compares declared value exports with runtime exports for every entry point and checks the generated reference. `npm run test:package` compiles the examples above against the installed tarball. See [packaging](packaging.md) for prerequisites.
