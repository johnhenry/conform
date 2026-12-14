import {typeGroups} from './type-guide.mjs';
import {typeReference} from './type-reference.mjs';
export const referenceGroups = [
  {
    "title": "Geometry model functions",
    "scope": "@johnhenry/constrain",
    "items": [
      {
        "name": "createLayout",
        "signature": "createLayout({ bounds, objects, inset = 16, minSize = 48, history? })",
        "description": "Create one synchronous affine system for geometry. No DOM binding is implicit. All dimensions and positions are solved together.",
        "arguments": "1\u201316 named {x,y,width,height} objects; names match [a-z][a-zA-Z0-9_]{0,31}. container, constructor, and prototype are reserved names. Canvas dimensions are positive and \u226410000. inset is nonnegative; minSize is positive. Each original object may be registered only once. history is true (100 steps), false (no undo or redo) or { limit: 1 to 1000 }.",
        "returns": "Returns Layout. Invalid or infeasible initial models throw. Explicit preferences precede size preservation, then position preservation; ties do not guarantee a particular object moves.",
        "example": "const layout = createLayout({ bounds: {width:760,height:420},\n  objects: {photo:{x:32,y:60,width:140,height:90}} });"
      },
      {
        "name": "share",
        "signature": "share(values, { strength = \"required\", weight = 1, name? } = {})",
        "description": "Make every expression in the array equal. This covers equal dimensions, aligned edges/centers, and cross-axis equality.",
        "arguments": "2\u201316 distinct expressions owned by the same model. strength is required, strong, medium, or weak. weight is positive and \u22641000000.",
        "returns": "Returns a rule descriptor; call layout.add to solve. Invalid descriptors throw. A failed addition keeps the accepted model.",
        "example": "layout.add(share([photo.right, caption.right]));\nlayout.add(share([photo.width, caption.height]));"
      },
      {
        "name": "distribute",
        "signature": "distribute(values, { total, min = 0, max?, ratio?, strength = \"medium\", weight = 1, name? })",
        "description": "Require the expression sum to equal total and enforce member bounds. Prefer adjacent values divided by their ratios to agree. Ratios are soft preferences, not mandatory proportions.",
        "arguments": "2\u201316 distinct expressions. total is a number or same-model expression. min/max are nonnegative scalars or arrays of matching length. Ratios default to ones and must be .01\u2013100. strength is strong, medium, or weak.",
        "returns": "Returns one rule group. Constructor validation throws; layout.add or replace reports infeasibility atomically. Default minimums do not override the model\u2019s minimum rectangle dimensions.",
        "example": "layout.add(distribute([a.height,b.height,c.height], {\n  total:layout.container.height.plus(-32), min:80, ratio:[2,1,1],\n}));"
      },
      {
        "name": "equal",
        "signature": "equal(a, b, { strength = \"required\", weight = 1, name? } = {})",
        "description": "Declare a = b as a rule. Add the rule to a model to solve it.",
        "arguments": "Operands are property expressions or finite numbers. References must have one owner. Weights are positive and \u22641000000.",
        "returns": "Returns a descriptor. It does not solve until added. All expressions/constants/coefficient arithmetic are bounded to magnitude 1000000.",
        "example": "layout.add(equal(caption.left, photo.right.plus(24)));"
      },
      {
        "name": "atLeast",
        "signature": "atLeast(a, b, { strength = \"required\", weight = 1, name? } = {})",
        "description": "Declare a \u2265 b as a rule. Add the rule to a model to solve it.",
        "arguments": "Operands are property expressions or finite numbers. References must have one owner. Weights are positive and \u22641000000.",
        "returns": "Returns a descriptor. It does not solve until added. All expressions/constants/coefficient arithmetic are bounded to magnitude 1000000.",
        "example": "layout.add(atLeast(caption.left, photo.right.plus(24)));"
      },
      {
        "name": "atMost",
        "signature": "atMost(a, b, { strength = \"required\", weight = 1, name? } = {})",
        "description": "Declare a \u2264 b as a rule. Add the rule to a model to solve it.",
        "arguments": "Operands are property expressions or finite numbers. References must have one owner. Weights are positive and \u22641000000.",
        "returns": "Returns a descriptor. It does not solve until added. All expressions/constants/coefficient arithmetic are bounded to magnitude 1000000.",
        "example": "layout.add(atMost(caption.left, photo.right.plus(24)));"
      },
      {
        "name": "model.refs",
        "signature": "model.refs",
        "description": "Read all owned references in the same shape as values. Layout members and colors are their existing facades. Nested scalar leaves are expressions.",
        "arguments": "Read-only getter on layouts, palettes and scalar models. Container bounds remain on layout.container.",
        "returns": "Frozen reference tree. Read layout.refs again after membership changes. A deleted object\u2019s references remain stale if its name is reused.",
        "example": "const { refs } = layout;\nlayout.add(share([refs.photo.right, refs.caption.right]));\nconst { brand, accent } = palette.refs;"
      }
    ]
  },
  {
    "title": "Expression arithmetic",
    "scope": "All models",
    "items": [
      {
        "name": "expression.plus",
        "signature": "expression.plus(value)",
        "description": "Add a number or another expression.",
        "arguments": "A finite number with magnitude at most 1,000,000 or an expression from the same model.",
        "returns": "A new immutable expression. Foreign references and unsupported operands throw.",
        "example": "const gapEnd = photo.right.plus(24);"
      },
      {
        "name": "expression.minus",
        "signature": "expression.minus(value)",
        "description": "Subtract a number or another expression.",
        "arguments": "A finite number with magnitude at most 1,000,000 or an expression from the same model.",
        "returns": "A new immutable expression. Foreign references and unsupported operands throw.",
        "example": "equal(caption.left,photo.right.minus(12));"
      },
      {
        "name": "expression.times",
        "signature": "expression.times(value)",
        "description": "Multiply by a number or another expression.",
        "arguments": "A finite number with magnitude at most 1,000,000 or an expression from the same model. An expression operand requires a scalar model created with nonlinear().",
        "returns": "A new immutable expression. Foreign references and unsupported operands throw.",
        "example": "const difference = photo.width.plus(caption.width.times(-1));"
      },
      {
        "name": "expression.dividedBy",
        "signature": "expression.dividedBy(value)",
        "description": "Divide by a number or another expression.",
        "arguments": "A finite number with magnitude at most 1,000,000 or an expression from the same model. An expression operand requires a scalar model created with nonlinear().",
        "returns": "A new immutable expression. Foreign references and unsupported operands throw. Zero and numeric divisors whose reciprocal exceeds 1,000,000 in magnitude throw immediately. A variable divisor of zero can cause a domain failure during solving.",
        "example": "share([photo.width.dividedBy(2),caption.width]);"
      }
    ]
  },
  {
    "title": "Scalar models and palettes",
    "scope": "@johnhenry/constrain (also @johnhenry/constrain/model)",
    "items": [
      {
        "name": "constrain",
        "signature": "constrain(values, { bounds = {}, solver?, history? } = {})",
        "description": "Start a numeric model directly from a plain object. Nested properties become editable references. Equivalent to createModel({ values, bounds, solver }).",
        "arguments": "One to 128 numeric leaves. Optional bounds use dotted paths. Pass nonlinear() as the solver for variable products. history is true (100 steps), false (no undo or redo) or { limit: 1 to 1000 }.",
        "returns": "A scalar model with owned refs, subscriptions and undo history. Invalid settings throw.",
        "example": "const model = constrain({ width: 100, height: 50 });\nconst { width, height } = model.refs;\nmodel.add(equal(width, height.times(2)));"
      },
      {
        "name": "constrain.from",
        "signature": "constrain.from(snapshot, { solver } = {})",
        "description": "Restore a numeric snapshot created by either numeric factory.",
        "arguments": "A scalar snapshot and its matching solver if nonlinear.",
        "returns": "An independent model with fresh references and empty history.",
        "example": "const copy = constrain.from(model.snapshot);"
      },
      {
        "name": "createModel",
        "signature": "createModel({ values, bounds = {}, solver?, history? })",
        "description": "Create named numeric variables, including nested paths. Mutations solve synchronously. Rejection preserves values and history; invalid descriptors throw before mutation. Required rules precede strong, medium, weak preferences, then stays.",
        "arguments": "Nonempty plain numeric object; 1\u2013128 leaves, at most eight path segments. Names start lowercase, contain letters, digits or underscores, max 32 characters. Optional path bounds {min,max}. Pass nonlinear() explicitly for variable products and other local operations. history is true (100 steps), false (no undo or redo) or { limit: 1 to 1000 }.",
        "returns": "Returns a ScalarModel; invalid initial state throws. Variable schema is fixed for this model.",
        "example": "const model=createModel({values:{spacing:{small:8,large:24}}});"
      },
      {
        "name": "createPalette",
        "signature": "createPalette({ colors, gamut = \"srgb\" })",
        "description": "Create OKLCH colors backed by the same scalar model. Hue is unwrapped and affine; no circular or contrast solver.",
        "arguments": "Named {lightness,chroma,hue,alpha?}; lightness/alpha 0\u20131, chroma nonnegative, default alpha 1. gamut is srgb or css.",
        "returns": "Returns Palette. Invalid initial colors throw. srgb rejects out-of-gamut candidates atomically with reason domain; css delegates mapping to the browser.",
        "example": "const palette=createPalette({colors:{brand:{lightness:.65,chroma:.08,hue:30}}});"
      },
      {
        "name": "sum",
        "signature": "sum(values)",
        "description": "Sum affine expressions and numbers without a separate expression syntax.",
        "arguments": "Array of expressions from one owner and finite numbers. Empty array yields constant zero.",
        "returns": "Returns an Expression; mixed owners and excessive magnitude throw.",
        "example": "equal(sum([a.width,b.width,24]),layout.container.width);"
      },
      {
        "name": "model.variable",
        "signature": "model.variable(path)",
        "description": "Get a stable model-owned reference. Layout geometry and palette channels use the same references as their facades.",
        "arguments": "Exact dot-separated path; no selector lookup. Layout supports container.width and derived edges.",
        "returns": "Expression; unknown path throws. Foreign references are rejected.",
        "example": "layout.variable(\"photo.right\") === layout.object(\"photo\").right;\nmodel.variable(\"spacing.large\");"
      },
      {
        "name": "model.value",
        "signature": "model.value(target)",
        "description": "Evaluate a numeric expression against accepted values. Does not solve or mutate.",
        "arguments": "Expression, number, or exact variable path string.",
        "returns": "Finite number; foreign or stale references throw.",
        "example": "model.value(model.variable(\"spacing.large\").minus(4));"
      },
      {
        "name": "palette.color",
        "signature": "palette.color(target)",
        "description": "Get stable lightness, chroma, hue, and alpha references for a registered color.",
        "arguments": "Name, original registered color object, or this palette\u2019s color facade.",
        "returns": "ColorReference; unknown or foreign target throws.",
        "example": "const brand=palette.color(\"brand\");\npalette.add(equal(palette.color(\"accent\").hue,brand.hue.plus(180)));"
      },
      {
        "name": "palette.css",
        "signature": "palette.css(target)",
        "description": "Serialize accepted channels to an OKLCH CSS string. Wrap hue only in output.",
        "arguments": "Registered color target, as for palette.color.",
        "returns": "CSS string; does not mutate the DOM or verify contrast.",
        "example": "element.style.background=palette.css(\"brand\");"
      },
      {
        "name": "model.edit",
        "signature": "model.edit(target, value) / model.edit(target, patch)",
        "description": "Suggest scalar values or atomically patch a layout object or palette color. Required constraints can limit requested values.",
        "arguments": "Owned scalar expression/path plus a number; layout object plus {x,y,width,height}; palette color name, original or facade plus {lightness,chroma,hue,alpha}. Patches are nonempty and numeric.",
        "returns": "Result with an outcome (applied, adjusted or unchanged), accepted values and edits listing each requested value beside the accepted one, or a rejection with a stable reason, a coarse category and a message. Palette domain rejection is not a proof of infeasibility.",
        "example": "model.edit(\"spacing.small\",12);"
      },
      {
        "name": "model.add / remove / replace",
        "signature": "model.add(...rules); model.remove(handle); model.replace(handle, ...rules)",
        "description": "The same atomic grouped-rule operations as layout.add/remove/replace, for scalars and palettes.",
        "arguments": "Rules from this model; handle or rule ID for removal/replacement. Up to 64 groups. Rules and nested arrays of rules may be mixed in the same call. Flattened limit: 64 groups; nesting limit: 32. Empty-only, cyclic, oversized or invalid input is rejected atomically.",
        "returns": "Add and replace return a new handle on success. Removal returns a result. Mutations solve synchronously. Rejection preserves values and history; invalid descriptors throw before mutation. Required rules precede strong, medium, weak preferences, then stays.",
        "example": "const added=model.add(share([model.variable(\"a\"),model.variable(\"b\")]));\nif(added.ok) model.remove(added.handle);"
      },
      {
        "name": "model.beginEdit / undo / redo",
        "signature": "model.beginEdit(target); model.undo({ where }?); model.redo({ where }?)",
        "description": "Scalar and palette edits support the same gesture and history lifecycle as layout.",
        "arguments": "Scalar targets accept update(number). Palette color targets accept update(channelPatch). commit records one operation; cancel restores. Concurrent mutations and closed gestures throw.",
        "returns": "Gesture or mutation result. Concurrent mutations and closed gestures throw. Accepted values, snapshot, canUndo and canRedo are read-only getters returning detached data where applicable.",
        "example": "const drag=model.beginEdit(\"spacing.small\");\ndrag.update(12);drag.commit();model.undo();"
      }
    ]
  },
  {
    "title": "Optional recipes",
    "scope": "@johnhenry/constrain/recipes",
    "items": [
      {
        "name": "equalWidth",
        "signature": "equalWidth(items, options?)",
        "description": "Require equal width expressions by composing share. No solve occurs until added to a model.",
        "arguments": "Array of 2\u201316 owned property references exposed through object facades. Optional {name,strength,weight}, exactly as for share.",
        "returns": "One Rule.",
        "example": "layout.add(equalWidth([photo,caption], {strength:\"strong\"}));"
      },
      {
        "name": "equalHeight",
        "signature": "equalHeight(items, options?)",
        "description": "Require equal height expressions by composing share. No solve occurs until added to a model.",
        "arguments": "Array of 2\u201316 owned property references exposed through object facades. Optional {name,strength,weight}, exactly as for share.",
        "returns": "One Rule.",
        "example": "layout.add(equalHeight([photo,caption], {strength:\"strong\"}));"
      },
      {
        "name": "alignLeft",
        "signature": "alignLeft(items, options?)",
        "description": "Require equal left expressions by composing share. No solve occurs until added to a model.",
        "arguments": "Array of 2\u201316 owned property references exposed through object facades. Optional {name,strength,weight}, exactly as for share.",
        "returns": "One Rule.",
        "example": "layout.add(alignLeft([photo,caption], {strength:\"strong\"}));"
      },
      {
        "name": "alignRight",
        "signature": "alignRight(items, options?)",
        "description": "Require equal right expressions by composing share. No solve occurs until added to a model.",
        "arguments": "Array of 2\u201316 owned property references exposed through object facades. Optional {name,strength,weight}, exactly as for share.",
        "returns": "One Rule.",
        "example": "layout.add(alignRight([photo,caption], {strength:\"strong\"}));"
      },
      {
        "name": "alignTop",
        "signature": "alignTop(items, options?)",
        "description": "Require equal top expressions by composing share. No solve occurs until added to a model.",
        "arguments": "Array of 2\u201316 owned property references exposed through object facades. Optional {name,strength,weight}, exactly as for share.",
        "returns": "One Rule.",
        "example": "layout.add(alignTop([photo,caption], {strength:\"strong\"}));"
      },
      {
        "name": "alignBottom",
        "signature": "alignBottom(items, options?)",
        "description": "Require equal bottom expressions by composing share. No solve occurs until added to a model.",
        "arguments": "Array of 2\u201316 owned property references exposed through object facades. Optional {name,strength,weight}, exactly as for share.",
        "returns": "One Rule.",
        "example": "layout.add(alignBottom([photo,caption], {strength:\"strong\"}));"
      },
      {
        "name": "alignCenterX",
        "signature": "alignCenterX(items, options?)",
        "description": "Require equal centerX expressions by composing share. No solve occurs until added to a model.",
        "arguments": "Array of 2\u201316 owned property references exposed through object facades. Optional {name,strength,weight}, exactly as for share.",
        "returns": "One Rule.",
        "example": "layout.add(alignCenterX([photo,caption], {strength:\"strong\"}));"
      },
      {
        "name": "alignCenterY",
        "signature": "alignCenterY(items, options?)",
        "description": "Require equal centerY expressions by composing share. No solve occurs until added to a model.",
        "arguments": "Array of 2\u201316 owned property references exposed through object facades. Optional {name,strength,weight}, exactly as for share.",
        "returns": "One Rule.",
        "example": "layout.add(alignCenterY([photo,caption], {strength:\"strong\"}));"
      },
      {
        "name": "rightOf",
        "signature": "rightOf(item, anchor, { gap = 0, strength = \"required\", weight = 1, name? } = {})",
        "description": "Require item.left = anchor.right + gap. This is a coupled equality, not a one-way assignment.",
        "arguments": "Owned references, then an options object. gap is a finite number or same-model expression; negative gaps permit overlap. strength and weight match equal. The other axis is unconstrained.",
        "returns": "One Rule; invalid options or mixed-owner expressions throw.",
        "example": "layout.add(rightOf(caption,photo,{gap:24,strength:\"strong\"}));"
      },
      {
        "name": "leftOf",
        "signature": "leftOf(item, anchor, { gap = 0, strength = \"required\", weight = 1, name? } = {})",
        "description": "Require item.right = anchor.left \u2212 gap. This is a coupled equality, not a one-way assignment.",
        "arguments": "Owned references, then an options object. gap is a finite number or same-model expression; negative gaps permit overlap. strength and weight match equal. The other axis is unconstrained.",
        "returns": "One Rule; invalid options or mixed-owner expressions throw.",
        "example": "layout.add(leftOf(caption,photo,{gap:24,strength:\"strong\"}));"
      },
      {
        "name": "above",
        "signature": "above(item, anchor, { gap = 0, strength = \"required\", weight = 1, name? } = {})",
        "description": "Require item.bottom = anchor.top \u2212 gap. This is a coupled equality, not a one-way assignment.",
        "arguments": "Owned references, then an options object. gap is a finite number or same-model expression; negative gaps permit overlap. strength and weight match equal. The other axis is unconstrained.",
        "returns": "One Rule; invalid options or mixed-owner expressions throw.",
        "example": "layout.add(above(caption,photo,{gap:24,strength:\"strong\"}));"
      },
      {
        "name": "below",
        "signature": "below(item, anchor, { gap = 0, strength = \"required\", weight = 1, name? } = {})",
        "description": "Require item.top = anchor.bottom + gap. This is a coupled equality, not a one-way assignment.",
        "arguments": "Owned references, then an options object. gap is a finite number or same-model expression; negative gaps permit overlap. strength and weight match equal. The other axis is unconstrained.",
        "returns": "One Rule; invalid options or mixed-owner expressions throw.",
        "example": "layout.add(below(caption,photo,{gap:24,strength:\"strong\"}));"
      },
      {
        "name": "equalSize",
        "signature": "equalSize(items, options?)",
        "description": "Share width and height separately for 2\u201316 objects.",
        "arguments": "Array of 2\u201316 owned property references exposed through object facades. Optional {name,strength,weight}, exactly as for share.",
        "returns": "Two Rules, accepted directly as a group by add or replace.",
        "example": "layout.add(equalSize([photo,caption], {strength:\"strong\"}));"
      },
      {
        "name": "centerOn",
        "signature": "centerOn(item, anchor, options?)",
        "description": "Share both center coordinates. Does not constrain dimensions or containment.",
        "arguments": "Two object facades and optional {name,strength,weight}. Both center equations use these preferences.",
        "returns": "Two Rules. Pass directly to add or replace for one atomic operation and handle.",
        "example": "layout.add(centerOn(photo,layout.container));"
      },
      {
        "name": "complementary",
        "signature": "complementary(accent, base, options?)",
        "description": "Require accent.hue = base.hue + 180 using equal. Hues remain unwrapped OKLCH coordinates; this is not a contrast or harmony guarantee.",
        "arguments": "Color references from one palette and optional {name,strength,weight}. Lightness, chroma and alpha are unconstrained.",
        "returns": "One Rule. The palette gamut policy applies to candidate values.",
        "example": "palette.add(complementary(accent,brand,{strength:\"weak\"}));"
      },
      {
        "name": "align",
        "signature": "align(items, edge, options?)",
        "description": "Share one edge or center across a group. The parameterized form of alignLeft, alignRight, alignTop, alignBottom, alignCenterX and alignCenterY.",
        "arguments": "An array of 2\u201316 owned object references, an edge of left, right, top, bottom, centerX or centerY, and optional {name,strength,weight}.",
        "returns": "One Rule that is a share of the chosen edge. Invalid edge or options throw.",
        "example": "layout.add(align([photo,caption,sidebar],\"top\"));"
      },
      {
        "name": "matchSize",
        "signature": "matchSize(items, { dimension = \"both\", strength, weight, name } = {})",
        "description": "Share width, height or both across a group.",
        "arguments": "An array of 2\u201316 owned object references. dimension is width, height or both.",
        "returns": "An array of one or two Rules (share of width, share of height), accepted directly by add or replace.",
        "example": "layout.add(matchSize([photo,caption],{dimension:\"width\"}));"
      },
      {
        "name": "adjacent",
        "signature": "adjacent(item, anchor, side, { gap = 0, align, strength, weight, name } = {})",
        "description": "Place an item beside an anchor on one side, with an optional gap and cross-axis alignment.",
        "arguments": "Two owned object references, a side of right, left, above or below, then options. gap is a finite number or same-model expression; negative gaps overlap. align is start, center or end on the other axis and adds one more rule.",
        "returns": "An array of one rule (the same one rightOf, leftOf, above or below makes) or two with align. Equalities: either object can move.",
        "example": "layout.add(adjacent(caption,photo,\"right\",{gap:24,align:\"center\"}));"
      },
      {
        "name": "inside",
        "signature": "inside(item, container, { inset = 0, shrink = false, strength, weight, name } = {})",
        "description": "Keep an item within a container, optionally inset from each side. Containment as four inequalities, not a clamp.",
        "arguments": "Two owned object references (layout.container works). inset is a number or expression for every side, or Insets {top,right,bottom,left} naming all four. A negative inset lets the item bleed outside. shrink: true opts in to shrinking the item to fit.",
        "returns": "An array of four Rules: item.left \u2265 container.left + inset.left, item.right \u2264 container.right \u2212 inset.right, and likewise top and bottom. An item that does not fit at its current size makes a required add infeasible (reason infeasible, nothing changes); it is never shrunk unless shrink is true, which lets the solver shrink it. The check uses current values when the rule is added or replaced; a later container resize can still shrink the item.",
        "example": "layout.add(inside(photo,layout.container,{inset:{top:8,right:8,bottom:8,left:8}}));"
      },
      {
        "name": "centerIn",
        "signature": "centerIn(item, container, { axis = \"both\", strength, weight, name } = {})",
        "description": "Center an item in a container on one or both axes. The parameterized form of centerOn.",
        "arguments": "Two owned object references and an axis of x, y or both. Does not constrain size or containment.",
        "returns": "An array of one or two Rules (share of centerX, share of centerY).",
        "example": "layout.add(centerIn(photo,layout.container,{axis:\"x\"}));"
      },
      {
        "name": "aspectRatio",
        "signature": "aspectRatio(item, ratio, options?)",
        "description": "Tie width to height: width = ratio \u00d7 height. Editing either dimension moves the other.",
        "arguments": "An owned object reference and a positive finite number, the width-to-height ratio. The ratio is a constant, which keeps the rule affine; an expression ratio would be nonlinear and is not accepted.",
        "returns": "One Rule (equal). Combine with fixed sizes and it can be infeasible; use a soft strength to let it yield.",
        "example": "layout.add(aspectRatio(photo,16/9));"
      },
      {
        "name": "span",
        "signature": "span(item, members, { order, axis, inset = 0, strength, weight, name })",
        "description": "Size an item to span a group of members. It never assumes which member holds the extreme: order is required, and a fixed order needs an explicit axis.",
        "arguments": "An owned object reference, 2\u201316 distinct members and options. axis is x or y; fixed needs one of them, extrema defaults to both. order \"fixed\": members are listed along the axis, the item runs from the first member\u2019s start to the last member\u2019s end, and ordering rules keep each member\u2019s start and end at or after the previous one (all affine). Members that are not already in the listed order are refused (reason infeasible, nothing changes). Dragging a member past its neighbor pushes the neighbor. The span equalities and the ordering rules use the strength you pass; the frame (item) and the members are all solved together, so a preference strength lets the span yield to edits while a required one holds. order \"extrema\": uses min and max, which need a scalar model created with solver: nonlinear() and members with left, right, top and bottom values (a layout cannot); the local solver may report unresolved, so start from consistent values. inset pads outward.",
        "returns": "An array of Rules: per axis two spanning equalities plus, for fixed order, two ordering inequalities per adjacent pair (2 + 2 \u00d7 (members \u2212 1) per axis, so at most 32 for 16 members). Omitting or misspelling order, or omitting axis for a fixed order, throws.",
        "example": "layout.add(span(group,[first,middle,last],{order:\"fixed\",axis:\"x\",inset:8}));"
      }
    ]
  },
  {
    "title": "State, history and diagnostics",
    "scope": "@johnhenry/constrain",
    "items": [
      {
        "name": "model.history",
        "signature": "model.history",
        "description": "Read the undo and redo steps as immutable metadata, newest step first on the undo side and next step first on the redo side. Reading changes nothing.",
        "arguments": "Getter. Each step is frozen: { kind, label, paths, rules, categories }. kind is the mutation name, or transaction or gesture. label is the transaction name or null. paths are the values that moved plus the edit targets, sorted. rules are rule IDs added, removed, replaced, enabled or disabled. categories are edit, rule, object and reset.",
        "returns": "{ undo, redo }, two arrays of steps. Empty when history is false or nothing is recorded. Steps survive undo and redo with their metadata.",
        "example": "const [next] = model.history.undo;\nconsole.log(next.kind, next.paths);"
      },
      {
        "name": "model.canUndoWhere / canRedoWhere",
        "signature": "model.canUndoWhere(where); model.canRedoWhere(where)",
        "description": "Ask whether an undo or redo step matching a filter exists, without moving anything.",
        "arguments": "where is a predicate over a step or a matcher { label, kind, path, category, rule }; every key given must match. Anything else throws TypeError.",
        "returns": "A boolean. Matches what undo({ where }) and redo({ where }) would take.",
        "example": "if (model.canUndoWhere({ path: \"duration\" })) model.undo({ where: { path: \"duration\" } });"
      },
      {
        "name": "model.dirty / markSaved",
        "signature": "model.dirty; model.markSaved()",
        "description": "Compare the accepted state and rules with a save point instead of counting history steps.",
        "arguments": "dirty is a getter. markSaved takes no arguments and records the current state as the save point. The model starts with its construction state as the save point. Works with history: false.",
        "returns": "dirty is true when values or rules differ (within 1e-9) from the save point, so undoing back to it is clean. markSaved returns nothing. Neither affects history.",
        "example": "model.markSaved();\nmodel.edit(\"duration\", 12);\nmodel.dirty; // true"
      },
      {
        "name": "model.subscribe",
        "signature": "model.subscribe([target,] listener, { schedule }?)",
        "description": "After a committed value change, call the listener synchronously, or with schedule once per task with the latest value. Render initial state yourself. Deleted targets produce undefined.",
        "arguments": "Optional expression or path, a listener, and an optional trailing { schedule } object. The listener receives the new value and the previously delivered one. schedule is a function that takes a task and runs it now or later. Only schedule is accepted; anything else throws.",
        "returns": "An unsubscribe function. With a schedule it also has flush(), cancel(), pending and closed. Reentrant edits from a scheduled listener are delivered by a later task. flush throws inside simulate, transaction and notifications.",
        "example": "const stop = model.subscribe(model.refs.duration, console.log);\nconst paint = model.subscribe(render, { schedule: createFrameScheduler() });"
      },
      {
        "name": "model.observe",
        "signature": "model.observe([target,] listener, { schedule }?)",
        "description": "Subscribe for a lexical scope. The observer detaches when the scope ends. Takes the same options as subscribe.",
        "arguments": "Optional expression or path, a listener, and an optional trailing { schedule } object.",
        "returns": "A disposable watcher: dispose(), [Symbol.dispose](), flush(), cancel(), pending and closed. A disposed watcher gets no pending callback.",
        "example": "using observer = model.observe(console.log);\nconst frame = model.observe(render, { schedule: createFrameScheduler() });"
      },
      {
        "name": "model.transaction",
        "signature": "model.transaction(fn, { name, context, diagnose } = {})",
        "description": "Solve mutations in order. A rejected mutation rolls back the group. Exceptions roll back and propagate.",
        "arguments": "Synchronous callback receiving the model. No nesting, gestures or history navigation. Optional name appears in undoLabel and redoLabel. context: true attaches change, a snapshot diff plus the edit context (requested, adjusted and affected paths, contributing rules and replace calls). diagnose: true attaches a conflict explanation to an infeasible rejection and costs up to one solve per rule. Both are off by default.",
        "returns": "One result and at most one undo step. The outcome is applied, adjusted (some edit was moved by the solver) or unchanged, with every edit target in edits. A rejection has outcome rejected, a stable reason (plus category and message) and no change. When several steps edit one path, the outcome and change.context.adjusted judge only the last edit of that path.",
        "example": "model.transaction(m => { m.edit(\"x\", 2); m.edit(\"y\", 5); });"
      },
      {
        "name": "model.simulate",
        "signature": "model.simulate(fn, { context, diagnose } = {})",
        "description": "Run the callback that transaction accepts, then always roll back. Values, rules, handles, history, diagnostics and notifications are never committed, including on rejection or throw. External side effects still occur.",
        "arguments": "Synchronous callback receiving the model. Nesting, async functions, promise returns, gestures and history navigation throw TypeError or Error. The model argument stops working once simulate returns. Accepts the same context and diagnose options as transaction; a name is ignored.",
        "returns": "The candidate result or failure transaction would return from the same state, including outcome, edits and the optional change. Exceptions propagate.",
        "example": "const trial = model.simulate(m => m.edit(\"x\", 2), { context: true });\nif (trial.ok) console.log(trial.change.context.affected);"
      },
      {
        "name": "model.explain",
        "signature": "model.explain(target)",
        "description": "Replay the latest accepted edit without each enabled rule and without each built-in limit. Only those that individually move the accepted value closer to the request are listed. Joint causes may be absent.",
        "arguments": "Expression or path.",
        "returns": "Requested number or null, accepted number, limitedBy (rule names or IDs) and limits (stable references to rules and built-in limits).",
        "example": "model.add(atMost(model.refs.x, 10, { name: \"Cap\" })); model.edit(\"x\", 11); model.explain(\"x\");"
      },
      {
        "name": "model.explainConflict",
        "signature": "model.explainConflict()",
        "description": "Explain the latest rejected mutation when it was an affine infeasibility. Runs a deletion filter over the required rules, so the reported set is irreducible: removing any listed rule leaves a feasible remainder. It is not the smallest possible set, not the only one, and soft preferences are never listed. Built-in limits are named when relaxing one of them alone resolves the conflict.",
        "arguments": "None. Opt-in: nothing is computed until you call it, or pass diagnose: true to simulate or transaction. Costs up to one solve per required rule, so keep it out of pointer loops.",
        "returns": "{kind,minimal,rules,bounds,edits} with stable rule IDs, names when given, and edit targets for context, or null when the latest mutation was accepted, malformed or a domain or unresolved failure, after an undo, redo, reset or rejected transaction, or when the rule set contains a nonlinear expression. The rules are an irreducible set, not the smallest or the only one. Accepted state and history are untouched.",
        "example": "const attempt = layout.add(atLeast(a.width, 300, { name: \"A minimum\" }));\nif (attempt.reason === \"infeasible\") console.log(layout.explainConflict().rules.map(r => r.name ?? r.id));"
      },
      {
        "name": "model.disable",
        "signature": "model.disable(handle)",
        "description": "Suspend a group without removing its ID. Suspended rules survive snapshots.",
        "arguments": "Handle or rule ID.",
        "returns": "Mutation result.",
        "example": "model.disable(handle);"
      },
      {
        "name": "model.enable",
        "signature": "model.enable(handle)",
        "description": "Reinstate a suspended rule if feasible. A conflict keeps it suspended.",
        "arguments": "Handle or rule ID.",
        "returns": "Mutation result.",
        "example": "model.enable(handle);"
      },
      {
        "name": "model.clone",
        "signature": "model.clone()",
        "description": "Start an independent model with the same committed values and rules. Obtain fresh refs from the copy.",
        "arguments": "None.",
        "returns": "New instance with empty history.",
        "example": "const copy = model.clone();"
      },
      {
        "name": "model.reset",
        "signature": "model.reset()",
        "description": "Restore the construction state, including rules present when imported. Reset can be undone.",
        "arguments": "None.",
        "returns": "Mutation result.",
        "example": "model.reset();"
      },
      {
        "name": "createModel.from",
        "signature": "createModel.from(snapshot, { solver } = {})",
        "description": "Restore validated values and rules. Invalid snapshots throw; restoreSnapshot validates, migrates and restores without throwing.",
        "arguments": "Matching factory snapshot including version and rules. Supply nonlinear() again for a nonlinear snapshot.",
        "returns": "New model with fresh references and empty history.",
        "example": "const copy = createModel.from(saved);"
      },
      {
        "name": "createLayout.from",
        "signature": "createLayout.from(snapshot)",
        "description": "Restore validated values and rules. Invalid snapshots throw; restoreSnapshot validates, migrates and restores without throwing.",
        "arguments": "Matching factory snapshot including version and rules.",
        "returns": "New model with fresh references and empty history.",
        "example": "const copy = createLayout.from(saved);"
      },
      {
        "name": "createPalette.from",
        "signature": "createPalette.from(snapshot)",
        "description": "Restore validated values and rules. Invalid snapshots throw; restoreSnapshot validates, migrates and restores without throwing.",
        "arguments": "Matching factory snapshot including version and rules.",
        "returns": "New model with fresh references and empty history.",
        "example": "const copy = createPalette.from(saved);"
      },
      {
        "name": "createFrameScheduler",
        "signature": "createFrameScheduler(requestFrame?, cancelFrame?)",
        "description": "A scheduler for subscribe and observe that runs every distinct queued task once on the next animation frame. It reads no DOM; outside a browser it uses a 16 ms timer.",
        "arguments": "Optional functions that request and cancel a frame, for tests or another loop. Defaults to requestAnimationFrame and cancelAnimationFrame, else setTimeout and clearTimeout.",
        "returns": "A function that takes a task, with cancel() (drop queued tasks and the frame) and flush() (run them now). The same task queued twice in a frame runs once. Unlike a scheduler that keeps only the newest task, several watchers can share one.",
        "example": "const frame = createFrameScheduler();\nmodel.subscribe(model.refs.width, draw, { schedule: frame });"
      }
    ]
  },
  {
    "title": "Property references",
    "scope": "layout.object(target) and layout.container",
    "items": [
      {
        "name": "layout.object",
        "signature": "layout.object(target)",
        "description": "Get a stable property-reference facade for a registered object. The same original object or name identifies the same member.",
        "arguments": "A registered name, exact original object, or existing ObjectReference. Copies of originals and references from another layout are invalid.",
        "returns": "Returns x, y, width, height, left, top, right, bottom, centerX, centerY expressions. Unknown, foreign, or stale targets throw.",
        "example": "const photo = layout.object(\"photo\");\nconst caption = layout.object(originalCaption);"
      },
      {
        "name": "layout.container",
        "signature": "layout.container",
        "description": "Reference the canvas in equations or distribution totals.",
        "arguments": "Read-only ObjectReference. Its x/y are fixed at zero; dimensions follow layout.resize.",
        "returns": "Derived edges and centers are supported. Editing a container expression is only a preference and cannot override its fixed bounds; use resize.",
        "example": "layout.add(share([photo.centerX, layout.container.centerX]));"
      }
    ]
  },
  {
    "title": "Model mutations, history, and state",
    "scope": "Returned by createLayout",
    "items": [
      {
        "name": "layout.add",
        "signature": "layout.add(...rules)",
        "description": "Add descriptors in one transaction. Each descriptor is a removable group, even when it expands into several equations.",
        "arguments": "One or more descriptors. Maximum 64 groups and 2048 expanded constraints. Success adds handle:{ids}. Rules and nested arrays of rules may be mixed in the same call. Flattened limit: 64 groups; nesting limit: 32. Empty-only, cyclic, oversized or invalid input is rejected atomically.",
        "returns": "Returns {ok:true,outcome,values,edits} or {ok:false,outcome:\"rejected\",reason,category:\"invalid\"|\"missing\"|\"conflict\",message,values}. Outcome is applied, adjusted or unchanged. Failure preserves accepted state. Ordinary mutations throw while a gesture is open.",
        "example": "const added = layout.add(share([a.width,b.width]));"
      },
      {
        "name": "layout.remove",
        "signature": "layout.remove(handle)",
        "description": "Remove a complete group or every group in a handle.",
        "arguments": "A successful add/replace handle or a snapshot.rules ID. Unknown IDs are invalid.",
        "returns": "Returns {ok:true,outcome,values,edits} or {ok:false,outcome:\"rejected\",reason,category:\"invalid\"|\"missing\"|\"conflict\",message,values}. Outcome is applied, adjusted or unchanged. Failure preserves accepted state. Ordinary mutations throw while a gesture is open.",
        "example": "layout.remove(added.handle);"
      },
      {
        "name": "layout.replace",
        "signature": "layout.replace(handle, ...rules)",
        "description": "Replace old groups with new descriptors atomically. Use this to change a budget without temporarily dropping its constraints.",
        "arguments": "Existing handle or ID and one or more replacements. Success returns a new handle; keep it for later operations. Rules and nested arrays of rules may be mixed in the same call. Flattened limit: 64 groups; nesting limit: 32. Empty-only, cyclic, oversized or invalid input is rejected atomically.",
        "returns": "Returns {ok:true,outcome,values,edits} or {ok:false,outcome:\"rejected\",reason,category:\"invalid\"|\"missing\"|\"conflict\",message,values}. Outcome is applied, adjusted or unchanged. Failure preserves accepted state. Ordinary mutations throw while a gesture is open.",
        "example": "const changed = layout.replace(added.handle, distribute([a.width,b.width], {total:500}));"
      },
      {
        "name": "layout.edit",
        "signature": "layout.edit(target, patch, intent?) / layout.edit(target, value, intent?)",
        "description": "Request an edit as a strong preference while preserving required rules. Explicit strong rules can compete with it; numerical output may be limited.",
        "arguments": "A name/original object/ObjectReference plus a patch containing x/y/width/height; mixed size/position patches are allowed. Or a same-layout expression and scalar, including derived edges. Optional intent: preserve (left, right, top, bottom, centerX, centerY, width, height), aspect (true or a width-to-height ratio) and axis (x or y) for this edit only. Precedence: required rules, then the edit targets and strong rules, then intent, then medium and weak rules, then stays. Intent needs a target that belongs to one object. Scalar models and palettes take no intent and reject one with invalid-input.",
        "returns": "Returns {ok:true,outcome,values,edits,intent?,ignored?} or {ok:false,outcome:\"rejected\",reason,category:\"invalid\"|\"missing\"|\"conflict\",message,values}. Outcome is applied, adjusted or unchanged. With axis, keys on the other axis are dropped, never edited, and listed in ignored as {path,requested}. Failure preserves accepted state. Ordinary mutations throw while a gesture is open.",
        "example": "layout.edit(photo.right, 600);\nlayout.edit(photo, {x:80,width:180});\n// Drag the left edge and keep the right edge where it is.\nlayout.edit(photo, {x:60}, {preserve:'right'});"
      },
      {
        "name": "layout.resize",
        "signature": "layout.resize({ width?, height? })",
        "description": "Change fixed canvas dimensions and re-solve the model, including container-relative rules.",
        "arguments": "At least one dimension, positive and \u226410000. Required minimums and relationships may make the request impossible.",
        "returns": "Returns {ok:true,outcome,values,edits} or {ok:false,outcome:\"rejected\",reason,category:\"invalid\"|\"missing\"|\"conflict\",message,values}. Outcome is applied, adjusted or unchanged. Failure preserves accepted state. Ordinary mutations throw while a gesture is open.",
        "example": "layout.resize({width:900});"
      },
      {
        "name": "layout.addObject",
        "signature": "layout.addObject(name, rect)",
        "description": "Register a new original object and append it to the model.",
        "arguments": "A unique valid name and unregistered {x,y,width,height} object. Up to 16 objects.",
        "returns": "Returns {ok:true,outcome,values,edits} or {ok:false,outcome:\"rejected\",reason,category:\"invalid\"|\"missing\"|\"conflict\",message,values}. Outcome is applied, adjusted or unchanged. Failure preserves accepted state. Ordinary mutations throw while a gesture is open.",
        "example": "layout.addObject(\"badge\", {x:400,y:30,width:80,height:60});"
      },
      {
        "name": "layout.deleteObject",
        "signature": "layout.deleteObject(target)",
        "description": "Remove a member and every group referencing it. A distribution group is removed whole, not silently rebalanced.",
        "arguments": "Name, original object, or ObjectReference. At least one object must remain. Undo restores the original registration tokens.",
        "returns": "Returns {ok:true,outcome,values,edits} or {ok:false,outcome:\"rejected\",reason,category:\"invalid\"|\"missing\"|\"conflict\",message,values}. Outcome is applied, adjusted or unchanged. Failure preserves accepted state. Ordinary mutations throw while a gesture is open.",
        "example": "layout.deleteObject(\"badge\");"
      },
      {
        "name": "layout.undo",
        "signature": "layout.undo({ where }?)",
        "description": "Restore the previous accepted state and original object identities. With where, go back through the nearest step whose metadata matches and take every step on the way.",
        "arguments": "Optional { where }: a predicate over a step (kind, label, paths, rules, categories) or a matcher with label, kind, path, category and rule. Gestures and transactions are single steps, never split. Up to 100 changing steps are retained unless the model was created with a history setting. No match, empty history or history: false is a successful no-op with outcome unchanged and no notification.",
        "returns": "Returns {ok:true,outcome,values,edits} or {ok:false,outcome:\"rejected\",reason,category:\"invalid\"|\"missing\"|\"conflict\",message,values}. Outcome is applied, adjusted or unchanged. Failure preserves accepted state. Ordinary mutations throw while a gesture is open.",
        "example": "if (layout.canUndo) layout.undo();\nlayout.undo({ where: { path: \"photo.width\" } });"
      },
      {
        "name": "layout.redo",
        "signature": "layout.redo({ where }?)",
        "description": "Restore an undone transaction. With where, go forward through the next matching step and redo the steps before it. New changing edits clear redo history.",
        "arguments": "Optional { where }, as for undo. Empty redo history or no match is a successful no-op.",
        "returns": "Returns {ok:true,outcome,values,edits} or {ok:false,outcome:\"rejected\",reason,category:\"invalid\"|\"missing\"|\"conflict\",message,values}. Outcome is applied, adjusted or unchanged. Failure preserves accepted state. Ordinary mutations throw while a gesture is open.",
        "example": "if (layout.canRedo) layout.redo();\nlayout.redo({ where: step => step.label === \"Resize\" });"
      },
      {
        "name": "layout.beginEdit",
        "signature": "layout.beginEdit(target, intent?)",
        "description": "Group repeated updates into one undoable gesture. Intent options apply to every update and anchors are measured at gesture start.",
        "arguments": "A registered object target or property expression. An unknown/foreign/stale target throws. Only one gesture may be open.",
        "returns": "A target-specific gesture: scalar targets accept update(number); object targets accept update(patch). Commit records one undo entry; cancel restores the original state. Wrong update shapes return invalid. update accepts a per-update intent that replaces the gesture default for that call only.",
        "example": "const gesture = layout.beginEdit(photo.width);\ngesture.update(180); gesture.update(220); gesture.commit();\nconst corner = layout.beginEdit(photo, {preserve:['right','bottom']});\ncorner.update({x:60,y:70}); corner.cancel();"
      },
      {
        "name": "layout.state",
        "signature": "layout.values \u00b7 layout.snapshot \u00b7 layout.canUndo \u00b7 layout.canRedo",
        "description": "Inspect detached numeric geometry, serialized rules, and history flags.",
        "arguments": "Read-only getters. The version-2 snapshot includes bounds, policies, ordered nodes, and grouped affine rules.",
        "returns": "Mutating returned copies changes nothing. Do not treat raw ObjectReferences as transferable data; use snapshots or generated code.",
        "example": "const rect = layout.values.photo;\nconsole.log(layout.snapshot.rules);"
      }
    ]
  },
  {
    "title": "Gesture methods",
    "scope": "Returned by layout.beginEdit",
    "items": [
      {
        "name": "gesture.update",
        "signature": "gesture.update(value) / gesture.update(patch, intent?)",
        "description": "Solve a preview without creating a separate history entry. Failure keeps the last accepted preview.",
        "arguments": "Only valid before commit or cancel. Calls after closure throw.",
        "returns": "Returns a model result with outcome and edits. commit returns applied or unchanged and cancel returns unchanged, both with accepted values.",
        "example": "gesture.update(240);\n// layout object gestures: gesture.update({x:60}, {preserve:'right'});"
      },
      {
        "name": "gesture.commit",
        "signature": "gesture.commit()",
        "description": "Close the gesture, retaining its last accepted preview as one changing transaction.",
        "arguments": "Only valid before commit or cancel. Calls after closure throw.",
        "returns": "Returns a model result. commit and cancel return accepted values.",
        "example": "gesture.commit();"
      },
      {
        "name": "gesture.cancel",
        "signature": "gesture.cancel()",
        "description": "Close the gesture and restore the state at its start without adding history.",
        "arguments": "Only valid before commit or cancel. Calls after closure throw.",
        "returns": "Returns a model result. commit and cancel return accepted values.",
        "example": "gesture.cancel();"
      }
    ]
  },
  {
    "title": "Collections and relationships",
    "scope": "@johnhenry/constrain",
    "items": [
      {
        "name": "expression.negated",
        "signature": "expression.negated()",
        "description": "Reverse the sign without changing the original.",
        "arguments": "None.",
        "returns": "Expression.",
        "example": "offset.negated()"
      },
      {
        "name": "select",
        "signature": "select(items, path)",
        "description": "Read one own property from every item. Missing segments throw.",
        "arguments": "Nonempty list and dot-separated path.",
        "returns": "Array in original order.",
        "example": "select(items, 'style.opacity')"
      },
      {
        "name": "average",
        "signature": "average(values)",
        "description": "Compute the arithmetic mean.",
        "arguments": "Nonempty list of numbers or expressions.",
        "returns": "Expression.",
        "example": "average([left,right])"
      },
      {
        "name": "weightedSum",
        "signature": "weightedSum(values, weights)",
        "description": "Sum scaled values without normalizing.",
        "arguments": "One finite signed weight per value.",
        "returns": "Expression.",
        "example": "weightedSum([x,y],[2,-1])"
      },
      {
        "name": "weightedAverage",
        "signature": "weightedAverage(values, weights)",
        "description": "Divide a weighted sum by the weight total.",
        "arguments": "Nonnegative weights with positive sum.",
        "returns": "Expression.",
        "example": "weightedAverage([x,y],[1,3])"
      },
      {
        "name": "lerp",
        "signature": "lerp(a, b, t)",
        "description": "Interpolate from a to b. Values outside 0\u20131 extrapolate.",
        "arguments": "Two operands and a constant fraction.",
        "returns": "Expression.",
        "example": "lerp(start,end,0.75)"
      },
      {
        "name": "product",
        "signature": "product(values)",
        "description": "Multiply all factors. Multiple variable factors require nonlinear().",
        "arguments": "Nonempty array of constants or owned expressions.",
        "returns": "Expression.",
        "example": "product([width,2,3])"
      },
      {
        "name": "between",
        "signature": "between(value, lo, hi, options?)",
        "description": "Apply inclusive lower and upper bounds.",
        "arguments": "Three operands and optional rule preferences.",
        "returns": "Pair of inequalities.",
        "example": "between(volume,0,100)"
      },
      {
        "name": "within",
        "signature": "within(a, b, tolerance, options?)",
        "description": "Keep the absolute difference within tolerance.",
        "arguments": "Two operands and a nonnegative constant tolerance.",
        "returns": "Pair of inequalities.",
        "example": "within(start,cue,0.2)"
      },
      {
        "name": "ordered",
        "signature": "ordered(values, { gap = 0, ...options } = {})",
        "description": "Require successive values to increase by at least gap.",
        "arguments": "At least two values and a nonnegative minimum gap.",
        "returns": "Adjacent inequalities.",
        "example": "ordered(markers,{gap:2})"
      },
      {
        "name": "spaced",
        "signature": "spaced(values, gap, options?)",
        "description": "Set every consecutive difference to gap.",
        "arguments": "At least two values and a signed gap expression or number.",
        "returns": "Adjacent equalities.",
        "example": "spaced(markers,10)"
      },
      {
        "name": "evenlySpaced",
        "signature": "evenlySpaced(values, options?)",
        "description": "Share consecutive differences. Add ordered for minimum separation.",
        "arguments": "3\u201317 values with distinct gap expressions.",
        "returns": "A share descriptor.",
        "example": "evenlySpaced([start,mid,end])"
      },
      {
        "name": "proportional",
        "signature": "proportional(values, ratios, options?)",
        "description": "Maintain relative sizes without fixing a total.",
        "arguments": "At least two values and one positive constant per value.",
        "returns": "Adjacent equalities.",
        "example": "proportional([a,b],[1,3])"
      },
      {
        "name": "total",
        "signature": "total(values, amount, options?)",
        "description": "Require the sum to equal an amount.",
        "arguments": "Nonempty list and target number or expression.",
        "returns": "Equality descriptor.",
        "example": "total(parts,100)"
      },
      {
        "name": "mirror",
        "signature": "mirror(a, b, center, options?)",
        "description": "Place two values symmetrically around a center.",
        "arguments": "Two operands and a numeric or variable center.",
        "returns": "Equality descriptor.",
        "example": "mirror(left,right,center)"
      },
      {
        "name": "prefer",
        "signature": "prefer(rule, ...groups, options?)",
        "description": "Apply preferences to one or more rules and nested groups. Distribution still enforces its total and bounds.",
        "arguments": "Pass rules separately, in arrays or mixed. Put one optional settings object last. Strength defaults to weak. Required is rejected. Name and weight override each rule only when supplied.",
        "returns": "A new descriptor for a single direct rule. A flat array for multiple rules or an array input.",
        "example": "prefer(equal(x, 10), equal(y, 20), { strength: 'medium' })"
      }
    ]
  },
  {
    "title": "Inspection and management",
    "scope": "@johnhenry/constrain",
    "items": [
      {
        "name": "model.variables",
        "signature": "model.variables(paths)",
        "description": "Resolve several property references in order.",
        "arguments": "Array of path strings.",
        "returns": "Expression array.",
        "example": "model.variables(['start','end'])"
      },
      {
        "name": "model.inspect",
        "signature": "model.inspect(target)",
        "description": "Read the value and direct rule diagnostics. Disabled rules have null residuals.",
        "arguments": "Path or owned expression.",
        "returns": "Value and constraints with residual, satisfied and active flags.",
        "example": "model.inspect('duration')"
      },
      {
        "name": "model.rulesFor",
        "signature": "model.rulesFor(target)",
        "description": "Find directly referenced rules, including suspended rules.",
        "arguments": "Path or expression.",
        "returns": "Detached diagnostics array.",
        "example": "model.rulesFor('duration')"
      },
      {
        "name": "model.rules",
        "signature": "model.rules",
        "description": "Read all explicit rule descriptors in order.",
        "arguments": "Getter.",
        "returns": "Detached stored rules.",
        "example": "model.rules.map(r=>r.id)"
      },
      {
        "name": "model.has",
        "signature": "model.has(handle)",
        "description": "Check that every ID is present, including disabled rules.",
        "arguments": "Rule ID or handle.",
        "returns": "Boolean.",
        "example": "model.has(handle)"
      },
      {
        "name": "model.toggle",
        "signature": "model.toggle(handle)",
        "description": "Disable an enabled group or enable a partially or fully suspended group.",
        "arguments": "Rule ID or handle.",
        "returns": "Atomic mutation result.",
        "example": "model.toggle(handle)"
      },
      {
        "name": "model.clear",
        "signature": "model.clear()",
        "description": "Remove all explicit rules in one undo step. Built-in bounds remain.",
        "arguments": "None.",
        "returns": "Mutation result.",
        "example": "model.clear()"
      },
      {
        "name": "model.clearHistory",
        "signature": "model.clearHistory()",
        "description": "Forget undo and redo entries while retaining current state and reset baseline.",
        "arguments": "None. Outside gestures and batches.",
        "returns": "undefined.",
        "example": "model.clearHistory()"
      },
      {
        "name": "model.canReset",
        "signature": "model.canReset",
        "description": "Compare values, rules and policies with creation state.",
        "arguments": "Getter.",
        "returns": "Boolean.",
        "example": "model.canReset"
      },
      {
        "name": "model.undoLabel",
        "signature": "model.undoLabel",
        "description": "Read the next undo action name.",
        "arguments": "Getter.",
        "returns": "String or null when unnamed or unavailable.",
        "example": "model.undoLabel"
      },
      {
        "name": "model.redoLabel",
        "signature": "model.redoLabel",
        "description": "Read the next redo action name.",
        "arguments": "Getter.",
        "returns": "String or null when unnamed or unavailable.",
        "example": "model.redoLabel"
      }
    ]
  },
  {
    "title": "Snapshots, migration and diffs",
    "scope": "@johnhenry/constrain",
    "items": [
      {
        "name": "checkSnapshot",
        "signature": "checkSnapshot(input, { solver? } = {})",
        "description": "Validate untrusted saved data and report whether this library can restore it, without building a model or mutating the input. Migration is dry-run first, so malformed data is caught before and after each step.",
        "arguments": "Any value, usually JSON.parse output. Pass the nonlinear solver when the snapshot was saved with one.",
        "returns": "{ok:true,kind,from,to,migrated,requires} or {ok:false,reason,message,path?}; there is no code field. Reasons: malformed (with the path of the first bad field), unknown-kind, unsupported-version, future-version (never downgraded), missing-solver, solver-mismatch.",
        "example": "const report = checkSnapshot(JSON.parse(text));\nif (!report.ok) console.log(report.reason, report.path);"
      },
      {
        "name": "migrateSnapshot",
        "signature": "migrateSnapshot(input)",
        "description": "Upgrade a saved model to the current format as a pure function. The input is copied first and never changed. Stable rule IDs, disabled flags, strengths, weights, names and solver requirements are kept.",
        "arguments": "Any value. Supported versions: layout 2, scalars 1, palette 1. No older format was ever published, so no migration steps exist yet.",
        "returns": "{ok:true,kind,from,to,migrated,requires,snapshot} with a detached current snapshot, or the same failures as checkSnapshot without solver checks. Running it again on its own output returns an equal snapshot.",
        "example": "const answer = migrateSnapshot(JSON.parse(text));\nif (answer.ok) save(answer.snapshot);"
      },
      {
        "name": "restoreSnapshot",
        "signature": "restoreSnapshot(input, { solver? } = {})",
        "description": "Validate, migrate and restore in one call without throwing on bad data. A snapshot that parses but cannot be solved reports restore-failed. Any model you already hold stays as it was.",
        "arguments": "Any value. Pass the nonlinear solver for a nonlinear scalar snapshot. History, subscriptions, gestures, explain diagnostics and reference identities are never saved.",
        "returns": "{ok:true,kind,from,to,migrated,requires,model} with a fresh model and empty history, or {ok:false,reason,message}.",
        "example": "const answer = restoreSnapshot(JSON.parse(text));\nif (answer.ok && answer.kind === \"layout\") render(answer.model.values);"
      },
      {
        "name": "diffSnapshots",
        "signature": "diffSnapshots(before, after, { tolerance = 1e-9 } = {})",
        "description": "Compare two saved models of one kind without building them. Values, bounds, settings, added, removed and changed rules, and enablement are reported in stable order with detached copies. It never infers who or what asked for a change.",
        "arguments": "Two snapshots; older supported versions are migrated first. Tolerance is a nonnegative number. Absent values are null, never zero.",
        "returns": "{ok:true,diff} where diff has paths, values, bounds, settings and rules, or {ok:false,reason,message} for malformed, future-version or incompatible-kind input. Reverse the operands to get the inverse diff.",
        "example": "const answer = diffSnapshots(before, layout.snapshot);\nif (answer.ok) console.log(answer.diff.paths);"
      }
    ]
  },
  {
    "title": "Pure core",
    "scope": "@johnhenry/constrain/core",
    "items": [
      {
        "name": "createState",
        "signature": "createState(init | snapshot, { solver }?)",
        "description": "Build a plain-JSON state for the pure core from construction options with a kind (layout, scalars or palette) or from any readable snapshot. Never throws on bad data.",
        "arguments": "init takes the options of createLayout, createModel or createPalette plus kind. A snapshot is checked and migrated like restoreSnapshot. solver is required to restore or build a nonlinear model and is recorded in the state only as the snapshot\u2019s solver name.",
        "returns": "{ ok: true, state } where state is { format, version, sequence, snapshot }, or a failure with reason and category. sequence keeps rule IDs from being reused.",
        "example": "const { state } = createState({ kind: \"scalars\", values: { width: 100, height: 50 } });"
      },
      {
        "name": "reduce",
        "signature": "reduce(state, command, { solver, context, diagnose }?)",
        "description": "Apply one command or an atomic batch to a state and return the update result of the instance API plus the next state. Pure: inputs are never changed, no listener runs and nothing is kept between calls, so it also serves as a simulation.",
        "arguments": "Commands are plain data: edit { target, value, options? }, add { rules }, replace { ids, rules }, remove, enable and disable { ids }, and batch { commands, name? }. Rules are portable stored rules without IDs (see portableRules). context and diagnose are the transaction options; a solver for nonlinear states is passed here each call.",
        "returns": "{ ok, outcome, values, edits, ids?, change?, state } on success: state is the next state, or the same object when the outcome is unchanged. A rejection has reason, category, message, values, detail (index of the failing command in a batch), conflict with diagnose, and the original state. A rejected command burns no rule ID. Unreadable states are rejected as malformed.",
        "example": "const next = reduce(state, { type: \"edit\", target: \"width\", value: 120 }).state;"
      },
      {
        "name": "portableRules",
        "signature": "portableRules(state, build, { solver }?)",
        "description": "Turn rules built from live references, recipes included, into portable rules a command can carry. Nothing is installed.",
        "arguments": "build runs once against a scratch model restored from the state and returns a rule or nested groups. The scratch model is discarded.",
        "returns": "{ ok: true, rules } with stored-rule data and no IDs, or a failure.",
        "example": "const { rules } = portableRules(state, m => alignLeft([m.object(\"a\"), m.object(\"b\")]));"
      },
      {
        "name": "readValues",
        "signature": "readValues(state)",
        "description": "Read the accepted values of a state without restoring a model.",
        "arguments": "A state from createState or reduce. Throws TypeError for anything else.",
        "returns": "A detached copy: rectangles by object name, nested numbers or OKLCH colors.",
        "example": "readValues(state).width;"
      },
      {
        "name": "checkCommand",
        "signature": "checkCommand(state, command, { solver }?)",
        "description": "Check a command against a state without applying it. It is reduce run as a simulation on a state you keep, so the two cannot disagree: whatever reduce rejects as invalid input, a missing target or rule or a bad version, checkCommand rejects with the same reason, category and detail. A conflict with the rules is the model's own answer to a well-formed command, not a fault in it, so it comes back ok with needsSimulation true.",
        "arguments": "A state and any value. Rules may carry add-time checks (a recipe attaches them); they are validated and run too. A solver is needed only to read a nonlinear state. The state is not changed and nothing is kept.",
        "returns": "{ ok: true, needsSimulation } or a failure with reason, category, message and detail.path. needsSimulation is true when the model can still refuse or adjust the command (edit, add, replace, enable, batch), or already refused it as a conflict; reduce gives the full answer.",
        "example": "const check = checkCommand(state, { type: \"remove\", ids: [\"r9\"] });\nif (!check.ok) console.log(check.reason);"
      }
    ]
  },
  {
    "title": "Recording and replay",
    "scope": "@johnhenry/constrain/recording",
    "items": [
      {
        "name": "recordEdits",
        "signature": "recordEdits(model, { limit = 1000, attempts = false, source?, timestamps = false, now?, solver?, gestures = \"final\", onRebase?, schedule = queueMicrotask }?)",
        "description": "Record the committed edits of a live model as a portable log that replays on the pure core. Opt-in: a model with no recorder keeps nothing and computes nothing for one. Entries are accepted commands in order; a transaction is one batch entry, a committed gesture one entry, undo and redo entries of whole steps. Add and replace commands carry the rule IDs the live model assigned, so a replay is exact even after simulations burned IDs.",
        "arguments": "A layout, scalar model or palette. limit bounds the entries; older ones fold into the origin, which stays a complete state. Folding runs off the edit path, in slices, through schedule (a function that takes a task; the default is queueMicrotask), so the log can pass the limit until the next task; export() finishes any fold first. attempts also keeps rejected attempts apart from the accepted entries. Nonlinear models need the solver they were made with. The log is rebased (its origin moves to the model as it is) when something a command cannot express happens: resize, addObject, deleteObject, reset, an undo past the start of the log, or edits made while paused. A rebase is never silent: onRebase({ reason, dropped, lostCheckpoints }) is called and the same is kept in notes; a checkpoint at the current position survives, an earlier one is named as lost. If folding cannot replay what the live model did, the log is kept and flagged (diverged) and onRebase is called with diverged: true. A recorder started while a gesture is open waits (waiting) and takes its origin when the gesture ends.",
        "returns": "A recorder with export(), pause(), resume(), stop(), clear(), checkpoint(label), source, active, paused, waiting, size, stats and [Symbol.dispose]. export() returns a detached Recording: plain JSON, safe to store or send.",
        "example": "const recorder = recordEdits(layout);\nlayout.edit(\"photo\", { x: 40 });\nconst log = recorder.export();"
      },
      {
        "name": "replay",
        "signature": "replay(recording, { to?, solver?, diffs = false, attempts = false }?)",
        "description": "Replay a recording on the pure core. Nothing live is touched. History is emulated, so undo, redo and branch invalidation replay as they happened. A failing entry is reported by index and the state and values of the last entry that applied are returned.",
        "arguments": "Any value; it is validated first (format, version, origin state through the snapshot checks, every entry). to stops after that many entries or at a checkpoint label. diffs adds the snapshot diff of each entry. attempts re-runs the recorded rejected attempts and reports any that no longer refuse for the recorded reason.",
        "returns": "{ ok: true, state, values, applied, entries, history: { undo, redo }, findings? } or a failure with detail.index (the entry) and detail.inner (the command inside a batch) plus state and values at the last good entry. A newer recording or origin is refused as future-version and never downgraded.",
        "example": "const played = replay(log, { diffs: true });\nif (!played.ok) console.log(played.detail.index, played.message);"
      },
      {
        "name": "checkRecording",
        "signature": "checkRecording(input, { solver }?)",
        "description": "Validate a recording read from untrusted data without replaying it: format, version, origin state, entry shapes, counts and text lengths. Commands themselves are checked when they are applied.",
        "arguments": "Any value. A recording of a newer version is refused, never downgraded; an origin snapshot of an unsupported version is reported as such.",
        "returns": "{ ok: true, recording, state, version, entries, attempts } with a detached copy, or a failure with reason, category and detail.path.",
        "example": "const checked = checkRecording(JSON.parse(text));\nif (!checked.ok) console.log(checked.reason, checked.detail?.path);"
      },
      {
        "name": "createBugReport",
        "signature": "createBugReport(recording, { title?, notes?, solver? }?)",
        "description": "Package a recording as a shareable fixture: the recording, the final snapshot it must reach and the diff each entry must make, taken by replaying it now. The report carries a redaction warning.",
        "arguments": "A recording. title and notes are short strings. A recording that does not replay cannot be reported: the replay failure is returned.",
        "returns": "{ ok: true, report } where report is plain JSON, or a failure.",
        "example": "const { report } = createBugReport(recorder.export(), { title: \"Left edge drifts\" });"
      },
      {
        "name": "verifyBugReport",
        "signature": "verifyBugReport(report, { solver?, tolerance = 1e-6 }?)",
        "description": "Replay a bug report and compare it with what it expects: the final snapshot and each entry's outcome and diff, which are the intermediate states. Use it as a regression fixture: it passes while the behaviour is unchanged.",
        "arguments": "A report from createBugReport. A newer report version is refused. tolerance is a nonnegative number.",
        "returns": "{ ok: true, matches, differences, replay } where differences lists final, sequence, length, outcome and diff mismatches, or a failure when the check could not run.",
        "example": "const checked = verifyBugReport(JSON.parse(text));\nif (checked.ok && !checked.matches) console.log(checked.differences);"
      },
      {
        "name": "redactRecording",
        "signature": "redactRecording(recording, { solver }?)",
        "description": "Return a copy of a recording without free text: rule names, transaction names, sources, checkpoint labels and attempt messages. Numbers, object and path names and rule shapes stay because a replay needs them. A preset instance's rule name (preset:<id>:<instance>) is an identifier the library made and stays, so a redacted recording still says which preset it came from.",
        "arguments": "A recording, and the solver of a nonlinear recording. Rename sensitive objects before recording; nothing here renames them.",
        "returns": "{ ok: true, recording } with redacted: true, or a failure.",
        "example": "const { recording } = redactRecording(recorder.export());"
      }
    ]
  },
  {
    "title": "Command descriptions and presets",
    "scope": "@johnhenry/constrain/commands",
    "items": [
      {
        "name": "describeCommands",
        "signature": "describeCommands(state, { presets?, solver? }?)",
        "description": "Describe every command a state supports with its title, fields, the choices the state offers (targets with their current values and bounds, rules by label) and whether it is available now, with the reason when it is not. Read from the state without a solver, so it can drive a form, documentation or a command palette without repeating validation. Presets are described too when given.",
        "arguments": "A state. A command with validation 'static' cannot be refused by the rules once it is well formed; one with 'simulation' (edit, add, replace, enable, batch) can still be refused or adjusted by them, and reduce (or checkCommand, which runs it) is the simulation. The fields of add, replace and batch list what a host needs to compose them: the properties a rule can name with the terms each stands for, and the kinds of command a batch can hold. Palette ranges are the model's own (hue wraps, so none is listed). The description holds no UI: no markup, no framework.",
        "returns": "{ ok: true, commands, presets? } or a failure for an unreadable state. Each command has type, title, description, validation, fields and availability (with disabledReason when disabled).",
        "example": "const { commands } = describeCommands(state);\nconst edit = commands.find(command => command.type === \"edit\");"
      },
      {
        "name": "definePreset",
        "signature": "definePreset({ id, title, description?, parameters = [], build })",
        "description": "Define a named, parameterized preset composed from existing recipes. Parameters are numbers (with bounds), choices, targets and text, each with an optional default. build(model, params) returns rules built from the model's own references.",
        "arguments": "id is lowercase letters, digits and dashes. build runs against a scratch model that is discarded; it never installs anything. Definitions are validated and the preset is frozen.",
        "returns": "A frozen preset, for presetCommand and describeCommands.",
        "example": "const row = definePreset({ id: \"row\", title: \"Row\",\n  parameters: [{ name: \"gap\", kind: \"number\", default: 16, min: 0 }],\n  build: (m, { gap }) => rightOf(m.object(\"b\"), m.object(\"a\"), { gap }) });"
      },
      {
        "name": "presetCommand",
        "signature": "presetCommand(state, preset, { mode = \"apply\", instance = preset.id, params?, solver? }?)",
        "description": "Make the command that applies, replaces, resets or removes one instance of a preset. It is an ordinary add, replace or remove: run it with reduce, so it is atomic (a refusal changes nothing and burns no rule ID), recordable and replayable. Rules carry the name preset:<id>:<instance>, which is how an instance is found again.",
        "arguments": "apply adds an instance and is refused as duplicate-id (category conflict) with detail.collision when the instance exists; describeCommands says so beforehand (actions.apply.collision) and offers the next free instance name. replace swaps an existing instance for new parameters; reset replaces it with the defaults; remove deletes its rules. replace, reset and remove on a missing instance are unknown-target. Parameters are validated before anything is built.",
        "returns": "{ ok: true, command, instance, preset, params?, replaces? } or a failure with reason, category, message and detail.path.",
        "example": "const { command } = presetCommand(state, row, { params: { gap: 24 } });\nconst next = reduce(state, command).state;"
      },
      {
        "name": "listPresets",
        "signature": "listPresets(state)",
        "description": "List the preset instances installed in a state, found by the names of their rules.",
        "arguments": "A state. Throws TypeError for anything else.",
        "returns": "An array of { preset, instance, ruleIds, paused }.",
        "example": "listPresets(state).map(item => item.instance);"
      }
    ]
  },
  {
    "title": "Synchronization",
    "scope": "@johnhenry/constrain/sync",
    "items": [
      {
        "name": "hostSync",
        "signature": "hostSync(model, { transport, id?, onProblem?, solver?, maxPeers = 64, welcomeInterval = 100, now? })",
        "description": "Make a model the one writer of a synchronized pair or group. Followers receive its state when they join and every committed change after: commands travel as commands with a digest of the state they reach; undo, redo and anything a command cannot express travel as the resulting state. The host owns undo and never accepts a write from a peer.",
        "arguments": "transport is anything with send(message) and subscribe(listener) returning an unsubscribe function (see fromPort). Messages are validated plain data. Nothing uses a timer: call heartbeat() on your own schedule so a follower notices a lost change. A second host on the channel is reported through onProblem as host-conflict and ignored. A model or solver the host cannot read as a state is a TypeError at the call, before anything is subscribed or sent. A welcome carries the nonce of the follower's hello; the host welcomes at most maxPeers peers, answers a repeated question once and a peer that asks again within welcomeInterval a few times, and answers a newer protocol version with version-mismatch. A host started in the middle of a gesture sends the committed state when the gesture ends.",
        "returns": "A host with id, epoch, seq, peers, stats, heartbeat(), announce(), pause(), resume(), close() and [Symbol.dispose]. close is idempotent, removes the listener this host added and leaves the transport usable.",
        "example": "const host = hostSync(layout, { transport: fromPort(new BroadcastChannel(\"doc\")) });"
      },
      {
        "name": "joinSync",
        "signature": "joinSync({ transport, id?, window = 8, onProblem?, solver? })",
        "description": "Follow a host with a read-only replica held as a State. It joins with a versioned handshake, takes the host's state in one message (late join included), applies changes in order, holds a few out-of-order ones, drops duplicates and stale epochs, and asks for the state again after a gap or a mismatch.",
        "arguments": "The follower has no write API; its state is a plain State. Call resync() after a reconnect. window is how many out-of-order changes are held before a resync is requested. Only a welcome that answers the follower's own outstanding hello is believed, and a message addressed to another peer is dropped before it is copied. When the host says bye, or resync() finds it not live, the next host that welcomes the follower is adopted (a fresh epoch and its full state); retarget(hostId?) moves it on purpose. Ids are names, not credentials: treat every peer on the channel as able to speak for the host (see docs/sync.md).",
        "returns": "A follower with state, values, joined, live, host, epoch, seq, stats, subscribe(listener), resync(), retarget(hostId?), pause(), resume(), close() and [Symbol.dispose].",
        "example": "const view = joinSync({ transport: fromPort(channel) });\nview.subscribe(state => draw(readValues(state)));"
      },
      {
        "name": "fromPort",
        "signature": "fromPort(port, { accept?, start = true }?)",
        "description": "Wrap a MessagePort, BroadcastChannel, Worker or anything with postMessage and addEventListener as a transport. Unsubscribing removes only the listener it added; the port is never closed.",
        "arguments": "accept(event) filters incoming events: check event.origin or event.source there. start calls port.start() when it exists, which a MessagePort needs after addEventListener.",
        "returns": "A transport { send, subscribe }.",
        "example": "const transport = fromPort(new BroadcastChannel(\"doc\"));"
      }
    ]
  },
  {
    "title": "Local nonlinear expressions",
    "scope": "@johnhenry/constrain",
    "items": [
      {
        "name": "expression.squared",
        "signature": "expression.squared()",
        "description": "Multiply the expression by itself.",
        "arguments": "No arguments. Requires nonlinear().",
        "returns": "Expression.",
        "example": "x.squared()"
      },
      {
        "name": "expression.sqrt",
        "signature": "expression.sqrt()",
        "description": "Compute the nonnegative square root. Negative inputs cause domain failure.",
        "arguments": "No arguments. Requires nonlinear().",
        "returns": "Expression.",
        "example": "area.sqrt()"
      },
      {
        "name": "expression.abs",
        "signature": "expression.abs()",
        "description": "Compute absolute magnitude using the current sign branch.",
        "arguments": "No arguments. Requires nonlinear().",
        "returns": "Expression.",
        "example": "offset.abs()"
      },
      {
        "name": "min",
        "signature": "min(values)",
        "description": "Use the smallest current value. Ties use the first branch.",
        "arguments": "Nonempty operands including a nonlinear model expression.",
        "returns": "Expression.",
        "example": "min([a,b])"
      },
      {
        "name": "max",
        "signature": "max(values)",
        "description": "Use the largest current value. Ties use the first branch.",
        "arguments": "Nonempty operands including a nonlinear model expression.",
        "returns": "Expression.",
        "example": "max([a,b])"
      },
      {
        "name": "clamp",
        "signature": "clamp(x, lo, hi)",
        "description": "Limit a value to an inclusive interval. Reversed bounds cause domain failure.",
        "arguments": "Three operands including a nonlinear model expression.",
        "returns": "Expression.",
        "example": "clamp(volume,0,100)"
      },
      {
        "name": "hypot",
        "signature": "hypot(values)",
        "description": "Compute the Euclidean norm.",
        "arguments": "Nonempty operands including a nonlinear model expression.",
        "returns": "Expression.",
        "example": "hypot([x,y])"
      }
    ]
  },
  {
    "title": "Optional local solver",
    "scope": "@johnhenry/constrain/nonlinear",
    "items": [
      {
        "name": "nonlinear",
        "signature": "nonlinear()",
        "description": "Use up to 40 local linearizations on at most 32 scalar variables. Initial values affect the selected branch. No global optimum guarantee.",
        "arguments": "No arguments. Supply to createModel or createModel.from.",
        "returns": "Solver adapter. Failed searches report unresolved or domain and retain state.",
        "example": "createModel({values:{x:2,y:4},solver:nonlinear()})"
      }
    ]
  },
  {
    "title": "Specialized solver runners",
    "scope": "@johnhenry/constrain/extensions/geometry \u00b7 /diagram \u00b7 /physics",
    "items": [
      {
        "name": "createRunner",
        "signature": "createRunner(workerFactory)",
        "description": "Build a cancellable latest-request-wins adapter for a custom worker. Built-in engine factories use this same lifecycle.",
        "arguments": "A function returning a Worker. The worker receives the model and posts an outcome with a recognized status. Caller validates family-specific payloads before rendering.",
        "returns": "Runner with run, cancel, and dispose. Each request owns a new worker; timeout resolves unknown, cancellation resolves cancelled, malformed responses resolve error. Implements Symbol.dispose for scoped using declarations. Cleanup is synchronous; native syntax support or suitable transpilation is required.",
        "example": "using runner=createRunner(()=>new Worker(new URL(\"./custom.worker.mjs\",import.meta.url),{type:\"module\"}));\nconst result=await runner.run(model,{revision:1,timeoutMs:5000});"
      },
      {
        "name": "createGeometryRunner",
        "signature": "createGeometryRunner()",
        "description": "Create an on-demand worker runner for packing, quadratic, or nonlinear models.",
        "arguments": "No arguments. Model schemas and algorithm limits are explained for each family in Solver lab. Physics accepts record:true for bounded frame capture.",
        "returns": "Returns {run,cancel,dispose}. Creating a runner does not start a worker or solver. Implements Symbol.dispose for scoped using declarations. Cleanup is synchronous; native syntax support or suitable transpilation is required.",
        "example": "using runner = createGeometryRunner();"
      },
      {
        "name": "createDiagramRunner",
        "signature": "createDiagramRunner()",
        "description": "Create an on-demand worker runner for ELK node/edge models.",
        "arguments": "No arguments. Model schemas and algorithm limits are explained for each family in Solver lab. Physics accepts record:true for bounded frame capture.",
        "returns": "Returns {run,cancel,dispose}. Creating a runner does not start a worker or solver. Implements Symbol.dispose for scoped using declarations. Cleanup is synchronous; native syntax support or suitable transpilation is required.",
        "example": "using runner = createDiagramRunner();"
      },
      {
        "name": "createPhysicsRunner",
        "signature": "createPhysicsRunner()",
        "description": "Create an on-demand worker runner for gravity, bodies, steps, and dt models.",
        "arguments": "No arguments. Model schemas and algorithm limits are explained for each family in Solver lab. Physics accepts record:true for bounded frame capture.",
        "returns": "Returns {run,cancel,dispose}. Creating a runner does not start a worker or solver. Implements Symbol.dispose for scoped using declarations. Cleanup is synchronous; native syntax support or suitable transpilation is required.",
        "example": "using runner = createPhysicsRunner();"
      },
      {
        "name": "runner.run",
        "signature": "await runner.run(model, { revision = 0, signal?, timeoutMs = 5000 } = {})",
        "description": "Run a submitted model in a fresh worker. A new request cancels the preceding request on this runner.",
        "arguments": "revision: nonnegative safe integer. signal: optional AbortSignal. timeoutMs: positive, \u226460000. Physics: 1\u20133600 steps, dt \u22641/30, at most 100 bodies.",
        "returns": "Promise of an outcome with status, revision, elapsedMs, and family-specific data. A timeout returns unknown, not infeasible. Invalid run options throw. Workers terminate after completion.",
        "example": "const solve = async model => {\n  using runner = createGeometryRunner();\n  return await runner.run(model); // Await before scope disposal.\n};"
      },
      {
        "name": "runner.cancel",
        "signature": "runner.cancel()",
        "description": "Cancel the active request without disposing the reusable runner.",
        "arguments": "No arguments. Safe when no request is active.",
        "returns": "Returns undefined. The active run resolves with cancelled.",
        "example": "runner.cancel();"
      },
      {
        "name": "runner.dispose",
        "signature": "runner.dispose()",
        "description": "Cancel active work and permanently close the reusable runner. This is also the implementation of Symbol.dispose.",
        "arguments": "No arguments. Repeated disposal is safe.",
        "returns": "Returns undefined. Later runs resolve cancelled.",
        "example": "// For a runner retained across UI events:\nconst cleanup = () => runner.dispose(); // Call on view teardown."
      },
      {
        "name": "runner[Symbol.dispose]",
        "signature": "runner[Symbol.dispose]()",
        "description": "Synchronous, idempotent disposal protocol method, identical to runner.dispose. using calls it on scope exit, including return and exceptions.",
        "arguments": "No arguments. Prefer using for lexical lifetimes and explicit dispose for UI-event lifetimes.",
        "returns": "undefined. Pending work resolves cancelled; its worker terminates and timer/abort listener are removed. Future runs resolve cancelled. await using is unnecessary.",
        "example": "const solve = async model => {\n  using runner = createGeometryRunner();\n  return await runner.run(model);\n};"
      }
    ]
  },
  {
    "title": "Optional Window Algebra adapter",
    "scope": "@johnhenry/constrain/window-algebra",
    "items": [
      {
        "name": "floatingWindows",
        "signature": "floatingWindows({ stage?, weight?, contain? })",
        "description": "Create the geometry policies, the extension-data registration, the stage control and the connection factory that link floating Window Algebra windows. The policies plug into createWindowManager({ policies, extensionData }); nothing overrides a command handler.",
        "arguments": "stage is a size or rectangle in placement coordinates, a function returning one, or a control from createStage. weight (default 1) is the preference's weight. contain false lets linked windows leave the stage. An unknown option throws a TypeError. Window Algebra 0.3 and Node 26 or later are required; Constrain imports nothing from Window Algebra.",
        "returns": "Returns { policies, extensionData, stage, options, links(state), connect(wm, { schedule? }) }. policies is the tuple [constrain/links preference, constrain/links:integrity requirement]. extensionData registers the links' namespace, so the manager validates them and refuses a newer payload. connect returns a Connection and throws a TypeError when it is not given a Window Algebra 0.3 manager created with both.",
        "example": "const floating = floatingWindows({ stage: { width: 1280, height: 720 } });\nconst wm = createWindowManager({ policies: floating.policies, extensionData: floating.extensionData, history: true });\nconst connection = floating.connect(wm);\nconnection.add({ id: 'planets', members: ['earth', 'mars'], gap: 24 });"
      },
      {
        "name": "createStage",
        "signature": "createStage(source?)",
        "description": "Create a stage control: the region linked windows may occupy, which Window Algebra's state does not hold. It can be set, read, subscribed to and made to follow an element.",
        "arguments": "source is a { width, height } or { x, y, width, height } in placement coordinates, { rect, space, spaces } converted with Window Algebra's createCoordinateSpaces, { rect, coordinates: 'physical', stageWidth } for a physical rectangle under right-to-left, { hidden: true }, null, or a function returning one of those. A CSS length, a percentage or a non-finite number is never read as pixels.",
        "returns": "Returns { read(direction?), status, set(input), subscribe(listener), observe(element, { ResizeObserver? }) }. read returns { ok: true, rect } or { ok: false, reason } with stage-hidden, stage-zero-size, stage-unresolved or stage-unavailable. set returns whether the reading changed; observe returns a release.",
        "example": "const stage = createStage({ width: 800, height: 600 });\nconst stop = stage.observe(document.querySelector('#desktop'));\nstage.read(); // { ok: true, rect: { x: 0, y: 0, width: 800, height: 600 } }"
      },
      {
        "name": "readLinks",
        "signature": "readLinks(state)",
        "description": "Read the links a Window Algebra state holds (in its extension-data slot) and the entries that could not be read. Pure: it needs no manager.",
        "arguments": "state is a manager state or snapshot. A state with no slot data and no carrier rules has no links. A state saved by Window Algebra 0.2.0 keeps its links as carrier rules; those are read too.",
        "returns": "Returns { links, problems, legacy }. links are frozen records. problems list an entry that is malformed (or a 0.2.0 carrier of an unsupported or newer version). legacy is true when the links came from carrier rules.",
        "example": "const { links, problems } = readLinks(wm.getState());"
      },
      {
        "name": "exportLinks",
        "signature": "exportLinks(state)",
        "description": "Write the links of a state as a versioned document of plain data, for an application that keeps link definitions apart from the workspace snapshot.",
        "arguments": "state is a manager state or snapshot. The document holds ids, members, options and the enabled flag, never a callback, a DOM node or a solver.",
        "returns": "Returns { kind: 'constrain/window-algebra/links', version, links }. connection.import reads it back.",
        "example": "localStorage.links = JSON.stringify(exportLinks(wm.getState()));"
      },
      {
        "name": "checkLinkDocument",
        "signature": "checkLinkDocument(document)",
        "description": "Validate a links document without touching a manager.",
        "arguments": "Accepts any value. It never throws and never changes its input.",
        "returns": "Returns { ok: true, links } or a rejection: malformed (category invalid), unsupported-version (older than any readable version) or future-version (never partly read).",
        "example": "const read = checkLinkDocument(JSON.parse(localStorage.links));\nif (!read.ok) console.warn(read.reason, read.message);"
      },
      {
        "name": "describeRejection",
        "signature": "describeRejection(event, command?)",
        "description": "Turn a command/rejected event that the links caused into what a host shows: the window, the links involved and what blocks the placement. Use it in createWindowManager({ onRejected }).",
        "arguments": "event is the manager's rejection (reason policy-violation with detail.reason link-infeasible or link-broken). Any other event yields a rejection with empty links and blockedBy.",
        "returns": "Returns { window, command, reason, links, blockedBy, message, event }. blockedBy lists link-gap, link-size, link-align, native-limit, pinned, stage and host-policy items (a window another policy kept from where the links put it).",
        "example": "createWindowManager({ policies, onRejected: (event, command) => toast(describeRejection(event, command).message) });"
      },
      {
        "name": "snapCandidates",
        "signature": "snapCandidates(window, others, { threshold?, gap?, size?, axes?, links? })",
        "description": "List the links a dropped window could become, nearest first: edge alignment when the windows are flush, a fixed gap otherwise, with the other axis aligned at start, center or end. Pure and deterministic: the same drop always gives the same list, whatever the input order.",
        "arguments": "window is { id, rect } and others a list of { id, rect } in placement coordinates. threshold (default 24) bounds both the facing distance and the cross-axis misalignment. gap is 'measured' (the dropped distance, rounded) or a number to snap to. size is the equal sizes the link keeps. links are existing link records: a pair already linked is reported under skipped, never offered again.",
        "returns": "Returns { candidates, skipped }. Each candidate has key, target, axis, side, kind (edge or gap), gap, align, distance, cross, score, rect (where the window lands) and link (the options for connection.add). Throws TypeError for malformed input.",
        "example": "const { candidates } = snapCandidates({ id: 'mars', rect: dropped }, [{ id: 'earth', rect: earth }], { threshold: 24 });\nconst best = candidates[0]; // same drop, same answer"
      },
      {
        "name": "createSnap",
        "signature": "createSnap(wm, connection, { threshold?, modifier?, gap?, size?, axes?, name?, onResult?, onRejected? })",
        "description": "Turn a deliberate, modified release into a persistent link. While the modifier is held (or armed, or held by a call) each drag update previews the link the drop would make, and the release commits the drop and the link as one undo step. Ordinary snapping is untouched without the modifier; a cancelled gesture, or one started with the links bypassed, leaves no link. The link is checked against the state the drop left (a dry run) and made as one step with it, or not at all: when a host requirement refuses the placement, or the group would not hold, the drop stands as it was, no link is made and the refusal is reported.",
        "arguments": "wm is a Window Algebra manager and connection the one from floatingWindows(...).connect(wm). modifier (default Shift) is the key attach() listens for. attach(target) tracks it; arm() is the touch alternative (the next release only); link(id, { target, key, index, dryRun }) and unlink(id, { target }) are the keyboard alternatives. select(1), select({ index }) or select({ key }) chooses another candidate while previewing. edit(id, options) is wm.beginEdit labelled with the snap's name while the snap is active. onResult and onRejected (options or subscriptions, each returning a release) and lastResult say what a release came to.",
        "returns": "Returns a controller: { active, armed, state, lastResult, arm, disarm, hold, attach, propose, select, edit, link, unlink, subscribe, onResult, onRejected, cancel, dispose }. state.preview says whether the windows can take the candidate, where each would go, or why not. unlink, disabling a link, bypass.next and removal are different operations, and each is undoable.",
        "example": "const snap = createSnap(wm, connection);\nsnap.attach(document);          // hold Shift while releasing\nsnap.link('mars', { target: 'earth' }); // or from the keyboard: one undo step"
      },
      {
        "name": "linkRules",
        "signature": "linkRules(link)",
        "description": "Name the rules a link stands for: a gap rule per neighbouring pair, equal sizes, the alignment and an optional span, each with the windows it relates, the fields of each it can set and a sentence.",
        "arguments": "link is a link record (id, members, axis, gap, size, align, span?).",
        "returns": "Returns a list of { id, kind, link, windows, fields, text }. Pure.",
        "example": "linkRules({ id: 'row', members: ['a', 'b'], axis: 'x', gap: 10, size: 'width', align: 'start' }).map(rule => rule.text);"
      },
      {
        "name": "traceField",
        "signature": "traceField(stateOrLinks, window, field)",
        "description": "Trace a field of a window back to the rules that can set it: where a value came from. Only enabled links explain anything.",
        "arguments": "stateOrLinks is a manager state or a list of link records. window is an id and field x, y, width or height.",
        "returns": "Returns the matching link rules (empty when no link touches that field).",
        "example": "traceField(wm.getState(), 'mars', 'x').map(rule => rule.text);"
      },
      {
        "name": "affectedBy",
        "signature": "affectedBy(rule)",
        "description": "List every window a rule involves: the ones to highlight when someone asks what a rule affects.",
        "arguments": "rule is one entry of linkRules.",
        "returns": "Returns a list of window ids without repeats.",
        "example": "affectedBy(rules[0]); // ['earth', 'mars']"
      },
      {
        "name": "explainEdit",
        "signature": "explainEdit({ command, result, state?, settled? })",
        "description": "Say which fields an edit requested, adjusted or moved indirectly, and what stands behind each: the rules that changed it in this command (not every rule that merely can set it), the other rules that could set it, the native limits at work (the value sits on the limit or was rounded to an increment) and the window's other limits. Uses the result's own edits, so it works for a committed result and for a preview.",
        "arguments": "command is the command that was dispatched and result the manager's result for it (or a preview). state defaults to result.state and supplies the links and limits. result.policies (Window Algebra 0.3) says whether the links ran and which windows they moved; settled (the policy context's ctx.settled) names who moved a value away from what was asked.",
        "returns": "Returns { ok, window, fields, requested, adjusted, indirect, rules }. A field (window, field, requested, accepted, status, because, couldSet, limits, otherLimits) is requested (accepted as asked), adjusted (not what was asked, or a field that was not named) or indirect (another window a rule moved). Throws TypeError without a result.",
        "example": "const result = wm.dispatch(command);\nconst why = explainEdit({ command, result });\nwhy.fields.filter(field => field.status === 'indirect');"
      },
      {
        "name": "recoveryFor",
        "signature": "recoveryFor(refusal)",
        "description": "Offer the ways out of a refusal the links caused: cancel, undo, ignore the links for the next gesture, and for each link involved close its gap, turn it off or remove it.",
        "arguments": "refusal is a link failure (detail.links, detail.blockedBy) or a describeRejection result. Anything else yields only cancel and undo.",
        "returns": "Returns frozen actions { id, action, label, link?, patch? }.",
        "example": "const actions = recoveryFor(result);\nshowButtons(actions.map(action => action.label));"
      },
      {
        "name": "applyRecovery",
        "signature": "applyRecovery({ wm, connection }, action)",
        "description": "Run one recovery action. Undo, turn off, remove and close the gap are each one undo step; cancel and bypass change nothing.",
        "arguments": "action is one of recoveryFor's actions.",
        "returns": "Returns the shared result: ok, or a refusal (invalid-input for an unknown action, nothing-to-undo).",
        "example": "applyRecovery({ wm, connection }, actions.find(action => action.action === 'disable-link'));"
      },
      {
        "name": "describeLinks",
        "signature": "describeLinks(wm, connection)",
        "description": "Describe what to draw for every link: the rectangles, the distances between neighbours (the actual one next to the expected one), the alignment guide, each link's rules and the outline of every group of linked windows.",
        "arguments": "wm is the manager, connection supplies each link's live status. Coordinates are placement (logical) coordinates.",
        "returns": "Returns { links, groups, direction }. Pure: it reads the state and changes nothing.",
        "example": "const scene = describeLinks(wm, connection);\nscene.links[0].distances[0].label; // '24 px'"
      },
      {
        "name": "linkAnnotations",
        "signature": "linkAnnotations(scene, { selected? })",
        "description": "Turn a scene into Window Algebra overlay annotations with stable ids: group outlines and distances for every active link, plus the alignment guide of the selected one. A disabled link draws only its outline, labelled off.",
        "arguments": "scene comes from describeLinks.",
        "returns": "Returns a list of plain annotations ({ id, kind, logical: true, ... }).",
        "example": "for (const mark of linkAnnotations(describeLinks(wm, connection), { selected: 'planets' })) overlay.show(mark);"
      },
      {
        "name": "createLinkOverlay",
        "signature": "createLinkOverlay(overlay, { wm, connection, snap?, gapHandle? })",
        "description": "Draw links on Window Algebra's overlay: outlines, distances, guides, the candidate of a persistent snap before release, invalid proposals hatched with the reason as text, and a keyboard-operable gap handle on the selected link. It follows the manager and never touches history; the marks are decoration with no pointer events.",
        "arguments": "overlay is createOverlay({ root, wm }). snap (from createSnap) adds the preview of a modified release. select(id) picks a link; trace(ruleId) or trace({ window, field }) outlines the windows a rule affects; propose(dryRunResult) draws a proposal; cancel and dispose remove everything.",
        "returns": "Returns { select, trace, untrace, propose, cancel, refresh, clear, dispose }. dispose is idempotent and removes every mark.",
        "example": "const view = createLinkOverlay(createOverlay({ root, wm }), { wm, connection, snap });\nview.select('planets');\nview.trace({ window: 'mars', field: 'x' });"
      },
      {
        "name": "checkPredicate",
        "signature": "checkPredicate(predicate)",
        "description": "Validate a serializable predicate without evaluating it.",
        "arguments": "A predicate is all, any, not, or a test: { field, op, value } on a window, { input, op, value } on an external input, { window, field, op, value } on another window. ops are equals, notEquals, in, startsWith, endsWith, includes, gt, gte, lt, lte and exists; thresholds may add hysteresis.",
        "returns": "Returns { ok: true } or an invalid-input refusal whose detail.path points at the fault.",
        "example": "checkPredicate({ any: [{ field: 'title', op: 'startsWith', value: 'Terminal' }] }).ok;"
      },
      {
        "name": "evaluatePredicate",
        "signature": "evaluatePredicate(predicate, { window?, state?, inputs?, memory? })",
        "description": "Evaluate a predicate. A test on a missing value is false (notEquals excepted) and the missing names are reported. A threshold with hysteresis enters at its value and leaves only past the band; memory carries that between calls.",
        "arguments": "Throws TypeError (reason invalid-input) for a malformed predicate. The same scope always gives the same answer.",
        "returns": "Returns { value, missing }.",
        "example": "evaluatePredicate({ input: 'stageWidth', op: 'gte', value: 900, hysteresis: 40 }, { inputs: { stageWidth: 880 }, memory });"
      },
      {
        "name": "createGroups",
        "signature": "createGroups(wm, connection, { schedule?, inputs? })",
        "description": "Keep the links of automatic groups in step with the windows, and switch them with external conditions. A group says who belongs (a serializable predicate or a list), how they are bucketed (workspace, parent), ordered and linked; when says when it acts and otherwise gives the layout for when it does not (a breakpoint: beside at 900 px and wider, below otherwise). It reconciles only the links it owns, one atomic edit per group, riding with the step that caused it, and never loops on its own output.",
        "arguments": "define(definition), undefine(id, { links }), suspend, resume, exclude, include, dismiss, setInputs(patch), reconcile, flush, retry, status, export, import, subscribe, dispose. define, import, resume, exclude and reconcile return the real result: ok: false with reason, category, group and failures when a group could not be applied. Only a group that will really hold a link claims its windows (an inactive group without otherwise, a singleton bucket and a dismissed one claim nothing). A condition that reads a window's placement the group itself places is refused at define and import (self-referential-condition). A reconcile waits for an open gesture to end. More than six windows in a bucket keep the first six (overflow truncate) or none (skip) and name who was left out. A refused change leaves the group as it was; status says which member and rule blocked it. release is keep (the windows stay where the link put them) or restore (they go back to where they were before it acted). A function for match or when works but is not portable: export lists it under nonportable.",
        "returns": "Returns a controller. Status: active, inactive, suspended or failed, the condition with its missing inputs, and each bucket's members, left-out windows and state (linked, singleton, empty, limited, blocked, idle or dismissed).",
        "example": "const groups = createGroups(wm, connection);\ngroups.define({ id: 'terminals', match: { field: 'title', op: 'startsWith', value: 'Terminal' },\n  link: { axis: 'x', gap: 8, size: 'width' }, otherwise: { axis: 'y', gap: 8, size: 'width' },\n  when: { input: 'stageWidth', op: 'gte', value: 900, hysteresis: 40 } });\ngroups.setInputs({ stageWidth: window.innerWidth });"
      },
      {
        "name": "LINK_VERSION",
        "signature": "LINK_VERSION",
        "description": "The version of the link data this release writes: the slot's schema version (3 added span). A links document is written as version 2 when no link spans, so the previous release can read it.",
        "arguments": "A constant. Data from a newer version is refused as future-version; older data is migrated by the registration.",
        "returns": "Returns the number 3.",
        "example": "if (document.version > LINK_VERSION) console.warn('saved by a newer release');"
      },
      {
        "name": "POLICY_NAME",
        "signature": "POLICY_NAME",
        "description": "The name of the link preference. Naming it in a command's bypass skips every link for that command. A bare bypass: true skips only the preference: the requirement still moves the other members.",
        "arguments": "A constant. Skip one link with link:<id> in the same list.",
        "returns": "Returns 'constrain/links'.",
        "example": "wm.dispatch({ type: 'window/move', id: 'earth', x: 40, bypass: [POLICY_NAME] });"
      },
      {
        "name": "INTEGRITY_NAME",
        "signature": "INTEGRITY_NAME",
        "description": "The name of the link requirement: it moves the other members, refuses a placement no link can live with and, over the final joint placement, one a host policy broke. It stands aside only for the explicit bypass names.",
        "arguments": "A constant. A requirement is never bypassed through Window Algebra's own bypass, so naming this one does nothing.",
        "returns": "Returns 'constrain/links:integrity'.",
        "example": "wm.policies.map(policy => policy.name); // ['constrain/links', 'constrain/links:integrity']"
      },
      {
        "name": "NAMESPACE",
        "signature": "NAMESPACE",
        "description": "The extension-data namespace the links are kept under in state.extensions.",
        "arguments": "A constant. Rule operations and config/set never touch it.",
        "returns": "Returns '@johnhenry/constrain/window-algebra'.",
        "example": "wm.extensionData(NAMESPACE); // { links: [...] } or undefined"
      },
      {
        "name": "MAX_COMPONENT",
        "signature": "MAX_COMPONENT",
        "description": "The most windows one group (links joined by shared members) may hold. A link that would make a bigger group is refused with limit-exceeded.",
        "arguments": "A constant. A group is one joint solve per pointer move; the cap keeps that under a few milliseconds.",
        "returns": "Returns the number 6.",
        "example": "if (members.length > MAX_COMPONENT) splitIntoGroups(members);"
      }
    ]
  },
  {
    "title": "Optional ecmanim adapter",
    "scope": "@johnhenry/constrain/ecmanim",
    "items": [
      {
        "name": "createScene",
        "signature": "createScene({ frame, safe?, space?, items })",
        "description": "Measure a 2D composition for solving. Converts the Y-up scene rectangles to the top-left, Y-down container, pins every measured size with required rules and returns a scene whose accepted geometry is reported back in scene terms.",
        "arguments": "frame and safe are Y-up rectangles. items are measurements with a string id and a rectangle (x and y are the minimum corner). At most 16 movable items, at most 64 rule groups, a safe region of at most 10000 units a side, no measurement under 1e-6 units. Items from a different space are rejected.",
        "returns": "Returns a Scene. Malformed input throws a TypeError with reason and category (invalid-input, space-mismatch, degenerate-size, duplicate-id, nested-targets, limit-exceeded, infeasible when an item is larger than the safe region). Later requests return results.",
        "example": "const scene = createScene({\n  frame: { x: -7.111, y: -4, width: 14.222, height: 8 },\n  items: [{ id: \"Text#1\", rect: { x: -1, y: 2, width: 2, height: 0.5 } }],\n});"
      },
      {
        "name": "applyPlan",
        "signature": "applyPlan(plan, { measure, write, epsilon? })",
        "description": "Apply an accepted plan all or nothing. Re-measures every object first and refuses stale geometry, then writes each moved object once and restores earlier writes if one fails.",
        "arguments": "plan from scene.plan(). measure(id) returns the current rectangle or null. write(id, rect, item) moves one object; a group is written once and its descendants are carried, not written.",
        "returns": "Returns ok with the applied ids, or a rejection: unknown-target, stale-measurement (category missing, detail lists the changed ids) or apply-failed (category failed, detail.restored says whether the rollback worked).",
        "example": "const done = applyPlan(scene.plan(), {\n  measure: id => measureBounds(find(id)).collision.rect,\n  write: (id, rect) => place(find(id), rect),\n});"
      },
      {
        "name": "toContainerRect",
        "signature": "toContainerRect(rect, frame)",
        "description": "Convert a Y-up rectangle whose x and y are its minimum corner to the top-left, Y-down container of a frame. Only the origin and axis direction change; sizes do not.",
        "arguments": "rect and frame are finite rectangles in the same Y-up space. The frame rectangle is the region whose top-left corner becomes (0, 0).",
        "returns": "Returns a new rectangle. Throws a TypeError with reason invalid-input for non-finite numbers.",
        "example": "toContainerRect({ x: -7.111, y: 3, width: 2, height: 1 }, frame); // { x: 0, y: 0, width: 2, height: 1 }"
      },
      {
        "name": "fromContainerRect",
        "signature": "fromContainerRect(rect, frame)",
        "description": "Inverse of toContainerRect.",
        "arguments": "A container rectangle and the same frame that was used to convert it.",
        "returns": "Returns a Y-up rectangle with its minimum corner in x and y.",
        "example": "fromContainerRect({ x: 0, y: 0, width: 2, height: 1 }, frame);"
      },
      {
        "name": "equalGaps",
        "signature": "equalGaps(refs, { axis = \"x\", strength?, weight?, name? })",
        "description": "Make every gap between consecutive items equal along an axis. The order given is the order kept.",
        "arguments": "At least three references from the same scene. x runs left to right, y top to bottom on screen.",
        "returns": "Returns a rule descriptor for scene.add.",
        "example": "scene.add(equalGaps([\"A\",\"B\",\"C\"].map(scene.ref), { axis: \"x\" }));"
      },
      {
        "name": "distributeCenters",
        "signature": "distributeCenters(refs, { axis = \"x\", strength?, weight?, name? })",
        "description": "Space centers evenly along an axis in the order given.",
        "arguments": "At least three references from the same scene.",
        "returns": "Returns a rule descriptor for scene.add.",
        "example": "scene.add(distributeCenters([\"A\",\"B\",\"C\"].map(scene.ref), { axis: \"y\" }));"
      },
      {
        "name": "Scene.add / remove / replace",
        "signature": "scene.add(...rules)",
        "description": "Install rules in container terms (above means higher on screen), remove them by handle or replace them. Uses the core recipes and rule builders unchanged. Atomic, like the layout it wraps.",
        "arguments": "Rules built from scene.ref(id), scene.contain, scene.cover, scene.pinRules or scene.align. Rules that mention a deleted item vanish with it.",
        "returns": "Returns a SceneResult with rects. A rejection carries reason, category and, when infeasible, a minimal conflict explanation.",
        "example": "scene.add(above(scene.ref(\"A\"), scene.ref(\"B\"), { gap: 0.2 }));"
      },
      {
        "name": "Scene.pin",
        "signature": "scene.pin(id, at, { name? })",
        "description": "Require edges or centers at scene coordinates as a named required rule. A contradictory pin is rejected and explained.",
        "arguments": "at has finite x, y, left, right, centerX, bottom, top or centerY, one key per edge. y is the bottom, top is the larger y.",
        "returns": "Returns a SceneResult; keep its handle and call scene.remove(handle) to release.",
        "example": "scene.pin(\"Label#2\", { x: 3.15, y: 0.35 });"
      },
      {
        "name": "Scene.edit",
        "signature": "scene.edit(id, { x?, y? })",
        "description": "Move a minimum corner as a strong preference. Required rules and the safe region still win.",
        "arguments": "Finite x and/or y. Sizes cannot be edited; they are measured.",
        "returns": "Returns a SceneResult with requested and accepted corners. The outcome is adjusted when a rule moved the request.",
        "example": "scene.edit(\"A\", { x: 2 });"
      },
      {
        "name": "Scene.simulate / transaction",
        "signature": "scene.simulate(fn, options?)",
        "description": "Run several changes against a staged copy and read the result without committing, or commit them together. A failed step rolls back the whole call.",
        "arguments": "fn receives the scene and must be synchronous. options as the core: name, context, diagnose (explanations are on by default here).",
        "returns": "Returns a SceneResult for the call.",
        "example": "const trial = scene.simulate(s => s.add(rule));"
      },
      {
        "name": "Scene.anchor",
        "signature": "scene.anchor(id, name)",
        "description": "Resolve an anchor on one item: an axis edge (edge:left, edge:right, edge:top, edge:bottom, centerX, centerY), a point computed from the rectangle (center and the four corners, exact) or an edge midpoint point (top, bottom, left, right: the sampled one from ecmanim when given, else the rectangle's), a typographic anchor (firstBaseline, lastBaseline, capHeightTop, xHeightTop, layout and ink edges) or a sampled point from the measureAnchors report (start, end, centroid, path:<index>).",
        "arguments": "An item id and an anchor name.",
        "returns": "Returns the anchor (kind rect, measured or sampled) with an expression and a fixed measured offset, or metric-unavailable, anchor-unavailable, unknown-anchor or unknown-target. Zero is a measurement, null is missing.",
        "example": "scene.anchor(\"Text#1\", \"firstBaseline\");"
      },
      {
        "name": "Scene.align",
        "signature": "scene.align([[id, anchor], ...], { optical?, name? })",
        "description": "Build a rule making anchors equal on one axis, for example the first baselines of two lines of different font sizes. Optical mode swaps layout edges for ink edges where measured.",
        "arguments": "At least two pairs on the same axis. optical true falls back to the layout edge and lists the items; strict fails instead.",
        "returns": "Returns { ok, rules, axis, fallback } or a rejection. Nothing is applied until you pass rules to scene.add.",
        "example": "scene.add(scene.align([[\"A\",\"firstBaseline\"],[\"B\",\"firstBaseline\"]]).rules);"
      },
      {
        "name": "Scene.attach",
        "signature": "scene.attach([idA, anchorA], [idB, anchorB], { dx?, dy?, axis? })",
        "description": "Bind one anchor to another, such as a label corner to an arrow end. Release by removing the handle that scene.add returned.",
        "arguments": "Two points or two anchors on one axis. dx moves right and dy moves down on screen.",
        "returns": "Returns { ok, rules, sampled }. sampled is true when a sampled anchor, a fixed input rather than a solvable expression, took part.",
        "example": "scene.add(scene.attach([\"label\",\"bottom-left\"],[\"arrow\",\"end\"]).rules);"
      },
      {
        "name": "Scene.insert / delete",
        "signature": "scene.insert(measurement)",
        "description": "Add or remove an item. All or nothing: a failure leaves the scene as it was. Deleting drops the rules that mention the item and keeps its old references invalid.",
        "arguments": "A measurement with a new id, or the id of an item. At least one movable item must remain.",
        "returns": "Returns a SceneResult.",
        "example": "scene.insert({ id: \"Label#4\", rect });"
      },
      {
        "name": "Scene.plan",
        "signature": "scene.plan()",
        "description": "Return the accepted geometry as an immutable plan: measured and accepted rectangles, deltas, carried descendants and diagnostics. Pure: nothing is applied.",
        "arguments": "No arguments.",
        "returns": "Returns a ScenePlan, or a rejection if a size changed.",
        "example": "const plan = scene.plan();"
      },
      {
        "name": "placeAround",
        "signature": "placeAround({ frame, items, obstacles?, exclusions?, allowOverlap?, clearance?, itemGap?, prefer?, pins?, rules?, strategy?, limits? })",
        "description": "Place items clear of obstacles and exclusion regions with minimum movement. The default search tries side choices best first with one affine solve per choice. The problem is discrete and non-affine as a whole; a fixed order is the affine special case.",
        "arguments": "Rectangles only (rotated shapes as envelopes with exact false). At most 16 movable items. limits.nodes bounds the solves (default 200). Strategies: search, greedy, fixed-order.",
        "returns": "Returns placements, an immutable plan, costs, independent verification and the explored candidates, or infeasible (proved), budget-exhausted, unresolved (greedy) or unsupported-geometry.",
        "example": "const out = placeAround({ frame, items, obstacles, clearance: 0.1 });"
      },
      {
        "name": "checkPlacements",
        "signature": "checkPlacements(problem, rects)",
        "description": "Audit rectangles against a problem without a solver, for example re-measured projected bounds after applying a plan.",
        "arguments": "A problem as for placeAround and a record of rectangles by id.",
        "returns": "Returns { ok, violations, allowedOverlaps }.",
        "example": "checkPlacements({ frame, items, obstacles }, remeasured);"
      },
      {
        "name": "createPlacementSolver",
        "signature": "createPlacementSolver({ clearance?, itemGap?, rules?, fingerprint?, ... })",
        "description": "Create a function in the shape of ecmanim placement solvers. It reads the problem structurally and treats fixed items as obstacles.",
        "arguments": "Options as for placeAround without frame and items. The fingerprint is derived from the options (function source text included); pass your own when a rules function reads closed-over state.",
        "returns": "Returns a function (problem) => proposal. Failures keep their reason, category and detail.",
        "example": "planPlacement(targets, { solver: createPlacementSolver({ clearance: 0.1 }) });"
      },
      {
        "name": "createLabelPlacer",
        "signature": "createLabelPlacer({ frame, labels, gap, offset, sides, order, obstacles, leaders, weights, strategy })",
        "description": "Place crowded labels near their anchors with a gap, safe bounds, pins and leader lines at the least total movement. A single column keeps a required order. Several sides, obstacles and flexible order search finite candidates and use placeAround.",
        "arguments": "Labels have a rectangle and an anchor. gap and offset are not negative. Order is anchor, fixed or flexible. Up to 64 side assignments are scored; weights choose the tradeoff.",
        "returns": "Returns a LabelPlacer. Bad options throw; everything after returns results.",
        "example": "const placer = createLabelPlacer({ frame, gap: 0.12, labels });"
      },
      {
        "name": "LabelPlacer.place",
        "signature": "placer.place()",
        "description": "Solve and return placements, leaders, crossings, overlap pairs before and after and the displacement. The first accepted result becomes the previous placement.",
        "arguments": "No arguments.",
        "returns": "Returns a LabelResult. A rejection keeps the previous placement (retained true).",
        "example": "const result = placer.place();"
      },
      {
        "name": "LabelPlacer.insert / remove / update / reorder",
        "signature": "placer.insert(label)",
        "description": "Change membership, move a label or anchor, or reorder a fixed order. Each recomputes; a failure restores the previous labels and placement.",
        "arguments": "A label, an id, a patch with rect, anchor or side, or a permutation of all ids. Reordering needs order fixed.",
        "returns": "Returns a LabelResult.",
        "example": "placer.insert({ id: \"Text#24\", rect, anchor });"
      },
      {
        "name": "LabelPlacer.pin / release",
        "signature": "placer.pin(id, at)",
        "description": "Require a label at scene coordinates, or release it. A contradictory pin is rejected with an explanation naming the pins and the order rule.",
        "arguments": "at as for scene.pin.",
        "returns": "Returns a LabelResult; retained is true on rejection.",
        "example": "placer.pin(\"Text#22\", { x: 3.15, y: 0.35 });"
      },
      {
        "name": "LabelPlacer.showLeader / hideLeader / removeLeader",
        "signature": "placer.hideLeader(id)",
        "description": "Show, hide or remove one leader. Hidden leaders stay in the list as not visible; removed leaders are absent. Routing and crossings are recomputed.",
        "arguments": "A label id.",
        "returns": "Returns a LabelResult.",
        "example": "placer.removeLeader(\"Text#21\");"
      },
      {
        "name": "createLabelSolver",
        "signature": "createLabelSolver({ anchors, gap, offset, sides, order, ... })",
        "description": "Create an ecmanim placement solver that places labels from anchors looked up by item id. Fixed items are obstacles. Positions only; use createLabelPlacer for leaders.",
        "arguments": "anchors is a map or a function from id to point; a point may carry its space. anchorSpace declares the space of all anchors, anchorTransform converts them to the problem space (else space-mismatch), pins pins labels. Items without an anchor use their own center.",
        "returns": "Returns a function (problem) => proposal with a fingerprint.",
        "example": "planPlacement(labels, { solver: createLabelSolver({ anchors, gap: 0.12 }) });"
      },
      {
        "name": "createTopLeftSolver",
        "signature": "createTopLeftSolver({ gap?, strategy?, limits?, order?, fingerprint? })",
        "description": "Create a solver for ecmanim's top-left slot (adaptTopLeftSolver). It reads a container, a safe region, items and rules in top-left, Y-down terms and answers in the same space. It honours rules.gap, rules.pins (exact top-left corners) and rules.anchors (an item keeps its x and aims its vertical center at the anchor, in anchor order); fixed items are obstacles.",
        "arguments": "gap is used when the problem has none (default 0.1). Contradictory pins return infeasible with the pin rules named in detail.conflict.",
        "returns": "Returns a function (problem) => { ok: true, placements } | { ok: false, reason, category, detail?, message? } with a fingerprint.",
        "example": "adaptTopLeftSolver(createTopLeftSolver(), { rules: { gap: 0.1 } });"
      }
    ]
  },
  {
    "title": "Ecmanim adapter: repairs, variants, bindings, time, motion and bake",
    "scope": "@johnhenry/constrain/ecmanim",
    "items": [
      {
        "name": "createComposition",
        "signature": "createComposition({ frame, safe?, space?, items, entries?, allowOverlap?, ignore?, repairs? })",
        "description": "Author a composition as data and ask what is wrong with it. inspect solves it and reports what holds, what limits it, requested and available sizes, proposed adjustments and remaining violations. suggest ranks reversible repairs (translate, relax or release a rule, shrink a gap, widen the safe area, an approved wrapped or variant measurement, drop a label) and previews each on a copy. Nothing is applied until you accept a candidate, and accept refuses a candidate made for an older state.",
        "arguments": "entries are { name, spec, role, locked, minGap, relax }; a spec is { kind: pin | contain | above | below | leftOf | rightOf, ... } (portable data) or a function (scene, { name }) => rules. A locked entry is never relaxed. suggest takes limit, maxSolves and includeUnresolved. Contrast, hidden ink and arbitrary occlusion are not repaired. A repair that needs reflow is blocked until repairs.approve includes reflow.",
        "returns": "Returns a Composition. Malformed input throws a TypeError with reason and category. Methods return results: stale-candidate, unknown-candidate, repeated-state and not-approved are rejections that change nothing.",
        "example": "const comp = createComposition({ frame, items, entries: [{ name: \"title-pin\", spec: { kind: \"pin\", id: \"Title\", at: { y: 2.5 } } }] });\nconst { candidates } = comp.suggest();\nif (candidates[0]) comp.accept(candidates[0]);"
      },
      {
        "name": "createVariantSelector",
        "signature": "createVariantSelector({ variants, fallback?, hysteresis? })",
        "description": "Choose among declared variants from external metrics before any solving. A variant matches when its condition holds exactly; the current variant stays while it still matches within the hysteresis margin, so a size near a threshold does not flap. Ties go to the higher priority and then the earlier declaration. The decision lists every candidate and why.",
        "arguments": "variants are { id, when, priority? }; when is data ({ aspect: { gte: 1 } }, { orientation }, { metric, gte }, all, any, not) or a function (not portable). fallback is original (default), reject or a variant id. hysteresis is a relative margin from 0 to under 1. Missing metrics make a comparison false and are reported.",
        "returns": "Returns a VariantSelector. peek decides without committing, select commits, override forces a variant. A no-match with fallback reject is a rejection with reason no-match.",
        "example": "const selector = createVariantSelector({ variants: [{ id: \"wide\", when: { aspect: { gte: 1 } } }, { id: \"tall\", when: { aspect: { lt: 1 } } }], hysteresis: 0.05 });\nselector.select({ width: 1920, height: 1080 });"
      },
      {
        "name": "createVariantScene",
        "signature": "createVariantScene({ frame, items, rules?, variants, fallback?, hysteresis?, allowReflow? })",
        "description": "Solve one composition in several output formats. update selects a variant from the metrics, then solves it from the original measurements, so repeated resizing never accumulates transforms. A failed switch changes nothing and returns what was retained. fresh solves independently for comparison.",
        "arguments": "variants are { id, when, priority?, frame?, safe?, rules?, band?, reflow? }. band reserves a caption band: those items are centered in it and the rest solve in what remains. reflow measurements are used only when allowReflow is true. replaceContent re-solves after content or translation changes, all or nothing.",
        "returns": "Returns a VariantScene. update returns accepted rects, the variant, the previous one, whether it switched and the decision, or a rejection with retained geometry.",
        "example": "const vs = createVariantScene({ frame, items, variants });\nconst a = vs.update({ width: 1920, height: 1080 });\nconst b = vs.update({ width: 1080, height: 1920 });"
      },
      {
        "name": "readMetrics",
        "signature": "readMetrics({ width, height, ...extra })",
        "description": "Add aspect (width over height) and orientation (landscape, portrait or square within 2 percent) to a metrics object.",
        "arguments": "width and height must be positive finite numbers when given. Other numbers pass through.",
        "returns": "Returns a new metrics object. Throws a TypeError with reason invalid-input.",
        "example": "readMetrics({ width: 1080, height: 1920 }).orientation; // \"portrait\""
      },
      {
        "name": "createBinding",
        "signature": "createBinding({ rules?, pins?, drivers?, parameters?, clock?, mode?, solve?, fingerprint? })",
        "description": "Keep relationships true while a scene animates. A binding is a placement solver in the shape of ecmanim's hook (pass binding.solver to attachPlacementHook, or spread hookOptions()) with a lifecycle: named rules you can enable, disable and replace, pins, changing which object drives a rule, yielding an object to an animation, holding a pose, releasing control, observation, simulated edits, snapshots and idempotent disposal (Symbol.dispose too).",
        "arguments": "rules are (scene, { time, params, driver, movable }) => rules. parameters are numbers, functions of time or tracks, sampled once per logical time (ecmanim's stamp time unless you pass clock). mode strict returns a failure; last-valid keeps the last accepted pose. An animation and a rule on the same property: the rule wins while active; yield the object to let the animation win. Unchanged input is not solved again; dispose leaves nothing retained.",
        "returns": "Returns a Binding. Methods return results with stable reasons (unknown-rule, detached, infeasible); transaction and simulate check the edit against the last problem and roll back.",
        "example": "const binding = createBinding({ rules: { follow: (scene, ctx) => equal(scene.ref(\"Label\").left, scene.fixed(\"Anchor\").right + ctx.params.gap, { name: \"follow\" }) }, parameters: { gap: 0.2 } });\nattachPlacementHook(scene, { targets, ...binding.hookOptions() });"
      },
      {
        "name": "createTrack",
        "signature": "createTrack(keyframes, { extrapolate? })",
        "description": "Prototype. A numeric parameter over explicit timestamps with easing, hold, step, jumps, endpoints, inverse interpolation and reversal. Every read is a pure function of the time you give, so seek, reverse and repeated reads agree.",
        "arguments": "keyframes are { t, value, easing? } in time order; the easing shapes the segment that starts there. Two keyframes at one time are a jump (value(t, { side })). At most two share a time. extrapolate clamp (default) or reject.",
        "returns": "Returns a Track. value throws a RangeError for a rejected time; sample returns a result. inverse lists every solution and says when it is ambiguous.",
        "example": "const gap = createTrack([{ t: 0, value: 0.2, easing: \"easeInOut\" }, { t: 2, value: 1 }]);\ngap.value(1);"
      },
      {
        "name": "createTimeline",
        "signature": "createTimeline({ frame, items, parameters?, arrangements?, schedule? })",
        "description": "Prototype. Switch between arrangements over time while parameters change. A switch without a transition jumps; with one, positions blend while both arrangements read the same parameters, so there is no jump at either end. Evaluations are pure and solve a fresh scene, so the source model is never mutated.",
        "arguments": "schedule is [{ at, arrangement, transition?: { duration, easing? } }] in order. evaluate(t, { freezeParameters }), sample(times, { signal }), jumpAt(t), interpolate and compare. compare reports where interpolating positions stops matching a real solve (limits, soft preferences, arrangement changes).",
        "returns": "Returns a Timeline. Evaluations return rects or a rejection naming the arrangement and time.",
        "example": "const tl = createTimeline({ frame, items, parameters: { gap: gapTrack }, arrangements: { beside, below }, schedule: [{ at: 0, arrangement: \"beside\" }, { at: 2, arrangement: \"below\", transition: { duration: 1 } }] });\ntl.evaluate(2.5);"
      },
      {
        "name": "easings",
        "signature": "easings",
        "description": "The named easings that createTrack accepts, each with the function and whether it is monotone. backOut overshoots, so a value can be reached twice.",
        "arguments": "Read only.",
        "returns": "Returns a frozen object.",
        "example": "easings.easeInOut.f(0.5);"
      },
      {
        "name": "planLabelMotion",
        "signature": "planLabelMotion({ frame, samples, strategy?, window?, minDwell?, hysteresis?, weights?, limits?, budget?, signal? })",
        "description": "Plan label placements over timed samples so a sequence of valid stills does not flicker. It chooses a side assignment per sample from label-placer candidates, minimising displacement plus side-switch, smoothness, speed and dwell costs. frame-local looks back only; lookahead optimises a window of samples; sequence optimises the whole list for this cost. A candidate that overlaps or leaves the safe area is never chosen, so readability beats continuity.",
        "arguments": "samples are { time, labels, obstacles?, cut? }. limits are in units per second and per second squared: speed is a soft cost, acceleration is reported only. A cut resets continuity; an infeasible sample holds the previous placement (holdOnInfeasible). budget { solves, ms } degrades later samples to held placements; signal cancels. Deterministic for the same input.",
        "returns": "Returns a plan with per-sample placements and metrics (displacement, jitter, side switches, overlap duration, runtime, candidates, memory), or a rejection (cancelled, invalid-input).",
        "example": "const plan = planLabelMotion({ frame, samples, strategy: \"lookahead\", window: 8, minDwell: 0.5 });\nplan.metrics.sideSwitches;"
      },
      {
        "name": "measureMotion",
        "signature": "measureMotion(samples, { limits?, obstaclesOf?, gap? })",
        "description": "Measure placed samples: displacement, jitter (direction reversals), side switches, overlap duration, acceleration and limit violations, in time units.",
        "arguments": "samples are { time, placements, cut?, status? }.",
        "returns": "Returns the metrics object.",
        "example": "measureMotion(plan.samples, { limits: { speed: 6 } });"
      },
      {
        "name": "checkClearance",
        "signature": "checkClearance({ paths, obstacles?, clearance?, frameRates? })",
        "description": "Check the motion between keyframes. The sampled results (at 15, 30 and 60 fps by default) are evidence of what a renderer would draw and can miss a fast crossing. The continuous result tests every straight segment exactly and is a guarantee only if the renderer moves linearly between your keyframes, which it states.",
        "arguments": "paths is { id: [{ time, rect }] }; obstacles are { id, rect } or { id, path }. clearance is the required separation.",
        "returns": "Returns { ok, proof, continuous, sampled, note }. proof is collision or clear-if-linear; it is never a blanket guarantee.",
        "example": "checkClearance({ paths: motionPaths(plan), obstacles, clearance: 0.05 });"
      },
      {
        "name": "motionPaths",
        "signature": "motionPaths(plan)",
        "description": "The label paths of a plan as { id: [{ time, rect }] }, ready for checkClearance.",
        "arguments": "A plan from planLabelMotion.",
        "returns": "Returns an object of paths.",
        "example": "const paths = motionPaths(plan);"
      },
      {
        "name": "bakePlacements",
        "signature": "bakePlacements({ samples | times + solveAt, space?, source, solver, mode?, tolerance?, interpolation?, authoring?, previous?, signal? })",
        "description": "Bake accepted placements into versioned plain data: tracks keyed by object id and explicit times, with the coordinate space, source fingerprint, fonts, camera and solver settings. keyframes mode keeps only the samples linear interpolation needs, within tolerance at the source samples. The authoring is stored in its own field.",
        "arguments": "source.fingerprint and solver.fingerprint are required. A repeated time with different rectangles, a time going back or a non-finite rectangle is invalid-input. A failed or cancelled bake returns a rejection (bake-failed, cancelled) with the previous bake as retained; there is never a partial bake.",
        "returns": "Returns { ok: true, bake } or a rejection.",
        "example": "const baked = bakePlacements({ times, solveAt: t => plan(t), source: { fingerprint: \"scene-v3\" }, solver: { fingerprint: \"labels\" }, mode: \"keyframes\" });"
      },
      {
        "name": "checkBake",
        "signature": "checkBake(input)",
        "description": "Validate untrusted bake data without changing it. Reasons follow the snapshot conventions: malformed with a path, unknown-kind, unsupported-version, future-version (never downgraded). It does not throw on hostile input.",
        "arguments": "Any value.",
        "returns": "Returns { ok: true, bake } or a rejection with detail.path.",
        "example": "checkBake(JSON.parse(text));"
      },
      {
        "name": "migrateBake",
        "signature": "migrateBake(input)",
        "description": "Bring a bake to the current version. Version 1 is the only version, so this validates and returns it; older data would be migrated here and newer data is refused.",
        "arguments": "Any value.",
        "returns": "Returns { ok: true, bake } or a rejection.",
        "example": "migrateBake(JSON.parse(text));"
      },
      {
        "name": "createBakedTrack",
        "signature": "createBakedTrack(bake, { inputs? })",
        "description": "Replay a bake without a solver: random access in any order, frame stepping, pause, play, absolute and idempotent apply, and explicit invalidation. With inputs, every read checks that the source, fonts, camera, solver and space still match; otherwise it answers stale-bake with what changed.",
        "arguments": "The bake must pass checkBake (else a TypeError with reason). apply(time, { write, measure? }) writes absolute rectangles and skips objects already there, so applying twice never doubles a move. Outside the range the end values hold (clamped).",
        "returns": "Returns a BakedTrack. Reads return rects or a rejection (stale-bake, invalid-input, unknown-target).",
        "example": "const track = createBakedTrack(bake, { inputs: { source: { fingerprint: \"scene-v3\" } } });\ntrack.at(1.25);"
      },
      {
        "name": "mergeBakes",
        "signature": "mergeBakes(bakes)",
        "description": "Combine bakes that play together (different objects) or one after another (the same object at different times). Spaces must match.",
        "arguments": "An object driven by two bakes at overlapping times is duplicate-id. A merge drops the authoring.",
        "returns": "Returns { ok: true, bake } or a rejection.",
        "example": "mergeBakes([labelsBake, arrowsBake]);"
      },
      {
        "name": "editBake",
        "signature": "editBake(bake, { id, time, rect })",
        "description": "Edit one sample of a bake by hand. Returns a new bake that records the edit; static data you can keep editing.",
        "arguments": "id must have a track. unbake discards edits and lists them.",
        "returns": "Returns { ok: true, bake } or a rejection.",
        "example": "editBake(bake, { id: \"Label#1\", time: 0.5, rect });"
      },
      {
        "name": "unbake",
        "signature": "unbake(bake)",
        "description": "Restore the procedural side: the authoring that was kept when baking. Samples alone never reveal the rules that produced them, so a bake without authoring cannot be inverted and a merged bake keeps none.",
        "arguments": "Returns the authoring and any edits that are discarded.",
        "returns": "Returns { ok: true, authoring, discarded } or a rejection with reason inverse-impossible.",
        "example": "const back = unbake(bake); if (back.ok) binding.restore(back.authoring.snapshot);"
      },
      {
        "name": "rebake",
        "signature": "rebake(bake, options?)",
        "description": "Bake again with the same times and mode, keeping the authoring. Use it after an input changed. On failure the old bake is returned as retained.",
        "arguments": "options override source, solver, authoring, solveAt and the rest of the bake options.",
        "returns": "Returns the same as bakePlacements.",
        "example": "rebake(bake, { solveAt, source: { fingerprint: \"scene-v4\" } });"
      },
      {
        "name": "compareBake",
        "signature": "compareBake(bake, procedural, { tolerance?, baked?, times? })",
        "description": "Compare baked geometry with procedural geometry at every kept sample time and at the midpoints between them, within a tolerance. Pass baked to compare rendered measurements of both sides instead of rectangles.",
        "arguments": "procedural(time) returns { id: Rect } or { ok, rects }. times limits the probes to the given times (for example the source samples a lossy bake guarantees).",
        "returns": "Returns { ok, max, perId, probes, violations, intermediate } or a rejection (bake-failed).",
        "example": "compareBake(bake, t => solveAt(t), { tolerance: 1e-3 });"
      },
      {
        "name": "createBakeStore",
        "signature": "createBakeStore()",
        "description": "Hold the last good bake. A failed or cancelled bake leaves it unchanged.",
        "arguments": "None.",
        "returns": "Returns a BakeStore with current, bake, rebake and clear.",
        "example": "const store = createBakeStore(); store.bake(options);"
      },
      {
        "name": "bakeBinding",
        "signature": "bakeBinding(binding, { times, problemAt, source, mode?, tolerance?, signal?, previous? })",
        "description": "Bake what a binding places over time. The binding's snapshot is kept as the authoring so restoreBinding can bring the live binding back. The binding itself is not changed.",
        "arguments": "problemAt(time) returns the placement problem at that time.",
        "returns": "Returns { ok: true, bake } or a rejection.",
        "example": "bakeBinding(binding, { times, problemAt, source: { fingerprint: \"scene-v3\" } });"
      },
      {
        "name": "restoreBinding",
        "signature": "restoreBinding(binding, bake)",
        "description": "Restore a live binding from a bake made by bakeBinding: flags, pins, drivers and yielded objects return and control is handed back. The rule builders must already be registered on the binding.",
        "arguments": "The authoring must be a binding snapshot.",
        "returns": "Returns { ok: true } or a rejection (inverse-impossible, unknown-rule).",
        "example": "restoreBinding(binding, bake);"
      }
    ]
  }
];
const escape=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const anchor=item=>item.name.replace(/[^a-zA-Z0-9]+/g,'-').replace(/-$/,'');

const linkedTypes=(source,current)=>source.split(/(\b[A-Z]\w*\b)/g).map(word=>
 word!==current&&typeReference().definitions.has(word)?`<a href="#type-${word}">${word}</a>`:escape(word)
).join('');
const signatures=item=>{
 const rows=typeReference().rows(item.name);
 if(!rows.length)throw new Error('Missing type information for '+item.name);
 return rows.map(row=>`<code class="typed-signature">${linkedTypes(row)}</code>`).join('');
};
const methodIndex=new Map(referenceGroups.flatMap(group=>group.items).map(item=>[item.name,item]));
const methodLink=name=>{
 const item=methodIndex.get(name);
 if(!item)throw new Error('Missing reference method '+name);
 return `<a href="#method-${anchor(item)}">${escape(name)}</a>`;
};
const definitionRow=name=>{
 const {title,description,methods,packages,shape,opaque}=typeReference().definitions.get(name);
 const origin=packages.length
  ? `<code class="type-import">import type { ${name} } from '${escape(packages[0])}';</code>`
  : '<small>Internal signature helper. No public import.</small>';
 return `<details id="type-${name}" class="type-entry">
<summary><code>${name}</code> <span>${escape(title)}</span></summary>
<p>${linkedTypes(description,name)}</p>
${origin}
${opaque?'<p>TypeScript uses a private brand to prevent accidental construction. You never supply that field.</p>':''}
${shape?`<code class="type-definition">${linkedTypes(shape,name)}</code>`:''}
<div class="type-methods"><strong>Related API</strong> ${methods.map(methodLink).join(' ')}</div>
</details>`;
};
const glossary=()=>`<section id="types"><h2>Type definitions</h2>
<p>Choose a type to see what it represents, how to import it and which methods use it. Signature helpers explain TypeScript inference and are private to the package.</p>
<nav aria-label="Type groups">${typeGroups.map(([group],i)=>`<a href="#types-${i}">${escape(group)}</a>`).join('')}</nav>
${typeGroups.map(([group,items],i)=>`<h3 id="types-${i}">${escape(group)}</h3>${Object.keys(items).map(definitionRow).join('')}`).join('')}</section>`;

export const referenceMarkup=()=>`<section id="reference"><h1>API reference</h1>
<p>Import model functions from <code>@johnhenry/constrain</code>. Model operations are synchronous. Specialized solver runners use separate imports and return promises.</p>
<p>Expand a method to see its TypeScript signatures. A question mark marks an optional argument. The type after the closing parenthesis is the return value. Select a type name to inspect its definition.</p>
<details class="type-key"><summary>How to read the type parameters</summary>
<p><code>T</code> is the numeric model shape. <code>Name</code> and <code>N</code> are the known object and color names. <code>E</code> is an expression supported by the chosen solver. <code>nonlinearExpression</code> denotes a reference from a model with <code>nonlinear()</code>.</p>
<p>For lifecycle methods, <code>V</code> is the values object, <code>Path</code> is a valid property path, <code>M</code> is the model and <code>R</code> is its mutation result. A gesture takes a number or patch <code>P</code>. For runners, <code>Model</code> is the input and <code>Response</code> is the outcome specific to that runner.</p>
<a href="https://github.com/johnhenry/constrain/blob/main/docs/typescript.md">TypeScript guide</a></details>
<nav aria-label="API reference groups">${referenceGroups.map((group,i)=>`<a href="#reference-${i}">${escape(group.title)}</a>`).join('')}<a href="#types">Type definitions</a></nav>
${referenceGroups.map((group,i)=>`<div id="reference-${i}" class="reference-group">
<h2>${escape(group.title)}</h2><p><code>${escape(group.scope)}</code></p>
${group.items.map(item=>`<details id="method-${anchor(item)}" data-api-method="${escape(item.name)}">
<summary><code>${escape(item.signature)}</code></summary>
<p>${escape(item.description)}</p><dl><dt>TypeScript</dt><dd>${signatures(item)}</dd><dt>Arguments and limits</dt><dd>${escape(item.arguments)}</dd><dt>Returns and failures</dt><dd>${escape(item.returns)}</dd></dl>
<a href="./#example-${anchor(item)}">View example on Start</a></details>`).join('')}</div>`).join('')}${glossary()}</section>`;

export const exampleMarkup=()=>`<section id="snippets"><h2>Examples by method</h2>
<p>These snippets assume the models and references used above. Each method links to its full description.</p>
<p>Examples with <code>using</code> require JavaScript support for explicit resource management. In older runtimes, call <code>runner.dispose()</code> in a <code>finally</code> block and use the unsubscribe function returned by <code>model.subscribe()</code> for listeners.</p>
${referenceGroups.map(group=>`<details><summary>${escape(group.title)}</summary>
<code>${escape(group.scope)}</code>
${group.items.map(item=>`<figure data-example id="example-${anchor(item)}"><figcaption><a href="./api.html#method-${anchor(item)}">${escape(item.name)}</a></figcaption><pre><code>${escape(item.example)}</code></pre></figure>`).join('')}</details>`).join('')}</section>`;
