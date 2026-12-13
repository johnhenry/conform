# Worker runners

A runner makes one asynchronous request at a time. Each valid `run` cancels the previous pending request on that runner. Create separate runners for independent panels. Use [installation instructions](packaging.md) and a browser build that supports module workers.

## One request

```js
import { createDiagramRunner } from '@johnhenry/constrain/extensions/diagram';

const runner = createDiagramRunner();
try {
  const result = await runner.run({
    nodes: [{ id: 'start', width: 80, height: 40 }], edges: []
  }, { revision: 1, timeoutMs: 5000 });
  if (result.status === 'feasible') console.log(result.graph.children);
  else console.warn(result.status, result.message);
} finally {
  runner.dispose();
}
```

In runtimes with explicit resource management, `using runner = createDiagramRunner()` disposes at scope exit. Await the promise inside the scope. Returning an unawaited promise from that scope can cancel the work. Keep a long-lived runner for repeated UI events and dispose on unmount.

## Repeated edits

```js
import { createGeometryRunner } from '@johnhenry/constrain/extensions/geometry';

export const createPreview = (validate, draw, report) => {
  const runner = createGeometryRunner();
  let revision = 0;
  return {
    async pack(model, signal) {
      const input = structuredClone(model);
      const result = await runner.run(input, { revision: ++revision, signal });
      if (result.revision !== revision || result.status === 'cancelled') return;
      if (result.status === 'feasible' && validate(input, result)) {
        draw(result.placements);
      } else {
        report(result);
      }
    },
    cancel() { revision++; runner.cancel(); },
    dispose() { revision++; runner.dispose(); }
  };
};
```

Supply callbacks that check each rectangle against the submitted bounds and gaps, draw accepted placements and explain failures. See [the demo validator](https://github.com/johnhenry/constrain/blob/main/site/scene-model.mjs). Revisions guard against already-resolved results whose callbacks have yet to run. They are caller labels, not an ordering policy.

## Contract

- `runner.run(model, { revision, timeoutMs, signal } = {})` posts a structured-cloneable model. Revision defaults to 0 and must be a nonnegative safe integer. Timeout defaults to 5,000 ms and must be finite, positive and at most 60,000 ms. Invalid revision or timeout throws synchronously before cancelling earlier work.
- Pass `controller.signal` from an `AbortController` and call `controller.abort()` to stop that request. Even a pre-aborted valid run supersedes pending work.
- `runner.cancel()` stops the pending request and permits reuse. `runner.dispose()` also closes the runner permanently. Subsequent valid calls resolve as `cancelled`.
- Every started run gets a fresh worker. Completion, cancellation, failure and timeout terminate it. `elapsedMs` includes startup and message handling. The deadline is a host timer, so a blocked main thread can delay observation.

Results contain `{ status, revision, elapsedMs, message? }` plus [family-specific data](specialized-solvers.md). Always check status before reading optional fields.

| Status | Interpretation and response |
| --- | --- |
| `feasible` | Check and use a candidate satisfying the requested conditions |
| `optimal` | Check the numerical optimum and tolerances |
| `simulated` | Use the simulation snapshot or recording |
| `infeasible` | Inspect the conflicting requirements and adjust the model |
| `unknown` | Time, search or numerical limits prevented a conclusion. Keep prior output |
| `invalid-model` | Fix the input shape or range |
| `cancelled` | Ignore the superseded or stopped request |
| `error` | Inspect worker loading, cloning, runtime or protocol failures |

## Custom worker

Put this in `double.worker.mjs`. The first message ends the run. Send one final result and use a recognized status.

```js
self.onmessage = ({ data }) => {
  const value = data * 2;
  self.postMessage(Number.isFinite(data) && Number.isFinite(value)
    ? { status: 'feasible', value }
    : { status: 'invalid-model', message: 'Expected a finite number and result' });
};
```

In the adjacent browser module, return a new Worker from the factory on each call.

```js
import { createRunner } from '@johnhenry/constrain/extensions';

const runner = createRunner(() =>
  new Worker(new URL('./double.worker.mjs', import.meta.url), { type: 'module' })
);
try {
  const result = await runner.run(21);
  if (result.status === 'feasible' && Number.isFinite(result.value)) {
    console.log(result.value); // 42
  }
} finally {
  runner.dispose();
}
```

The wrapper supplies timing and revision, and checks the status envelope. Your application validates custom fields. See the [runner types](../extensions/index.d.mts).
