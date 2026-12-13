# Editing state

Use the same operations on a numeric model, layout or palette. The model owns its numbers. Render accepted values, including after a rejected or limited edit. Never mirror one field into another with two competing change handlers.

```js
import { createModel, equal, atMost } from '@johnhenry/conform';

const model = createModel({ values: { start: 0, end: 10, duration: 10 } });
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
const candidate = model.preview(m => m.edit(duration, 12));
console.log(candidate.values.duration, model.values.duration); // 12, 30
const changed = model.transaction(m => {
  m.disable(cap.handle);
  m.edit(duration, 45);
});
if (changed.ok) model.undo(); // restores 30 and the limit
model.redo();
model.enable(cap.handle); // reapplies the limit
```

Each step solves in order. Use a single `add` or `replace` for rules that must enter together. One failed mutation rolls back the whole callback even if ignored. Exceptions roll back and propagate. A successful transaction makes at most one history entry and one notification. Preview always rolls back and returns detached candidate values. IDs can skip numbers. Neither operation reverses external side effects. Use synchronous callbacks only. Nested batches, undo, redo and gestures are unavailable inside a batch.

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
const restored = createModel.from(JSON.parse(json));
const branch = restored.clone();
branch.edit(branch.refs.duration, 8);
branch.reset(); // back to the cloned starting point
```

Use `createLayout.from` for version 2 layouts or `createPalette.from` for version 1 palettes. Nonlinear scalar snapshots require `createModel.from(saved, { solver: nonlinear() })`. Numeric snapshots use version 1 and kind `scalars`. Save committed snapshots only. Restore validates rules and required feasibility and can throw. Keep an application schema version and handle unreadable data. Handles identify rule IDs within a model. Reacquire references after restore. Subscriptions, original object identity, gesture state and history stay local. Reset is undoable and restores the construction state, including imported rules when constructed from a snapshot.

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
