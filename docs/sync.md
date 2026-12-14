# Synchronize a model between tabs and workers

`@johnhenry/constrain/sync` is an **optional** way to show one authoritative model in more than one place: an editor in one tab and a detached inspector in another, or a model on the main thread and a read-only view in a worker. It starts with **one writer**. Ownership is specified before anything resembling concurrent editing.

```js
import { createLayout } from '@johnhenry/constrain';
import { hostSync, joinSync, fromPort } from '@johnhenry/constrain/sync';
import { readValues } from '@johnhenry/constrain/core';

// Tab A: the editor owns the model.
const layout = createLayout({ /* ... */ });
const host = hostSync(layout, { transport: fromPort(new BroadcastChannel('design')) });

// Tab B or a worker: a read-only view.
const view = joinSync({ transport: fromPort(new BroadcastChannel('design')) });
view.subscribe(state => draw(readValues(state)));

layout.edit('photo', { x: 80 });   // the view follows
host.heartbeat();                  // call on your own schedule; see "Gaps"
host.close(); view.close();        // idempotent; the channels stay open and yours
```

## Who may write, and who owns undo

- **The host is the only writer.** A follower holds a [`State`](core.md#state), not a model. It has no `edit`, `undo` or anything else that changes anything, and the host accepts no command from a peer. There is no write message in the protocol: any message that is not part of it is dropped.
- **The host owns history and undo.** Undo and redo happen on the host's model, and followers see the resulting state. A follower keeps no history, so it can never undo. A second editor that wants to write must ask the host's owner through your own channel; deciding to honour it is application code.
- **Two hosts on one channel.** Each ignores the other's messages and reports `host-conflict` through `onProblem`; a follower stays with the first host it joined. Channel names are not authority: do not run two writers on one name.
- This is deliberately different from Window Algebra's cross-tab sync (state snapshots with a last-writer-wins Lamport clock, undo as an ordinary change). That suits many equal editors; it cannot keep one model's rule IDs, history and conflicts coherent. See [decision 0002](https://github.com/johnhenry/constrain/blob/main/docs/decisions/0002-shared-history.md).

## The transport

A transport is anything with `send(message)` and `subscribe(listener)`, where `subscribe` returns a function that stops listening. Messages are structured-clone data. Inject your own (a socket, a test double) or wrap a port:

`fromPort(port, { accept?, start = true })` wraps a `MessagePort`, `BroadcastChannel`, `Worker` or anything with `postMessage` and `addEventListener('message')`. `accept(event)` filters incoming events (check `event.origin` or `event.source` there). `start` calls `port.start()`, which a `MessagePort` needs after `addEventListener`. **Teardown removes only the listener it added and never closes the port**, so a caller's channel stays usable after `close()` and can be subscribed again.

## Protocol

Every message is `{ ns: 'constrain-sync', v: 1, type, ... }`. A message of a newer `v` is reported as `version` and dropped, never guessed at.

| Message | From | Holds |
| --- | --- | --- |
| `hello` | follower | `peer`, `versions`; sent on join. Answered with `welcome` |
| `announce` | host | `epoch`, `seq`; on start and `announce()`. A follower that has not joined (or whose host restarted) answers with `hello` |
| `welcome` | host, to one peer | `epoch`, `seq`, `state`: the current [state](core.md#state), the **initial snapshot** and the late-join answer in one |
| `change` | host | `epoch`, `seq`, `digest`, and either `{ kind: 'command', entry }` or `{ kind: 'state', state }` |
| `head` | host | `epoch`, `seq`, `digest`: the heartbeat |
| `resync` | follower | asks for `welcome` again |
| `bye` | either | the sender is closing |

- A **command** change carries a [recording entry](recording.md): the core command with the rule IDs the host assigned, so the follower, applying it with `reduce`, numbers rules exactly as the host did. Commands are incremental; a follower applies one in the order the host committed it.
- A **state** change is used for everything a command cannot say: undo and redo (a follower keeps no history to step back through), `resize`, `addObject`, `deleteObject` and `reset`. It is the whole state again, validated through the [snapshot checks](lifecycle.md#validate-and-migrate-untrusted-snapshots), so a snapshot of any readable version joins and a newer one is refused.
- **`digest`** is a hash of the host's snapshot after the change (values rounded to `1e-6`, rules by ID and shape). A follower checks that applying the change reached the same digest, and keeps nothing otherwise.
- **`epoch`** names one run of a host. A host that restarts or resumes begins a new epoch (and `seq` from 0); changes from any other epoch are `stale`.

## Messages that should not happen

Each is dropped, counted in `stats` and reported through `onProblem`; none is ever applied, and none changes the follower.

| Case | `problem.kind` | What happens |
| --- | --- | --- |
| Not plain data, hostile (a throwing proxy, an accessor, a cycle), wrong shape, bad ids or numbers | `malformed` | dropped. Messages are copied as plain data with the snapshot limits before anything reads them |
| A newer protocol version | `version` | dropped |
| A change already applied (seq at or below the follower's) | `duplicate` | dropped |
| A change from another epoch | `stale` | dropped |
| A change ahead of the next one (**reordered**) | | held, up to `window` (default 8); applied in order when the missing ones arrive |
| Too many held, or too far ahead (a **gap**) | `gap` | `resync()`: the follower asks for the state again |
| A change that does not apply or reaches another digest | `diverged` | `resync()` |
| The host's own message, or a follower's, seen again (**echo**) | | ignored. A host never answers a host, a follower never answers a follower, and a follower never sends changes, so a channel that delivers everything to everyone settles |
| A host the follower did not join | `host-conflict` | ignored |
| `send` throws (a closed channel) | `send-failed` | counted and reported; the model is unaffected |

## Gaps, disconnects and reconnects

Nothing here uses a timer, so teardown has nothing to cancel and behavior is the same under any scheduler. Call **`host.heartbeat()`** on a schedule you choose (an interval, a visibility change); a follower that is behind or whose digest differs asks for the state again. After a reconnect call **`follower.resync()`**; a heartbeat repairs a follower that does not. `view.live` is `false` after the host says `bye`; the last state stays readable. `host.pause()` stops sending; `host.resume()` starts a new epoch and announces, and followers rejoin from the state as it is then (changes made while paused are not queued). `follower.pause()` stops applying and `resume()` resyncs.

## Teardown

`host.close()` and `view.close()` (also `[Symbol.dispose]`, so `using`) are **idempotent**: they remove the listener this side added, stop observing the model, send a best-effort `bye` and nothing else. They do not close or otherwise touch the transport. After close, every call is a no-op and the model keeps working.

## Trust boundary

- **The channel is not authenticated.** A `BroadcastChannel` reaches every same-origin context that knows its name; a `MessageChannel` port reaches whoever holds it. Names are not secrets. Do not use this across origins without your own authentication and an `accept` filter that checks `event.origin`.
- **A follower trusts its host for what it shows.** A hostile host can show any values; it cannot make the follower run code or hold anything but a valid state, because every message is copied as plain data, every state is validated, and every command is applied by the core's validators.
- **A host trusts nothing it receives.** It reads only `hello`, `resync` and `bye`, answers each with a state, and never applies a field of a message to the model.
- **A state or recording can hold sensitive values** (names, numbers, rule names). It goes to everyone on the channel. [Redact](recording.md#redaction) what you log; this module does not redact what it sends.
- Plain `postMessage` structured clone limits apply. The snapshot limits (about 200000 values, 64 rules, 16 objects) bound what a follower will accept.

## What it does not do

No concurrent editing, no merging, no operational transform, no persistence, no ordering across two hosts, and no delivery guarantee beyond the above repair: a change lost between heartbeats is repaired at the next one, not instantly. A solver function cannot cross a boundary: a nonlinear model needs `solver` on both sides (`hostSync(model, { solver })`, `joinSync({ solver })`).

`tests/sync.test.mjs` covers all of this with a fake transport that can drop, repeat and reorder messages, and with a real `MessageChannel` and `BroadcastChannel`.
