# Command descriptions and presets

`@johnhenry/constrain/commands` lets a host discover which edits a state supports without repeating the model's validation, and compose recipes into named, parameterized presets. It is plain data in and out: no markup, no framework, no DOM, no search. A host (a form, a command palette, documentation) generates its own controls.

```js
import { createState, reduce, checkCommand } from '@johnhenry/constrain/core';
import { describeCommands, definePreset, presetCommand, listPresets } from '@johnhenry/constrain/commands';
import { rightOf } from '@johnhenry/constrain/recipes';

const { state } = createState({ kind: 'layout', bounds: { width: 700, height: 400 }, objects: { a: { x: 40, y: 40, width: 120, height: 80 }, b: { x: 300, y: 200, width: 100, height: 90 } } });
const { commands } = describeCommands(state);
const edit = commands.find(c => c.type === 'edit');   // fields, choices, availability
```

## Describing commands

`describeCommands(state, { presets?, solver? })` returns one description per [core command](core.md#commands): `edit`, `add`, `replace`, `remove`, `disable`, `enable` and `batch`.

```js
{ type: 'edit', title: 'Move a value', description, validation: 'simulation', availability: 'available',
  fields: [
    { name: 'target', label: 'Value', kind: 'target', required: true,
      choices: [{ value: 'a.x', label: 'a x', current: 40, min: 16 }, /* ... */] },
    { name: 'value', label: 'New value', kind: 'number', required: true }
  ] }
{ type: 'remove', ..., validation: 'static', availability: 'disabled', disabledReason: 'There are no rules to remove.',
  fields: [{ name: 'ids', kind: 'rule-ids', multiple: true, choices: [{ value: 'r1', label: 'Left edges' }] }] }
```

- **Fields** have a `kind`: `target` (a value, with its current value and bounds), `number`, `text`, `choice`, `rule-ids` (rules by label, `paused` when paused), `rules` and `commands` (composed by the host; not generated as a simple control).
- **Availability** is `available` or `disabled` with a `disabledReason`: nothing to remove, every rule already paused, nothing paused to resume.
- **Discoverable versus needs a simulation.** Everything above is read from the state, with no solver. Whether a *particular* value is accepted is not: it depends on the rules and the bounds. `validation: 'static'` (`remove`, `disable`) means that once a command is well formed the model cannot refuse it; `'simulation'` (`edit`, `add`, `replace`, `enable`, `batch`) means the model can still refuse or adjust it, and `reduce` is the simulation (it applies nothing you keep: drop the returned state to discard). A value of `9999` for a width is a valid edit; only `reduce` can say it will be `adjusted` to the canvas.

`checkCommand(state, command)` (in `@johnhenry/constrain/core`) is **`reduce` run as a simulation**, so it can never disagree with it: whatever `reduce` rejects as invalid input, an unknown target or rule or a bad version, `checkCommand` rejects with the same `reason`, `category` and `detail` (there is one validation path, not a second one that could drift; `tests/review-c5.test.mjs` fuzzes the equivalence). A conflict with the state's rules is the model's own answer to a well-formed command, not a fault in it, so it comes back `ok` with `needsSimulation: true`. It changes and keeps nothing, and it does run the solver.

```js
checkCommand(state, { type: 'remove', ids: ['r9'] });          // { ok: false, reason: 'unknown-rule', ... }
checkCommand(state, { type: 'edit', target: 'a.width', value: 90 });   // { ok: true, needsSimulation: true }
```

## Presets

A preset is a named, parameterized set of rules composed from [recipes](recipes.md):

```js
const row = definePreset({
  id: 'row', title: 'Row', description: 'Put one object after another.',
  parameters: [
    { name: 'item', kind: 'target' }, { name: 'anchor', kind: 'target' },
    { name: 'gap', kind: 'number', default: 16, min: 0, max: 200 }
  ],
  build: (m, { item, anchor, gap }) => rightOf(m.object(item), m.object(anchor), { gap })
});
```

`presetCommand(state, preset, { mode, instance, params })` returns **an ordinary core command**, so a preset is atomic, recordable and replayable like any other edit, and `reduce` applies it:

```js
const made = presetCommand(state, row, { instance: 'main', params: { item: 'b', anchor: 'a', gap: 30 } });
const next = reduce(state, made.command).state;
listPresets(next);   // [{ preset: 'row', instance: 'main', ruleIds: ['r1'], paused: false }]
```

| `mode` | Command | When it is refused |
| --- | --- | --- |
| `apply` (default) | `add` | The instance already exists: `duplicate-id` (category `conflict`) with `detail.collision: true` and `detail.ids`. `describeCommands` says so beforehand: `actions.apply.collision` is `true` when the default instance name is taken, and `actions.apply.instance` is the next free name to apply under |
| `replace` | `replace` the instance's rules with ones built from new `params` | No such instance: `unknown-target` |
| `reset` | `replace` with the preset's defaults | No such instance; a parameter with no default is `invalid-input` |
| `remove` | `remove` the instance's rules | No such instance: `unknown-target` |

- **Identity.** Every rule an instance installs is named `preset:<id>:<instance>`. That name is how `listPresets` finds an instance again, in any state, with no side table. `instance` defaults to the preset's `id` and is lowercase letters, digits and dashes. Two instances of one preset, or the same instance name under two presets, do not collide.
- **Collisions.** An instance name that exists is a reported refusal, never an overwrite. Rule IDs cannot collide: they are assigned fresh and never reused.
- **Rollback.** Because the command is atomic, a preset the model cannot hold (a gap that pushes an object out of the canvas, an `inside` that would shrink the item) is refused with the original state returned, the old instance intact, and **no rule ID burned**.
- **Parameters** are validated before anything is built: numbers (finite, with `min`, `max`, `integer`), choices, targets (an object, color or path that exists in the state) and text. Unknown parameters are refused. `build` runs once against a scratch model restored from the state, which is discarded.
- `describeCommands(state, { presets: [row] })` also describes each preset for a control: its fields (target choices from the state, defaults and bounds), its installed instances and which of apply, replace, reset and remove are available.

## Is a public API warranted?

**Yes, and it ships as public.** The same questions came up in the workspace, in documentation and in a command palette: which edits exist, which are possible right now and why not, what are the legal choices, and how do I apply a named bundle of rules safely. A host can answer them without this module, but only by copying the model's own rules (which rule IDs exist, which targets, what `enable` can break), and copies drift. The API is small (`describeCommands`, `definePreset`, `presetCommand`, `listPresets`, plus `checkCommand` in the core), it is pure data over the existing state and command format, and it adds no dependency and no UI. It stays out of `@johnhenry/constrain` and `/core` so that a reducer or a worker that never builds a form pays nothing for it. Not part of it, on purpose: markup, widgets, search or ranking of commands, localization of labels (labels are plain English strings a host may replace), and a preset catalog.

## The generated workspace control

[`site/command-controls.mjs`](https://github.com/johnhenry/constrain/blob/main/site/command-controls.mjs) is the host side. `controlSpec(description)` turns a description into a plain tree (`{ tag, attrs, text, children }`) and `renderControl(document, spec)` into elements, for **every** command: a `<form>` labelled by its title and described by its help (or by the reason it is unavailable), a `<select>` for targets, a number input with `min`, `max` and `step` hints, and a `<fieldset>` of checkboxes for rule IDs, every input with a `<label for>`. `add`, `replace` and `batch` compose other things, so they are fixed sets of three labelled rows (the kind of rule, its properties, an amount and ratios; or the kind of command, a target or rule IDs and a value), blank rows ignored, which works without scripting. The `rules` field of the description lists the properties a rule can name with the terms each stands for (an edge is its `x` plus its `width`), so the control builds rules from names and knows nothing about geometry. Each input says what it is for: required fields are marked `(required)` and `aria-required`, every input has `aria-describedby` pointing at its hint and its own error element and `aria-invalid`, and `showProblems` fills the errors, marks the fields invalid and focuses the first. A number that can be negative keeps the default keyboard (the `decimal` and `numeric` ones have no minus sign on a phone); only a field whose `min` is not negative asks for them. `commandFromValues` reads the data back into a command, `valuesFromCommand` is its inverse, and the workspace re-describes the state after every edit, so the control shows the accepted value again. The model decides whether a value is accepted: the control only checks that something was entered, and reports a refusal or an adjustment in a `role="status"` region. The same file is tested without a DOM (`tests/command-controls.test.mjs`) and in a browser (`tests/editor-browser.mjs`).
