/// <reference lib="esnext.disposable" />
import type {NonlinearSolver} from './index.mjs';
import type {State,StateValues} from './core.mjs';
import type {Recordable} from './recording.mjs';

/** Anything that can carry plain-data messages: `send` posts one, `subscribe` listens and returns a function that stops listening. Messages are structured-clone data. */
export interface SyncTransport {send(message:unknown):void;subscribe(listener:(message:unknown)=>void):()=>void}
/** What `fromPort` accepts: a MessagePort, BroadcastChannel, Worker or anything shaped like one. */
export interface PortLike {postMessage(message:unknown):void;addEventListener(type:'message',listener:(event:any)=>void):void;removeEventListener(type:'message',listener:(event:any)=>void):void;start?():void}
export interface PortOptions {accept?:(event:any)=>boolean;start?:boolean}
/** Wrap a port as a transport. `accept(event)` filters incoming events. Unsubscribing removes only the listener it added and never closes the port. */
export const fromPort:(port:PortLike,options?:PortOptions)=>SyncTransport;

/** Something a host or follower noticed and did not act on. */
export interface SyncProblem {kind:'malformed'|'version'|'version-mismatch'|'duplicate'|'stale'|'gap'|'diverged'|'host-conflict'|'unsolicited'|'peer-limit'|'coalesced'|'rate-limited'|'send-failed'|'listener';message:string;[key:string]:unknown}
export interface SyncOptions {transport:SyncTransport;id?:string;onProblem?:(problem:SyncProblem)=>void;solver?:NonlinearSolver}
export interface HostStats {sent:number;received:number;ignored:number;malformed:number;sendFailures:number;joins:number}
export interface HostOptions extends SyncOptions {
 /** Most followers welcomed at once, 1 to 1024. Default 64. Further joins are ignored (kind `peer-limit`) until one says `bye`. */
 maxPeers?:number;
 /** A peer may ask a few times in this many milliseconds (a retry after a lost answer), not without end. Default 100. */
 welcomeInterval?:number;
 now?:()=>number;
}
export interface Host {
 readonly id:string;readonly epoch:string;readonly seq:number;readonly closed:boolean;readonly paused:boolean;readonly peers:string[];readonly stats:HostStats;
 heartbeat():void;announce():void;pause():void;resume():void;close():void;[Symbol.dispose]():void;
}
/** Make a model the one writer: followers get its state at join and every committed change after. It also owns undo.
 * @example const host=hostSync(layout,{transport:fromPort(new BroadcastChannel('doc'))});
 */
export const hostSync:(model:Recordable,options:HostOptions)=>Host;

export interface JoinOptions extends SyncOptions {window?:number}
/** What changed a follower: the first state, a command, a whole state (after undo or a change commands cannot express), or the host closing. */
export interface SyncChange {kind:'join'|'command'|'state'|'host-closed';seq:number}
export interface FollowerStats {received:number;applied:number;duplicates:number;stale:number;malformed:number;ignored:number;resyncs:number;diverged:number;sendFailures:number;held:number}
export interface Follower {
 readonly id:string;readonly joined:boolean;readonly live:boolean;readonly host:string|undefined;readonly epoch:string|undefined;readonly seq:number;
 readonly state:State|undefined;readonly values:StateValues|undefined;readonly closed:boolean;readonly paused:boolean;readonly stats:FollowerStats;
 subscribe(listener:(state:State|undefined,change:SyncChange)=>void):()=>void;
 resync():boolean;
 /** Move to another host on purpose: with an id only that host is followed, without one the first host that welcomes this follower is adopted. */
 retarget(hostId?:string):boolean;
 pause():void;resume():void;close():void;[Symbol.dispose]():void;
}
/** Follow a host with a read-only replica held as a State. Call `resync()` after a reconnect. When the host says `bye` (or `resync()` finds it not live) the next host that welcomes the follower is adopted, with a fresh epoch and its full state.
 * @example const view=joinSync({transport:fromPort(channel)});view.subscribe(state=>draw(readValues(state)));
 */
export const joinSync:(options:JoinOptions)=>Follower;
