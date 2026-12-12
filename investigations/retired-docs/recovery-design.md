# Configurable core recovery policies (proposal)

The APIs below are **not implemented**. The existing browser adapter has last-stable rollback, and the [public studio](site.md) implements its own hold/CSS draft-recovery controls. Neither exposes the proposed `recovery` or `onStateChange` options.

Recovery belongs on the browser controller, not in equation syntax. Rust should return either a validated solution or a typed diagnostic. The browser decides what to render. Every root owns its policy and state, even when registered from the same stylesheet.

## Suggested API shape

```js
// Proposed additions to register options; not currently callable.
const registration = register(program, {
  recovery: {
    onUnsatisfiable: 'css', // or 'hold'
  },
  onStateChange: (state, root) => {
    // state.status: solving | active | held | css | failed | disposed
    // state.policy, state.diagnostic, state.violations
  },
});
```

A soft violation is a successful layout, not an unsatisfiable failure. Preserve its residuals for inspection. Keep the original diagnostic separate from the chosen rendering action. `lastSolution` is historical; it must not imply that held geometry satisfies the current inputs. Existing `ready` resolves even on a reported diagnostic; changing this contract requires an explicit compatibility decision.

Use separate treatment for malformed programs, missing required bindings, ownership conflicts, unsupported coordinates, and reconciliation cycles. An alternate constraint policy should run only on typed infeasibility by default. Other failures may release this controller's owned styles while preserving the diagnostic; they must not be disguised as an ordinary compact-layout decision.

## Release to CSS

Capture application inline values before acquiring each output. On failure, release only properties still owned and unchanged since the engine wrote them; remove engine-owned custom-property writes too. Restore the prior inline value/priority or remove the declaration so the cascade takes over. Never replace an element's entire style attribute. Clear pending solution state, mark CSS fallback, and retain observers needed to retry on meaningful external input changes.

The native baseline must work without GSS. It cannot depend on a `--nav` value that exists only after successful solving. Initial load, Wasm loading failure, disabled JavaScript, and solver failure should all have a usable native layout. Prefer CSS as the default for new CSS-first controllers; do not silently change existing hold behavior in a patch release.

Releasing styles can itself cause resize/mutation events. Track controller-authored mutations and input revisions, suspend the failed revision, and retry only on a new external revision or explicit refresh. Measuring the fallback must not create an endless solve/release loop.

## Hold last valid output

Retain the committed style snapshot and the associated binding identities. Failed solve attempts do not replace it. Expose `held` and the current diagnostic, not `active`. Hold is useful for temporary edits or dragging, where continuing to display the prior geometry is preferable to rearranging everything.

With no committed snapshot, fall back to CSS. If binding membership changes, an element leaves the root, or the application takes over a property, invalidate the affected snapshot and release ownership. Never reapply stale output to a reparented node. Holding after a root shrink can overflow: this is a deliberate product tradeoff, not a validity guarantee. An optional timeout should be explicit, not an invisible default.

## Ordered alternatives

```js
// Proposed API; expanded and compact are precompiled compatible layouts.
const registration = register(program, {
  recovery: {
    onUnsatisfiable: {
      try: [
        { name: 'expanded', layout: expanded },
        { name: 'compact', layout: compact },
      ],
      otherwise: 'css',
    },
  },
});
```

Define this list as the ordered candidate set for each managed root, replacing its default layout when configured. Validate unique names, compatible root scope, binding/access contracts, and a small candidate-count limit at registration. Do not accidentally mount competing controllers for the same outputs.

Try candidates in order against a stable input snapshot; commit only a winning candidate's output. Native feasibility checks can be write-free. A browser candidate that changes intrinsic measurement or CSS mode still needs bounded apply/measure reconciliation and rollback. A successful linear solve alone is not proof that the rendered candidate fits. Candidate attempts must not notify observers as successful layouts until settled.

Start with alternatives sharing the same DOM structure and measured inputs. Structural changes such as moving a panel to a drawer need explicit application state and accessibility behavior; a solver must not silently hide a focused control. CSS container queries are simpler when known width thresholds fully determine that switch.

Separate immediate demotion on infeasibility from promotion to a preferred candidate. Use explicit activation/reentry thresholds when the product knows them; otherwise retry on external input revisions with a bounded attempt budget. Do not claim a generic margin can be inferred from every constraint system. Define hysteresis and commit semantics before enabling automatic promotion, so boundary noise cannot cause flicker.

## Implementation order

1. Introduce truthful status and recovery events without changing the solver or current defaults.
2. Centralize output ownership/restore logic; implement explicit `css` and `hold` policies.
3. Add ordered candidates with shared measurements, per-candidate rollback, attempt limits, and explicit promotion rules.
4. Improve conflict explanation independently. Current related-rule diagnostics identify an infeasible required prefix, not a minimal conflict set. Minimal-set extraction should be optional and bounded, not part of every resize.

## Required acceptance tests before shipping

- Both policies on first failure, failure after success, and later recovery.
- Soft violations never trigger fallback; required constraints never silently become soft.
- Styles and CSS-variable priorities restore exactly; application edits survive.
- Removed/reparented elements lose stale ownership and cannot receive held writes.
- Failed revision does not spin observers or emit duplicate state events.
- Alternatives choose the first feasible candidate, handle all-infeasible cases, and distinguish numeric success from rendered geometry mismatch.
- Rapid resizing/policy changes cannot commit an obsolete candidate.
- Focus and DOM identity survive; any application-driven hiding has an explicit focus policy.
- Widths around promotion/demotion boundaries do not oscillate.
- No-Wasm/no-JavaScript baseline remains usable.

These are design requirements, not passing tests for the proposed recovery APIs. Existing capability probes, solver boundary tests, and demo-level recovery tests do not establish implementation of these options.
