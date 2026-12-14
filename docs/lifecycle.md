# Editing state

Use the same operations on a numeric model, layout or palette. The model owns its numbers. Render accepted values, including after a rejected or limited edit. Never mirror one field into another with two competing change handlers.

```js
import { constrain, equal, atMost } from '@johnhenry/constrain';

const model = constrain({ start: 0, end: 10, duration: 10 });
const { start, end, duration } = model.refs;
model.add(equal(duration, end.minus(start)));
const cap = model.add(atMost(duration, 30, { name: 'Clip limit' }));
if (!cap.ok) throw new Error(cap.message);

const stop = model.subscribe(duration, seconds => console.log(seconds));
model.edit(duration, 45);
console.log(model.explain(duration));
// { requested: 45, accepted: 30, limitedBy: ['Clip limit'] }
stop();
```

`explain` checks the most recent successful edit. On demand it repeats that edit without each enabled rule in turn and lists names or IDs whose removal gets closer. This can take one solve per rule. Keep it out of pointer loops. A missing name proves nothing about jointly binding rules, built-in bounds or alternative optima. A target outside the edit has `requested: null`. Other successful mutations clear the record. Rejected mutations return their own reason and message.

## Make changes safely

```js
const candidate = model.simulate(m => m.edit(duration, 12));
console.log(candidate.values.duration, model.values.duration); // 12, 30
const changed = model.transaction(m => {
  m.disable(cap.handle);
  m.edit(duration, 45);
});
if (changed.ok) model.undo(); // restores 30 and the limit
model.redo();
model.enable(cap.handle); // reapplies the limit
```

Each step solves in order. Use a single `add` or `replace` for rules that must enter together. One failed mutation rolls back the whole callback even if ignored. Exceptions roll back and propagate.

### `simulate(fn)` and `transaction(fn, { name })`

Both take the same synchronous callback and run it against a staged copy of the model. Give a callback to `simulate` to see what `transaction` would do, then give the same callback to `transaction` to do it:

```js
const edit = m => { m.edit(duration, 12); return m.value(duration); };
const trial = model.simulate(edit); // candidate or failure, nothing committed
if (trial.ok) model.transaction(edit, { name: 'Shorten clip' });
```

- **Same outcome.** From the same starting state the two calls return the same candidate values, the same failure (`reason`, `message`, `values`) and rethrow the same exception. `transaction` then keeps the result, as one undo step and at most one notification. `simulate` never does.
- **Nothing committed.** A simulation never changes values, rules, rule handles (a handle created inside a simulation, or inside a transaction that rolls back, never becomes valid: `has` is false for it and `remove` rejects it, even after later real rules are added; rule IDs can skip numbers), undo and redo history, `undoLabel`, `redoLabel`, `canReset`, `explain` diagnostics or subscriber notifications. This holds when a step is rejected, when the callback throws and when it returns a promise.
- **Nested.** Calling `simulate` or `transaction` inside either one throws, as do `undo`, `redo` and `beginEdit`. A listener cannot start one during a notification.
- **Asynchronous.** An `async` function, or a callback that returns a thenable, throws `TypeError`. A callback that returns a promise has already run when this is detected, and its model edits are rolled back. The model object passed to the callback stops working when `simulate` or `transaction` returns: any later use, such as a deferred edit inside a `.then`, throws `TypeError` and changes nothing. Await your own work first, then call `simulate` or `transaction` synchronously.
- **Model edits versus side effects.** Rollback covers edits made through the model. It cannot undo what your callback does elsewhere: network requests, DOM writes, logging or changes to your own variables. Keep callbacks pure or collect effects after you read the result.

This is the planned model-side half of a pairing with Window Algebra's batch and simulation API, which is not shipped yet ([johnhenry/window-algebra#17](https://github.com/johnhenry/window-algebra/issues/17) is open). The agreed contract for both libraries is one callback shape, a dry run that notifies, renders, runs effects and commits history never, and a real run with one history step. Constrain stays independent. It does not import Window Algebra, so a host that uses both runs one callback against each library and commits only when both candidates are acceptable.

```js
const drag = samples => {
  using gesture = model.beginEdit(duration);
  for (const seconds of samples) {
    const next = gesture.update(seconds);
    if (!next.ok) return next; // scope exit cancels
    console.log(next.values); // render a transient preview
  }
  return gesture.commit();
};
drag([8, 12, 15]);
```

For gestures spanning DOM events, hold the gesture until pointerup or pointercancel and explicitly call `commit()` or `cancel()`. A scoped `using` in pointerdown would cancel too soon.

## Save and restore

```js
const json = JSON.stringify(model.snapshot);
const restored = constrain.from(JSON.parse(json));
const branch = restored.clone();
branch.edit(branch.refs.duration, 8);
branch.reset(); // back to the cloned starting point
```

Use `createLayout.from` for version 2 layouts or `createPalette.from` for version 1 palettes. Nonlinear scalar snapshots require `constrain.from(saved, { solver: nonlinear() })`. Numeric snapshots use version 1 and kind `scalars`. Save committed snapshots only. Restore validates rules and required feasibility and can throw. Keep an application schema version and handle unreadable data. Handles identify rule IDs within a model. Reacquire references after restore. Subscriptions, original object identity, gesture state and history stay local. Reset is undoable and restores the construction state, including imported rules when constructed from a snapshot.

## Connect a view

Subscriptions run synchronously after committed value changes. Render once on mount. Selected expressions receive `undefined` if their object disappears. Undo can restore it. Avoid mutating the model in a listener. Whole-model listeners get detached values. For a lexical lifetime use `using subscription = model.observe(render)`. For UI lifetimes use the unsubscribe function.

### Vanilla JavaScript

```js
const mount = (model, input) => {
  const render = values => { input.value = values.duration; };
  const change = () => render(model.edit('duration', input.valueAsNumber).values);
  render(model.values);
  const stop = model.subscribe(render);
  input.addEventListener('change', change);
  return () => {
    stop();
    input.removeEventListener('change', change);
  };
};
```

### React

Use a primitive snapshot for a selected field. `model.values` returns a new object every read, so passing that directly to `useSyncExternalStore` would break snapshot stability.

```jsx
import { useSyncExternalStore } from 'react';

const Duration = ({ model }) => {
  const read = () => model.value('duration');
  const seconds = useSyncExternalStore(model.subscribe, read, read);
  return <input type="range" min="0" max="30" value={seconds}
    onChange={event => model.edit('duration', event.target.valueAsNumber)} />;
};
```

### Vue

Inside `<script setup>` with a stable model instance, render `values.duration` and call `change` from the input event.

```js
import { shallowRef, onUnmounted } from 'vue';
const values = shallowRef(model.values);
onUnmounted(model.subscribe(next => { values.value = next; }));
const change = event => { values.value = model.edit('duration', event.target.valueAsNumber).values; };
```

### Svelte

The store provides the immediate first value Svelte expects and returns cleanup automatically. Use `$values.duration` in the template and send edits to the model.

```js
import { readable } from 'svelte/store';
const values = readable(model.values, set => {
  set(model.values);
  return model.subscribe(set);
});
const change = event => model.edit('duration', event.target.valueAsNumber);
```
