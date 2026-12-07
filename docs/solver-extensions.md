# Beyond linear layout

Keep GSS core focused on linear relationships, explicit ownership, priorities, and diagnostics. Broader geometry problems are real, but need different algorithms and result contracts. Integrate them through optional adapters rather than making every page download every solver.

## Which algorithms solve what?

| Problem | Suitable family | Practical limits |
| --- | --- | --- |
| Fixed ordering with gaps and containment | Current linear GSS solver | The ordering is supplied, not discovered |
| Rectangle packing / choose which side avoids overlap | Constraint programming, mixed-integer optimization, or packing heuristics | Combinatorial search; time budgets, integer scaling, and nonoptimal feasible results may be necessary |
| Layered diagrams and connector routing | Specialized graph-layout algorithms, such as ELK Layered | Graph readability objectives differ from generic feasibility |
| Smooth least-squares preferences with linear bounds | Convex quadratic programming, such as OSQP | Different objective semantics from the current absolute-error priority tiers |
| Nonlinear equalities/inequalities: distances, angles, variable products | Nonlinear constrained optimization, such as Ipopt | Local solutions, initialization sensitivity, derivatives, and failure to converge; no universal global guarantee |
| Nonlinear residual fitting with parameter bounds | Nonlinear least squares, such as Ceres | Not a general arbitrary equality/inequality constraint replacement |
| Moving objects with contacts and forces | Physics engines, such as Rust-based Rapier | Simulation settling is not proof of optimal static packing or exact UI requirements |

There is no one solver that makes all of these cheap and exact.

For two axis-aligned rectangles, non-overlap is a choice:

```
a.right <= b.left OR b.right <= a.left
OR a.bottom <= b.top OR b.bottom <= a.top
```

Each branch is linear; the OR requires choosing a branch. Our current solver can enforce an explicit choice, not search all choices. General rectangle packing adds many interacting choices and possibly rotations/container assignments. A heuristic can be fast and useful without proving that a failed search means the layout is impossible.

## Recommended boundary

- **Core GSS:** existing affine model and strict strength tiers; improve transactions, recovery, measurement, diagnostics, and performance first.
- **Optional planning package:** rectangle arrangement and discrete policy search. It returns either a validated arrangement or selected ordering constraints. Do not label a timeout as infeasible.
- **Optional diagram adapter:** integrate a specialized graph engine when routing and layered layout are the actual requirement.
- **Separate nonlinear backend/package:** use a distinct explicit model/API and document convergence semantics. Do not silently change `==` or existing priority semantics by routing some programs to another solver.

Conceptual pipeline:

```
CSS measurements -> optional planner -> selected linear relationships
                 -> GSS validation/refinement -> browser reconciliation
```

A planner result is a candidate, not a command to overwrite DOM styles. Only the GSS browser controller owns output properties. Preserve discrete choices during linear refinement so it cannot reintroduce overlap. Validate final rendered geometry, because text wrapping or CSS limits can change measured sizes. A changed measurement may require bounded replanning.

Adapters should accept plain geometry and constraints rather than DOM nodes, run in a worker where practical, and return input revision, status, elapsed time, and diagnostics. Cancellation and stale-result rejection are mandatory for interactive use. Useful distinct statuses include optimal, feasible, infeasible, unknown/time-limit, and invalid-model. A heuristic's failure is unknown, not a proof of infeasibility.

No new backend dependency is installed by this demo. Native solver libraries may require nontrivial Wasm packaging, worker integration, licensing review, and benchmarks; availability in Rust/C++ does not establish a browser-ready integration.

## Evidence and upstream references

- [OR-Tools CP-SAT](https://developers.google.com/optimization/cp/cp_solver): integer modeling and distinct optimal/feasible/infeasible/unknown statuses.
- [ELK Layered](https://eclipse.dev/elk/reference/algorithms/org-eclipse-elk-layered.html): layered placement, ports, compound graphs, and routing styles.
- [OSQP problem statement](https://osqp.org/docs/solver/index.html): convex quadratic objective with linear bounds.
- [Ipopt overview](https://www.coin-or.org/Ipopt/): differentiable nonlinear constraints and local optimization.
- [Ceres modeling limitations](https://github.com/ceres-solver/ceres-solver/blob/master/docs/source/modeling_faqs.rst): parameter bounds rather than general equality constraints.
- [Rapier](https://rapier.rs/docs/): Rust physics, rigid-body collisions, joints, and language bindings.

These are architectural candidates, not tested integrations. The observatory proves the existing linear constraint workflow, not these external algorithms.

## Implemented architecture slice

The rebuilt site now has an optional DOM-free shelf heuristic under `planners/`, loaded through a cancellable module worker. It returns a candidate arrangement which GSS validates and reconciles. This is a limited heuristic implementation of the proposed boundary, not an integration of the external engines above. See [site.md](site.md).
