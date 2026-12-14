// Hooks between the live models and the pure core. Neither is public API.

/** Symbol key under which a model exposes "serialize these rule groups without installing them". */
export const PORTABLE=Symbol('constrain.portableRules');

let floor=0;
/** Construct a model whose rule IDs continue after `last` even when no rule with that ID survives. */
export const withRuleSequence=(last,build)=>{
 const previous=floor;floor=last;
 try{return build();}finally{floor=previous;}
};
export const ruleSequenceFloor=()=>floor;
