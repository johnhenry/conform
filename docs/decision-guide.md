# When to use Constrain

Use native CSS for ordinary flow, wrapping, intrinsic sizing, shared Grid tracks, Flexbox distribution, container adaptation, and fixed formulas. A shorter constraint example alone is not a reason to add a solver.

Use the property model when users create and remove relationships between arbitrary model objects, and edits must preserve those relationships or return a rejected result. Sharing, budgets, and affine constraints use one model. It is not nonlinear or discrete optimization.

Use the affine API for linear equations and inequalities with explicit priorities. Add preferences to resolve underdetermined geometry. Required contradictions return failure; the application decides how to recover.

Use a specialized engine for arrangement search, graph routing, squared-error optimization, nonlinear geometry, or physics. The solver lab demonstrates those boundaries. No one engine solves all of them.

Test changes to requirements, contradictory inputs, deletion, container resizing, keyboard interaction, and runtime cost. The editor's replay provides a repeatable interaction sequence; it is not evidence that all applications benefit from constraints.

## At a glance

| You need | Use | Read |
| --- | --- | --- |
| Flow, wrapping, shared tracks, container adaptation, a fixed formula | Native CSS or a direct calculation | |
| Relationships users create and remove, edited from either end, with rejection | The property model | [Model properties](model.md), [Editing state](lifecycle.md) |
| Linear equations and inequalities with priorities | Affine rules (`equal`, `atLeast`, `atMost`, `share`, `distribute`) | [Expressions](expressions.md), [Recipes](recipes.md) |
| Packing, graph routing, least squares, nonlinear geometry, physics | A specialized solver | [Choose a solver](solvers.md), [Specialized solvers](specialized-solvers.md) |
| Windows that stay aligned as you drag | The Window Algebra adapter | [Linked floating windows](window-algebra.md) |
| Labels and shapes placed in a measured 2D scene | The ecmanim adapter | [Measured 2D compositions](ecmanim.md) |
