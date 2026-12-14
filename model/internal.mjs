// Hook between the live models and the pure core. Not public API.

/** Symbol key under which a model exposes "serialize these rule groups without installing them". */
export const PORTABLE=Symbol('constrain.portableRules');

/** Symbol key under which a model accepts "raise the rule-ID counter to at least this number". The core uses it so a replayed command gets the IDs the live model assigned. */
export const RAISE=Symbol('constrain.raiseSequence');
/** Symbol key under which a model accepts observers of its committed mutations (recording and sync build on it). */
export const OBSERVE=Symbol('constrain.observe');
/** Symbol key under which a model reports its history settings, `{ on, limit }`. A recording stores the limit so a replay keeps the same depth. */
export const HISTORY=Symbol('constrain.history');
/** Symbol key under which a model reports how many gestures are open (a gesture changes the live values before it commits). */
export const OPEN=Symbol('constrain.openGestures');
