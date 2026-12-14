// Evaluation prototype for constrain#17. Not published, not in the package "files".
// Dependency-free numeric geometry over structural Point/Size/Rect/Insets.
//
// Contract (matches constrain docs/model.md and window-algebra#21 / ecmanim#200):
//  - Rect is {x, y, width, height}; x/y is the top-left corner; x grows right, y grows down.
//  - Rects are half-open: [x, x + width) by [y, y + height). A point on the right or bottom edge is outside.
//  - A rect with width <= 0 or height <= 0 is empty: it contains nothing and intersects nothing.
//  - No operation rounds. Callers pass `epsilon` (default 0) to forgive float noise in overlap tests.
//  - NaN never satisfies a predicate (comparisons are false); arithmetic results propagate NaN.
// Spaces are not tagged. Conversions between spaces are explicit functions at the bottom.

export const rect = (x = 0, y = 0, width = 0, height = 0) => ({ x, y, width, height });
export const right = (r) => r.x + r.width;
export const bottom = (r) => r.y + r.height;
export const center = (r) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 });
export const corners = (r) => ({
  topLeft: { x: r.x, y: r.y },
  topRight: { x: right(r), y: r.y },
  bottomLeft: { x: r.x, y: bottom(r) },
  bottomRight: { x: right(r), y: bottom(r) },
});
export const isEmpty = (r) => !(r.width > 0 && r.height > 0);

export const translate = (r, dx, dy) => ({ x: r.x + dx, y: r.y + dy, width: r.width, height: r.height });

/** Scale about `origin` (default: the rect's own center). Sizes scale by |factor|; a zero or NaN factor gives an empty/NaN rect. */
export const scale = (r, sx, sy = sx, origin = center(r)) => {
  const x0 = origin.x + (r.x - origin.x) * sx;
  const x1 = origin.x + (right(r) - origin.x) * sx;
  const y0 = origin.y + (r.y - origin.y) * sy;
  const y1 = origin.y + (bottom(r) - origin.y) * sy;
  return { x: Math.min(x0, x1), y: Math.min(y0, y1), width: Math.abs(x1 - x0), height: Math.abs(y1 - y0) };
};

const toInsets = (amount) =>
  typeof amount === "number"
    ? { top: amount, right: amount, bottom: amount, left: amount }
    : { top: amount.top ?? 0, right: amount.right ?? 0, bottom: amount.bottom ?? 0, left: amount.left ?? 0 };

/** Shrink by Insets<number> (or one number). Negative values grow. Over-insetting clamps size to 0 at the inset origin (window-algebra behavior). */
export const inset = (r, amount) => {
  const i = toInsets(amount);
  return { x: r.x + i.left, y: r.y + i.top, width: Math.max(0, r.width - i.left - i.right), height: Math.max(0, r.height - i.top - i.bottom) };
};
export const expand = (r, amount) => {
  const i = toInsets(amount);
  return inset(r, { top: -i.top, right: -i.right, bottom: -i.bottom, left: -i.left });
};

/** Half-open point containment. */
export const contains = (r, p) => p.x >= r.x && p.y >= r.y && p.x < right(r) && p.y < bottom(r);
/** Whether `inner` lies inside `outer` (closed on the shared edges; empty inner is contained when its origin is inside the closed outer). */
export const containsRect = (outer, inner) =>
  inner.x >= outer.x && inner.y >= outer.y && right(inner) <= right(outer) && bottom(inner) <= bottom(outer);

/** Positive-area overlap. Rects that only touch do not intersect. `epsilon` shrinks the overlap needed: overlap must exceed epsilon on both axes. */
export const intersects = (a, b, { epsilon = 0 } = {}) =>
  Math.min(right(a), right(b)) - Math.max(a.x, b.x) > epsilon &&
  Math.min(bottom(a), bottom(b)) - Math.max(a.y, b.y) > epsilon;

export const intersection = (a, b, options) => {
  if (!intersects(a, b, options)) return null;
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  return { x, y, width: Math.min(right(a), right(b)) - x, height: Math.min(bottom(a), bottom(b)) - y };
};
export const overlapArea = (a, b, options) => {
  const i = intersection(a, b, options);
  return i ? i.width * i.height : 0;
};

/** Bounding box of two rects. An empty rect is skipped (an empty rect has no extent to include). */
export const union = (a, b) => {
  if (isEmpty(a) && !Number.isNaN(a.x)) return isEmpty(b) ? { ...a } : { ...b };
  if (isEmpty(b) && !Number.isNaN(b.x)) return { ...a };
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, width: Math.max(right(a), right(b)) - x, height: Math.max(bottom(a), bottom(b)) - y };
};

export const distance = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
/** Gap between two rects: 0 when they touch or overlap, else Euclidean distance between nearest edges. */
export const rectDistance = (a, b) =>
  Math.hypot(Math.max(0, a.x - right(b), b.x - right(a)), Math.max(0, a.y - bottom(b), b.y - bottom(a)));

// ---- explicit space conversions (no implicit space tags) ----

/** Centered Y-up box {min:[x,y], max:[x,y]} (ecmanim BoundingBox, z ignored) to a top-left Y-down Rect in a stage of `stage` size. */
export const fromCenteredYUp = (box, stage) => ({
  x: box.min[0] + stage.width / 2,
  y: stage.height / 2 - box.max[1],
  width: box.max[0] - box.min[0],
  height: box.max[1] - box.min[1],
});
export const toCenteredYUp = (r, stage) => ({
  min: [r.x - stage.width / 2, stage.height / 2 - bottom(r)],
  max: [right(r) - stage.width / 2, stage.height / 2 - r.y],
});
/** Flip x between physical (left-origin) and inline-start-origin under RTL. Its own inverse; LTR is the identity. */
export const mirrorInline = (r, stage, direction = "ltr") =>
  direction === "rtl" ? { ...r, x: stage.width - r.x - r.width } : { ...r };
/** viewport = offset + scale * stage (translation plus uniform scale only). */
export const toViewport = (r, { x = 0, y = 0, scale: s = 1 } = {}) => ({ x: x + r.x * s, y: y + r.y * s, width: r.width * s, height: r.height * s });
export const fromViewport = (r, { x = 0, y = 0, scale: s = 1 } = {}) => ({ x: (r.x - x) / s, y: (r.y - y) / s, width: r.width / s, height: r.height / s });
