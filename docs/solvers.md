# Choosing a solver

A solver chooses values that satisfy relationships. First identify what the user can edit. A price field driving a read-only tax label needs arithmetic. An editable subtotal, tax and total may need one model that accepts changes from any of those fields. CSS remains responsible for normal document flow and painting.

| Need | Start with | What you get |
| --- | --- | --- |
| Keep editable quantities in sync | `constrain(values)` | Synchronous edits, accepted values and history |
| Keep rectangles or color channels related | `createLayout` or `createPalette` | Affine rules plus domain checks |
| Edit both operands of a product or ratio | `constrain(values, { solver: nonlinear() })` | Local, iterative scalar edits |
| Choose placements or route a graph | Packing or diagram runner | One asynchronous arrangement |
| Minimize weighted squared errors | Quadratic runner | Numerical solution subject to linear constraints |
| Fit points to lengths and angles | Geometry runner, `kind: "nonlinear"` | Bounded local fit |
| Simulate contacts over time | Physics runner | Final snapshot and optional recording |

## A model stays alive

```js
import { constrain, equal } from '@johnhenry/constrain';

const model = constrain({ net: 100, gross: 120 });
const { net, gross } = model.refs;
const added = model.add(equal(gross, net.times(1.2)));
if (!added.ok) throw new Error(added.message);
const edit = model.edit(gross, 240);
if (edit.ok) console.log(model.values.net); // 200
```

An affine expression is a constant plus a sum of variables with constant coefficients. The default JavaScript solver handles equalities and inequalities. Required rules must hold. Soft preferences have strong, medium and weak tiers. A strong edit may land short of the requested value. Read the accepted values even after success. Use [diagnostics and history](lifecycle.md) when a user needs to recover.

If the tax rate also becomes editable, `net.times(rate)` contains two variables. The [nonlinear adapter](expressions.md#nonlinear-edits) builds an affine approximation around the current values and repeats. Starting values can select different solutions. A local failure leaves the previous state intact. Layout and palette models remain affine.

## A runner answers a request

A [runner](runners.md) accepts a structured model, starts a worker and resolves a promise. It does not retain relationships, history or UI state between requests. Submit a fresh snapshot when the input changes. Check the result status, revision and data before rendering. See [all five input and output formats](specialized-solvers.md).

For example, use packing to choose which photos sit beside one another, then use a layout model to keep those chosen neighbors aligned as the user drags. If the arrangement stops fitting, ask for another packing. The application decides when to switch.

## Performance and evidence

Synchronous work runs on the caller's thread. A nonlinear edit can require up to 40 linearizations. Measure representative gestures, including the slowest accepted and rejected edits. A worker moves computation off the UI thread but adds startup, engine loading and message copying. Coalesce rapid inputs before starting expensive runs. Compare end-to-end latency separately from drawing time. See [measurement notes](benchmarks.md).

A feasible placement need not be the best placement. A simulated body need not be stationary. An exhausted budget or failed local search gives no proof of impossibility. Keep the last verified output visible and expose a retry or a way to relax a rule.
