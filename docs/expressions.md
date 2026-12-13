# Expressions

A reference is a symbolic input. `model.value(expression)` reads its current number. An expression alone changes nothing. A rule such as `equal(a, b)` relates expressions once added to the model.

```js
import { constrain, equal, sum } from '@johnhenry/constrain';

const budget = constrain({ left: 300, right: 300 });
const { left, right } = budget.refs;
const used = sum([left, right]);
budget.add(equal(used, 600));
budget.edit(left, 400);
console.log(budget.value(right), budget.value(used)); // 200, 600
```

Use refs from the same model. Each operation returns a new expression. JavaScript arithmetic operators do not construct rules. The shared parameter name `value` means a number or an expression. The solver determines which combinations are legal.

## Operator reference

| Expression | Mathematics | Solver for editable inputs |
| --- | --- | --- |
| `x.plus(value)`, `x.minus(value)` | x + value, x − value | Affine |
| `x.negated()` | −x | Affine |
| `x.times(value)`, `x.dividedBy(value)` | x × value, x ÷ value | Affine for a numeric argument, nonlinear for an editable argument |
| `sum(xs)`, `average(xs)` | Σx, Σx / count | Affine |
| `weightedSum(xs, w)`, `weightedAverage(xs, w)` | Σwx, Σwx / Σw | Affine with numeric weights |
| `lerp(a, b, t)` | (1 − t)a + tb | Affine with numeric t |
| `product(xs)` | Multiply the entries | Affine with at most one editable factor and numeric constants |
| `x.squared()`, `x.sqrt()`, `x.abs()` | x², √x, absolute value | Nonlinear |
| `min(xs)`, `max(xs)` | Smallest or largest entry | Nonlinear |
| `clamp(x, lo, hi)` | min(max(x, lo), hi) | Nonlinear |
| `hypot(xs)` | √Σx² | Nonlinear |

Import free functions from `@johnhenry/constrain`. Pass dense arrays for collections. Match weights to entries. Weighted averages require nonnegative weights with a positive sum. Use finite numeric constants with magnitude at most 1,000,000. Reciprocal and coefficient limits also apply. Use `atLeast(x, lo)` or `between(x, lo, hi)` for required bounds. A clamp computes an output and can lose information about its input.

## Nonlinear edits

```js
import { constrain, equal } from '@johnhenry/constrain';
import { nonlinear } from '@johnhenry/constrain/nonlinear';

const model = constrain({ side: 2, area: 4 }, { solver: nonlinear() });
const { side, area } = model.refs;
const rule = model.add(equal(area, side.squared()));
if (!rule.ok) throw new Error(rule.message);
const result = model.edit(area, 9);
if (result.ok) console.log(model.values.side); // approximately 3
else console.warn(result.reason, result.message);
```

Starting at −2 can select −3. Bound the desired branch and start near it. At a min/max tie the first branch wins. A flat clamp may prevent an inverse edit. Check accepted values and use `model.inspect(side)` for diagnostics.

- Unsupported operations, foreign references and a numeric zero divisor can throw during construction. TypeScript exposes one expression interface across solvers.
- A negative square root, reversed clamp bounds or a variable zero divisor can produce `domain`. Fix the input range.
- `unresolved` means the local iteration failed to establish a solution. Try a different starting point or scale. Rejected updates preserve accepted values.
- Allow at most 32 variables for nonlinear expressions, 256 nodes per expression and 32 operation levels. Restore with `constrain.from(snapshot, { solver: nonlinear() })`.

See [iteration details](model.md#local-nonlinear-expressions) and [geometry fitting](specialized-solvers.md#nonlinear-geometry) for the separate worker API.
