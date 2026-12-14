# 0003. Time-dependent parameters: public API or not?

Status: accepted as a prototype. Recommendation: ship `createTrack` and `createTimeline` inside `@johnhenry/constrain/ecmanim` marked as a prototype, do not add a separate subpath, and revisit before 0.3.
Resolves the decision in [johnhenry/constrain#37](https://github.com/johnhenry/constrain/issues/37). Coordination: [johnhenry/ecmanim#200](https://github.com/johnhenry/ecmanim/issues/200).

## What was tried

- **Tracks** (`extensions/ecmanim-timeline.mjs`): numeric parameters over explicit timestamps with easing, `hold`, `step`, jumps (two keyframes at one time, read from either side), clamped or rejected endpoints, inverse interpolation that lists every solution and flags ambiguity, and reversal.
- **Timelines**: arrangements (rule builders) switched on a schedule, parameters sampled per time, optional blended transitions, `compare` against a real solve at each sample.
- **Binding**: any `value(t)` function or track goes into a binding's `parameters`, sampled once per logical time.

## Findings

1. **Affine parameters interpolate exactly.** A gap or pin position that enters the layout linearly gives the same geometry whether you solve at each sample or interpolate between two solved keyframes, provided the same rules are active and you interpolate by the parameter's own progress (an eased parameter needs `by: 'gap'`, not time). The tests assert this to 1e-6.
2. **Non-affine behavior is common and detectable.** A soft preference that saturates against a limit, or a switch of arrangement inside a span, makes interpolated positions differ from a solve by whole units. `compare` reports it (`exact: false`, with a note) so a renderer can fall back to solving at each frame.
3. **Switching arrangements without a jump needs both arrangements evaluated at the same time.** Blending two solves that read the same parameters is continuous at both ends; a discrete switch jumps by the distance between the arrangements (`jumpAt` measures it).
4. **Time is already ecmanim's.** ecmanim stamps every placement problem with the logical time and frame index, owns trackers and the scene clock, and decides what a frame is. Everything here is a pure function of a time passed in, so it needs no clock, no scheduler and no renderer, and `tracker.setValue(track.value(t))` is the whole integration.

## Decision

- **Do not make it a stable public API yet.** The surface (easing names, the schedule shape, blending as a linear mix of two solves) is a first guess: a linear mix of positions is not what every transition wants, and ecmanim's own animation facilities may be a better home for the curve vocabulary. The tests pin behavior, not the shape.
- **No separate subpath.** The module imports only the scene adapter and has no dependencies, so a subpath would add packaging weight (an export, types, a package test) without isolating anything. It lives in `@johnhenry/constrain/ecmanim` and is documented as a prototype; moving it later is cheap because it imports nothing else from the package.
- **Reuse ecmanim's native timing.** Tracks are plain functions precisely so that ecmanim's `ValueTracker` and timing can drive and read them. If ecmanim grows a native parameter timeline, `createTrack` should become a thin adapter or be removed rather than compete.
- **What would justify promoting it.** A second consumer that needs tracks without ecmanim, or ecmanim asking for the schedule vocabulary. Until then the binding's `parameters` option and `compare` are the supported way in.

## Limits

Prototype only: no per-property easing inside a transition, no spring or physics easings, no automatic fallback from interpolating to solving, and a timeline solves a fresh scene per evaluation (fine for at most 16 items, not for a per-frame hot path without the binding's cache).
