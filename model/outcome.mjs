// Shared vocabulary for mutation results: outcomes, stable failure codes and tolerances.
export const TOLERANCE=1e-6;

/** Tag a validation failure with a stable code. Untagged validation errors become `invalid-input`. */
export const problem=(code,message)=>Object.assign(new TypeError(message),{problem:code});

/** The closed set of coarse categories shared with Window Algebra and ecmanim. Every reason maps to exactly one. */
export const CATEGORY=Object.freeze({
 'invalid-input':'invalid','malformed':'invalid','unknown-kind':'invalid','unsupported-version':'invalid','future-version':'invalid','solver-mismatch':'invalid','incompatible-kind':'invalid',
 'unknown-target':'missing','foreign-reference':'missing','unknown-rule':'missing','missing-solver':'missing',
 'infeasible':'conflict','limit-exceeded':'conflict','domain':'conflict','duplicate-id':'conflict',
 'unresolved':'failed','restore-failed':'failed'
});
export const categoryOf=reason=>CATEGORY[reason]??'conflict';

/** Map a thrown error to one of the documented, stable failure codes. */
export const codeOf=error=>({conflict:'infeasible',domain:'domain',unresolved:'unresolved'})[error?.code]??error?.problem??'invalid-input';

/** Compare accepted states ignoring solver noise far below the 1e-6 feasibility tolerance. */
export const sameState=(a,b)=>{
 if(typeof a==='number'&&typeof b==='number')return Math.abs(a-b)<=1e-9;
 if(a instanceof Map&&b instanceof Map)return a.size===b.size&&[...a].every(([key,value])=>b.has(key)&&sameState(value,b.get(key)));
 if(Array.isArray(a)||Array.isArray(b))return Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((x,i)=>sameState(x,b[i]));
 if(a&&b&&typeof a==='object'&&typeof b==='object'){
  const keys=new Set([...Object.keys(a),...Object.keys(b)]);
  return [...keys].every(key=>sameState(a[key],b[key]));
 }
 return a===b;
};

/** Describe an edit target by its owned path when the expression is a plain variable or a known edge. */
export const edgeTerms={
 right:{x:1,width:1},bottom:{y:1,height:1},centerX:{x:1,width:.5},centerY:{y:1,height:.5}
};
