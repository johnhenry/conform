// The compiler supplies public names, import paths and shapes. These notes
// describe intent, ownership and failure behavior that a shape cannot express.
export const typeGroups=[
 ['Rules and diagnostics',{
  Rule:['Opaque constraint descriptor','Create one with equal, share or another rule builder. Pass the original object to add or replace. Copying it or serializing it loses its identity. Read StoredRule or InspectedRule for details.','equal','model.add / remove / replace','model.rules','model.inspect'],
  RuleGroup:['One rule or a nested collection','Pass a Rule or an array of groups to add or replace. The model flattens the group and accepts or rejects it as one operation.','model.add / remove / replace','prefer'],
  Handle:['Installed rule IDs','Keep the handle returned by a successful add or replace. It identifies all rules installed together. Use it on the model that issued it and check has before reuse.','model.has','model.disable','layout.remove'],
  StoredRule:['Saved rule data','Read model.rules or snapshot.rules to inspect IDs, expressions and preferences. Editing the returned copy has no effect. Use a fresh Rule to replace a relationship.','model.rules','layout.replace'],
  InspectedRule:['Rule diagnostics at the current values','Read constraints from inspect or rulesFor. A residual measures the discrepancy. Disabled rules are inactive and have null residual and satisfaction.','model.inspect','model.rulesFor'],
  Strength:['Priority of a relationship','Required relationships must hold. Strong, medium and weak preferences can yield to higher priorities.','prefer'],
  Preference:['Rule settings','Give a rule a name for diagnostics. Strength chooses a priority and positive weight controls its influence within that tier.','equal','share'],
  SoftPreference:['Settings for a preference','Choose strong, medium or weak. A required rule cannot be requested through prefer.','prefer'],
  ExpressionTree:['Saved nonlinear operation','A snapshot stores an operation and its arguments here. Restore the snapshot with the matching solver to evaluate it.','constrain.from'],
  SerializedExpression:['Saved expression data','Constants and named coefficients describe the affine part. A tree can record nonlinear operations. Use live Expression references when making edits.','model.variable','constrain.from']
 }],
 ['Numeric models and expressions',{
  ScalarModel:['Editable numeric state','Hold onto the model between edits. Read values for accepted numbers and refs to build rules. T describes the values and E describes the supported expressions.','constrain','model.edit'],
  NumericValues:['Nested numeric inputs','Supply plain objects with numeric leaves. Each leaf becomes an editable variable. Arrays and strings are invalid.','constrain'],
  ModelOptions:['Bounds and solver selection','Use numeric leaf paths to set minimums or maximums. Supply the nonlinear adapter at construction for variable products and roots.','constrain','nonlinear'],
  References:['Reference tree','Follows the keys of the original values. Each numeric leaf becomes a model-owned expression. Use values for display.','model.refs'],
  NumericPath:['Path to a numeric leaf','For a nested clip with a duration, clip.duration is a path and clip is a branch. Paths support up to eight segments.','model.variable','model.variables'],
  Editable:['Widened input values','A literal initial value such as 3 becomes number, so the type continues to describe the state after an edit.','constrain'],
  Expression:['Symbolic numeric value','Use plus and minus with constants or same-model expressions. Multiplication and division accept numeric constants. Evaluate with model.value.','model.variable','model.value'],
  NonlinearExpression:['Expression with local nonlinear operations','Create a scalar model with nonlinear() and take a reference from it. Variable products, division, roots and absolute values can depend on the starting point.','nonlinear','expression.times','expression.sqrt'],
  NonlinearSolver:['Opaque scalar solver adapter','Call nonlinear() from @johnhenry/constrain/nonlinear. Pass its result as the solver option when constructing or restoring a scalar model. The public kind field reads “nonlinear”. A plain object with this field alone will not work.','nonlinear','constrain','constrain.from'],
  Operand:['One expression or number','Use a constant for a fixed quantity or a reference for a value the model can change.','equal','sum'],
  Inputs:['Collection of operands','Pass an array of numbers and expressions. Check each function for its minimum length and ownership requirements.','share','distribute'],
  ScalarSnapshot:['Saved scalar state','Includes values, bounds and stored rules. A nonlinear snapshot requires the adapter again on restore.','constrain.from']
 }],
 ['Editing and history',{
  Lifecycle:['Shared model operations','Layouts, palettes and scalar models provide inspection, subscriptions, transactions and history. Cloning creates new reference identities.','model.subscribe','model.transaction','model.clone'],
  Gesture:['One edit across many updates','Call update while dragging. Commit once to record the gesture or cancel to restore the original values. Disposal cancels an unfinished gesture.','gesture.update','gesture.commit','gesture.cancel'],
  ScalarGesture:['Numeric edit session','Each update takes a number. Read accepted values from the returned ScalarResult.','gesture.update'],
  PathGesture:['Gesture selected by the target path','An object or color name accepts a patch. A path to a single property accepts a number.','layout.beginEdit'],
  Result:['Layout mutation outcome','Check ok. Both branches contain accepted geometry. A failure also gives a reason and message, and may include a conflicting draft.','layout.edit'],
  AddResult:['Layout installation outcome','Check ok before accessing handle. A successful add or replacement returns the handle for the new group.','layout.add','layout.replace'],
  ScalarResult:['Scalar or palette mutation outcome','Read values even when an edit is limited. On rejection, check reason and message. A local search failure does not prove infeasibility.','model.edit'],
  ScalarAddResult:['Scalar or palette installation outcome','On success, save handle for later changes. On failure the previous values are retained.','model.add / remove / replace']
 }],
 ['Layout and geometry',{
  Point:['A position','Holds x and y. Layouts use numeric canvas coordinates, references use Expression, and a diagram route reports numeric points to connect in section order. The same shape as Window Algebra.','layout.edit','createDiagramRunner'],
  Size:['Dimensions','Holds width and height. Use Size for layout bounds and Partial<Size> for resize patches. CSS lengths are rejected.','createLayout','layout.resize'],
  Rect:['Rectangle in canvas coordinates','A Point plus a Size: x and y for the top-left corner and positive dimensions. Use Partial<Rect> for edits. Read accepted numbers from layout.values.','createLayout','layout.edit'],
  Layout:['Bounded rectangle model','Use refs to relate members, container for canvas edges and values to render accepted rectangles. Membership can change at runtime.','createLayout','layout.state'],
  LayoutPath:['Rect property path','Combine an object name or container with a field such as width, right or centerY. Derived edges are available too.','model.variable'],
  ObjectReference:['Live rectangle properties','A read-only Rect<Expression> plus derived left, top, right, bottom, centerX and centerY. Deleting an object invalidates its references.','layout.object','layout.container'],
  Target:['Layout object identifier','Pass a name, the original input rect or its reference. A copied rect does not preserve identity.','layout.object','layout.edit'],
  Snapshot:['Saved layout state','Version 2 stores bounds, layout policies, nodes and rules. Restoring creates a separate layout with fresh references.','createLayout.from']
 }],
 ['Colors',{
  OKLCH:['Color channel values','Supply lightness, chroma and hue in degrees. Alpha defaults to 1. The palette checks its configured gamut policy.','createPalette'],
  ColorReference:['Live color channels','Use the four expressions in rules or edit the whole color with a patch.','palette.color','model.edit'],
  ColorPath:['Color channel path','Combine a known color name and a channel, such as brand.hue or brand.alpha.','model.variable'],
  ColorTarget:['Palette color identifier','Pass a color name, the original input color or its reference.','palette.color','palette.css'],
  PaletteValues:['Accepted color values','Read all four numeric channels for each named color. Use palette.css to obtain a CSS string.','palette.css'],
  Palette:['Editable OKLCH model','Hue stays unwrapped in the model. Use css for display and check edit results for gamut rejection.','createPalette','palette.css']
 }],
 ['Workers and solver models',{
  Runner:['Worker request lifecycle','Run a model and await its outcome. A new run supersedes the previous request on this runner. Dispose when finished.','runner.run','runner.cancel','runner.dispose'],
  RunOptions:['Request controls','Revision labels the result. Pass an AbortSignal for cancellation and timeoutMs for the time budget.','runner.run'],
  Outcome:['Common worker response','Every result includes status, revision and elapsed milliseconds. Inspect family-specific fields only after checking status.','runner.run'],
  Status:['Worker completion state','Unknown means no conclusion. Cancelled also covers superseded requests. Only use an output appropriate to the solver family.','runner.run'],
  PackingModel:['Rectangle packing request','Set container dimensions, spacing and a candidate budget. Items have unique IDs and cannot rotate.','createGeometryRunner'],
  QuadraticModel:['Weighted least-squares request','Each coefficient array follows variable order. Targets express weighted goals and constraints impose equalities or upper bounds.','createGeometryRunner'],
  NonlinearModel:['Worker geometry fit','Refer to points by zero-based index. Lengths use model units and angles use radians. This worker solves a submitted geometry problem separately from the scalar adapter.','createGeometryRunner'],
  GeometryOutcome:['Packing, optimization or fitting result','Packing returns placements, quadratic optimization returns values, and a local fit returns points. Check status before using candidate data.','createGeometryRunner'],
  DiagramModel:['Graph layout request','Nodes have unique IDs and sizes. Edges reference existing nodes. The default direction is RIGHT.','createDiagramRunner'],
  DiagramOutcome:['Graph placement and routing result','On success read graph.children for node bounds and graph.edges for connector sections. Check for absent sections.','createDiagramRunner'],
  Vector:['Two-dimensional physics quantity','The interpretation of x and y depends on the field, such as gravity or velocity.','createPhysicsRunner'],
  Body:['Rectangular rigid body','Position uses center coordinates. Width and height are full dimensions. Fixed bodies remain stationary.','createPhysicsRunner'],
  PhysicsModel:['Fixed-step simulation request','Set gravity, step count and time per step in seconds. Enable record for playback frames.','createPhysicsRunner'],
  PhysicsFrame:['Recorded simulation sample','Use seconds for playback timing. Each body reports its position, angle in radians and velocity.','createPhysicsRunner'],
  PhysicsOutcome:['Simulation result','A simulated result contains final bodies and elapsed simulation time. Recording adds sampled frames.','createPhysicsRunner']
 }],
 ['Signature helpers',{
  Limits:['Bounds on one variable','Set min, max or both using numbers in the variable’s units.','constrain'],
  Restore:['Snapshot restoration overloads','The saved solver kind determines whether the restore call needs a nonlinear adapter.','constrain.from'],
  ColorResult:['Palette edit result','A ScalarResult whose values contain the complete palette.','model.edit'],
  PaletteSnapshot:['Saved palette state','A version 1 snapshot with palette kind, gamut policy, channel values, bounds and rules.','createPalette.from'],
  NonlinearInput:['Input to a local operation','A numeric constant or NonlinearExpression. An affine variable cannot participate in these operations.','hypot'],
  OutputOf:['Inferred expression capability','A calculation on nonlinear references preserves their extra methods. Numeric constants alone produce a common Expression.','sum'],
  Aggregate:['Collection calculation','Takes a single array of operands and returns a symbolic result.','average'],
  LocalAggregate:['Nonlinear collection calculation','Accepts numbers and nonlinear references. Use the nonlinear solver for editable inputs.','min','max','hypot'],
  OneFactor:['Affine product check','An affine product accepts one editable factor and numeric constants. Use an inline tuple so TypeScript can count the factors.','product'],
  Project:['Selected property type','Each output element has the type of the property at the requested path.','select'],
  PropertyPath:['Selectable property path','Choose a property present on the input items, such as size.width.','select']
 }]
];
