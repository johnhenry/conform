import {Solver,Variable,Expression,Constraint,Operator,Strength} from '@lume/kiwi';
const op={'==':Operator.Eq,'>=':Operator.Ge,'<=':Operator.Le};
/** Explicitly freeze each higher-priority optimum. Rebuilding is the default;
 * tableau reuse is retained as an internal benchmark strategy.
 * Numeric Cassowary strength constants alone do not implement strict tiers.
 */
export const createBackend=({reuseTableau=false,tiers=['strong','medium','weak','stay']}={})=>{
 let solver=new Solver(),variables=new Map(),required=new Map(),volatile=[];
 const reset=()=>{solver=new Solver();variables=new Map();required=new Map();volatile=[];};
 const add=(constraint,temporary=true)=>{solver.addConstraint(constraint);if(temporary)volatile.push(constraint);return constraint;};
 return {solve:model=>{
  let requiredPhase=true;
  try{
   if(!reuseTableau)reset();
   for(const constraint of volatile.reverse())solver.removeConstraint(constraint);volatile=[];
   if([...variables.keys()].some(name=>!model.names.includes(name)))reset();
   for(const name of model.names)if(!variables.has(name))variables.set(name,new Variable(name));
   const desired=new Map();for(const r of model.normalized.filter(r=>r.strength==='required'))desired.set(JSON.stringify(r),r);
   for(const [key,constraint]of required)if(!desired.has(key)){solver.removeConstraint(constraint);required.delete(key);}
   const expression=r=>new Expression(r.constant,...r.terms.map(([name,c])=>[c,variables.get(name)]));
   for(const [key,r]of desired)if(!required.has(key))required.set(key,add(new Constraint(expression(r),op[r.operator],0),false));
   requiredPhase=false;
   for(const tier of tiers){
    const rules=tier==='stay'?model.names.map(name=>({constant:0,terms:[[name,1]],operator:'==',weight:1})):model.normalized.filter(r=>r.strength===tier);
    if(!rules.length)continue;
    const errors=[],objectives=[];
    for(const r of rules){
     const error=new Variable(),expr=expression(r);errors.push([r.weight,error]);
     add(new Constraint(error,Operator.Ge,0));
     if(r.operator!=='<=')add(new Constraint(expr.multiply(-1).minus(error),Operator.Le,0));
     if(r.operator!=='>=')add(new Constraint(expr.minus(error),Operator.Le,0));
     const objective=new Constraint(error,Operator.Eq,0,Strength.weak*r.weight);solver.addConstraint(objective);objectives.push(objective);
    }
    solver.updateVariables();const optimum=errors.reduce((sum,[weight,error])=>sum+weight*Math.max(0,error.value()),0);
    if(!Number.isFinite(optimum)||optimum>1e12)throw new Error('Tier optimum exceeds the supported finite range');
    // Freeze before removing this objective, otherwise unconstrained errors may drift.
    add(new Constraint(new Expression(...errors),Operator.Le,optimum));
    for(const objective of objectives)solver.removeConstraint(objective);
   }
   solver.updateVariables();return Object.fromEntries(model.names.map(name=>[name,variables.get(name).value()]));
  }catch(error){reset();throw Object.assign(new Error(String(error?.message??error)),{code:requiredPhase&&String(error?.message??error).includes('unsatisfiable constraint')?'conflict':'error'});}
 },dispose:reset};
};

// Normalize after removing cancelled terms so constant constraints behave identically across model facades.
export const normalizeRow=(value,operator='==',strength='required',weight=1)=>{
 const terms=Object.entries(value.terms).filter(([,n])=>n!==0),divisor=terms.length?Math.max(1e-12,...terms.map(([,n])=>Math.abs(n))):1;
 return {constant:value.constant/divisor,terms:terms.map(([key,n])=>[key,n/divisor]),operator,strength,weight};
};
