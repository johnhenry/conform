# Workspace

The [workspace](https://johnhenry.github.io/constrain/workspace.html) is one editor for the property model. Drag and resize, use generic share/equation/distribution forms, or edit JavaScript directly. Generated code uses `@johnhenry/constrain/model`. Presets demonstrate a chain, shared right edges with unequal sizes, and distributed widths.

The form accepts comma-separated paths such as `a.right, b.right, c.right`. Share makes them equal. Equal/At least/At most compare the first with the second plus an offset, or with a constant when one path is supplied. Distribute accepts a total and a ratio per path. Full expression building and custom strengths are available in code.

Arrow keys move by four pixels, Alt uses one-pixel steps, and Shift resizes. Escape or lost capture cancels a gesture. Focus selects the deletion target. Accepted state is saved locally under the version-2 storage key. Old stored layouts are not silently migrated to a different policy.

Edits are strong preferences; explicit preference tiers precede size preservation, then position preservation. Required constraints and bounds always hold. See [model semantics](model.md). Rejected drafts retain accepted output, expose a bounded candidate conflict group set, and can be retried after removing a group or discarded. Deleting an object removes entire dependent groups in one undoable edit.

The code editor evaluates trusted JavaScript in a worker with a two-second limit. Create `layout` using named imports from `@johnhenry/constrain/model`. Syntax errors, rejected API operations, exceptions, and timeouts retain accepted output. Form changes preserve unapplied drafts; Use current design replaces the draft. Concurrent changes invalidate pending code results. Code drafts are not persisted; the accepted model is. Worker execution is not a security sandbox.

Replay runs nine requirement changes plus repeated edits, then restores the design. Timings distinguish worker execution, input-to-DOM, and next-frame opportunity; none is actual painted-frame latency. Measurements are not a claim that generic affine solving beats specialized arithmetic.

## Workspace storage

The workspace saves accepted designs under `constrain-workspace-v2`. On load it prefers the current valid design. If only an older valid design is available, the workspace validates the geometry and rules, saves a copy under the new key and then removes the old entry. If writing fails, the design remains available in memory and the original stays in storage for a later retry.
