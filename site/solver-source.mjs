const configurations={
 packing:{module:'geometry',factory:'createGeometryRunner',note:'The JavaScript worker delegates packing to the compiled geometry engine. This is the actual integration source, not a JavaScript reimplementation of the algorithm.'},
 quadratic:{module:'geometry',factory:'createGeometryRunner',note:'The JavaScript worker delegates quadratic optimization to the compiled geometry engine and Clarabel.'},
 nonlinear:{module:'geometry',factory:'createGeometryRunner',note:'The JavaScript worker delegates local fitting to the compiled geometry engine.'},
 diagram:{module:'diagram',factory:'createDiagramRunner',note:'The worker validates the model and calls ELK. ELK performs graph layout and routing.'},
 physics:{module:'physics',factory:'createPhysicsRunner',note:'The worker creates a Rapier world, bodies and colliders, applies forces, and steps the simulation. Rapier performs contact resolution.'},
};
const sources={
 geometry:()=>Promise.all([import('../extensions/geometry.mjs?raw'),import('../extensions/geometry.worker.mjs?raw')]),
 diagram:()=>Promise.all([import('../extensions/diagram.mjs?raw'),import('../extensions/diagram.worker.mjs?raw')]),
 physics:()=>Promise.all([import('../extensions/physics.mjs?raw'),import('../extensions/physics.worker.mjs?raw')]),
};
/** Show the integration call and lazily load the actual source files on expansion.
 * @example showSolverSource('physics');
 */
const versions=new WeakMap();
export const showSolverSource=(family,root)=>{
 const current=(versions.get(root)??0)+1;versions.set(root,current);const {module,factory,note}=configurations[family];
 const $=id=>root.querySelector(`[data-control="${id}"]`);
 $('solver-source-note').textContent=note+' The scoped example uses using (native support or transpilation required). Cleanup is synchronous; await the run before leaving its scope. Event-lived runners can still use dispose().';
 $('solver-call').textContent=`import { ${factory} } from "@johnhenry/constrain/extensions/${module}";\n\n// Use the editable JSON model above.\nconst model = JSON.parse(document.querySelector("#${family}-model").value);\n{\n  using runner = ${factory}();\n  const result = await runner.run(${family==='physics'?'{ ...model, record: true }':'model'}, {\n    timeoutMs: Number(document.querySelector("#${family}-timeout").value),\n  });\n  console.log(result); // Validate accepted geometry before rendering.\n} // Automatically disposes the runner, including on exceptions.`;
 $('solver-implementation').textContent='Expand to load the source.';
 const load=async()=>{
  if(!$('solver-source-details').open)return;
  try{const [adapter,worker]=await sources[module]();if(current!==versions.get(root))return;$('solver-implementation').textContent=`// extensions/${module}.mjs\n${adapter.default}\n// extensions/${module}.worker.mjs\n${worker.default}`;}
  catch(error){if(current===versions.get(root))$('solver-implementation').textContent=`Source unavailable: ${error.message}`;}
 };
 $('solver-source-details').ontoggle=load;load();
};
