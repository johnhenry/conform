import test from "node:test";
import assert from "node:assert/strict";
import * as G from "./geometry.mjs";
import * as WA from "./wa-reference.mjs";

const r = (x, y, w, h) => ({ x, y, width: w, height: h });

test("half-open containment: left/top inclusive, right/bottom exclusive", () => {
  const a = r(0, 0, 10, 10);
  assert.equal(G.contains(a, { x: 0, y: 0 }), true);
  assert.equal(G.contains(a, { x: 9.999999, y: 9.999999 }), true);
  assert.equal(G.contains(a, { x: 10, y: 5 }), false);
  assert.equal(G.contains(a, { x: 5, y: 10 }), false);
});

test("touching rects do not intersect and have a null intersection", () => {
  const a = r(0, 0, 10, 10), b = r(10, 0, 10, 10);
  assert.equal(G.intersects(a, b), false);
  assert.equal(G.intersection(a, b), null);
  assert.equal(G.overlapArea(a, b), 0);
  assert.equal(G.rectDistance(a, b), 0);
});

test("intersection, union and overlap area on a simple pair", () => {
  const a = r(0, 0, 10, 10), b = r(5, 5, 10, 10);
  assert.deepEqual(G.intersection(a, b), r(5, 5, 5, 5));
  assert.deepEqual(G.union(a, b), r(0, 0, 15, 15));
  assert.equal(G.overlapArea(a, b), 25);
});

test("degenerate rects: zero size contains nothing, intersects nothing, is skipped by union", () => {
  const z = r(5, 5, 0, 0), a = r(0, 0, 10, 10);
  assert.equal(G.isEmpty(z), true);
  assert.equal(G.contains(z, { x: 5, y: 5 }), false);
  assert.equal(G.intersects(z, a), false);
  assert.equal(G.intersection(a, z), null);
  assert.deepEqual(G.union(a, z), a);
  assert.deepEqual(G.union(z, z), z);
  // A zero-width sliver (a line) is empty too; negative sizes are empty, never "flipped".
  assert.equal(G.isEmpty(r(0, 0, 0, 10)), true);
  assert.equal(G.isEmpty(r(0, 0, -5, 10)), true);
  assert.equal(G.intersects(r(0, 0, -5, 10), a), false);
});

test("inset with Insets<number> shrinks per side; negative grows; round trip is exact for dyadic values", () => {
  const a = r(0, 0, 100, 80);
  assert.deepEqual(G.inset(a, { top: 1, right: 2, bottom: 3, left: 4 }), r(4, 1, 94, 76));
  assert.deepEqual(G.inset(a, 10), r(10, 10, 80, 60));
  assert.deepEqual(G.expand(G.inset(a, 8), 8), a);
  assert.deepEqual(G.inset(a, { left: 5 }), r(5, 0, 95, 80));
});

test("over-inset clamps to zero size at the inset origin (matches window-algebra)", () => {
  const a = r(0, 0, 10, 10);
  assert.deepEqual(G.inset(a, 8), r(8, 8, 0, 0));
  assert.equal(G.isEmpty(G.inset(a, 8)), true);
});

test("float precision: a sliver overlap is real unless epsilon says otherwise", () => {
  const a = r(0, 0, 0.1 + 0.2, 1), b = r(0.3, 0, 1, 1);
  assert.ok(0.1 + 0.2 > 0.3);
  assert.equal(G.intersects(a, b), true, "0.30000000000000004 - 0.3 is 5.5e-17 of overlap");
  assert.equal(G.intersects(a, b, { epsilon: 1e-9 }), false);
  assert.equal(G.intersection(a, b, { epsilon: 1e-9 }), null);
  // A true overlap survives the epsilon.
  assert.equal(G.intersects(r(0, 0, 1, 1), r(0.5, 0, 1, 1), { epsilon: 1e-9 }), true);
});

test("float precision: translate then inverse translate is exact only for representable steps", () => {
  const a = r(0.1, 0.2, 0.3, 0.4);
  const back = G.translate(G.translate(a, 0.7, 0.9), -0.7, -0.9);
  assert.notDeepEqual(back, a);
  for (const k of ["x", "y", "width", "height"]) assert.ok(Math.abs(back[k] - a[k]) < 1e-15);
});

test("NaN never satisfies a predicate and propagates through arithmetic", () => {
  const n = r(NaN, 0, 10, 10), a = r(0, 0, 10, 10);
  assert.equal(G.contains(n, { x: 1, y: 1 }), false);
  assert.equal(G.intersects(n, a), false);
  assert.equal(G.intersection(n, a), null);
  assert.ok(Number.isNaN(G.union(n, a).x));
  assert.ok(Number.isNaN(G.center(n).x));
  assert.equal(G.contains(a, { x: NaN, y: 1 }), false);
  assert.equal(G.containsRect(a, n), false);
});

test("distance: point to point and rect gap", () => {
  assert.equal(G.distance({ x: 0, y: 0 }, { x: 3, y: 4 }), 5);
  assert.equal(G.rectDistance(r(0, 0, 10, 10), r(13, 14, 5, 5)), 5);
  assert.equal(G.rectDistance(r(0, 0, 10, 10), r(5, 5, 10, 10)), 0);
  assert.equal(G.rectDistance(r(0, 0, 10, 10), r(10, 20, 5, 5)), 10);
});

test("centers, corners, scale and translate", () => {
  const a = r(10, 20, 30, 40);
  assert.deepEqual(G.center(a), { x: 25, y: 40 });
  assert.deepEqual(G.corners(a).bottomRight, { x: 40, y: 60 });
  assert.deepEqual(G.scale(a, 2), r(-5, 0, 60, 80));
  assert.deepEqual(G.scale(a, 2, 2, { x: 0, y: 0 }), r(20, 40, 60, 80));
  assert.deepEqual(G.scale(a, -1, 1, { x: 0, y: 0 }), r(-40, 20, 30, 40), "a negative factor mirrors, size stays positive");
  assert.deepEqual(G.translate(a, -10, 5), r(0, 25, 30, 40));
});

test("containsRect is closed on shared edges", () => {
  assert.equal(G.containsRect(r(0, 0, 10, 10), r(0, 0, 10, 10)), true);
  assert.equal(G.containsRect(r(0, 0, 10, 10), r(1, 1, 10, 9)), false);
});

// ---- coordinate spaces ----
const stage = { width: 1600, height: 900 };

test("centered Y-up box converts to a top-left Y-down rect and back exactly", () => {
  const box = { min: [-100, -50], max: [60, 250] };
  const rc = G.fromCenteredYUp(box, stage);
  assert.deepEqual(rc, r(700, 200, 160, 300));
  assert.deepEqual(G.toCenteredYUp(rc, stage), box);
});

test("Y direction: UP in a Y-up scene is a smaller y in the Y-down rect", () => {
  const upper = G.fromCenteredYUp({ min: [0, 100], max: [10, 110] }, stage);
  const lower = G.fromCenteredYUp({ min: [0, -110], max: [10, -100] }, stage);
  assert.ok(upper.y < lower.y);
});

test("RTL mirror is its own inverse; LTR is the identity; the rect keeps its size", () => {
  const a = r(100, 50, 300, 200);
  const m = G.mirrorInline(a, stage, "rtl");
  assert.deepEqual(m, r(1200, 50, 300, 200));
  assert.deepEqual(G.mirrorInline(m, stage, "rtl"), a);
  assert.deepEqual(G.mirrorInline(a, stage, "ltr"), a);
  assert.notEqual(G.mirrorInline(a, stage, "ltr"), a, "returns a copy");
});

test("viewport conversion round-trips for non-dyadic scales within 1 ulp-scale error", () => {
  const vp = { x: 13, y: 7, scale: 1.1 };
  const a = r(33.3, 44.4, 55.5, 66.6);
  const back = G.fromViewport(G.toViewport(a, vp), vp);
  for (const k of ["x", "y", "width", "height"]) assert.ok(Math.abs(back[k] - a[k]) < 1e-12, k);
});

test("full chain: centered Y-up -> top-left -> RTL -> viewport -> back", () => {
  const box = { min: [-300.5, -120.25], max: [200, 400] };
  const vp = { x: 8, y: 16, scale: 2 };
  const rc = G.fromCenteredYUp(box, stage);
  const out = G.toViewport(G.mirrorInline(rc, stage, "rtl"), vp);
  const back = G.toCenteredYUp(G.mirrorInline(G.fromViewport(out, vp), stage, "rtl"), stage);
  assert.deepEqual(back, box);
});

// ---- agreement with the real window-algebra implementation (copied verbatim, see wa-reference.mjs) ----
test("agrees with window-algebra src/geometry/rect.mjs on non-degenerate rects", () => {
  const rects = [r(0, 0, 10, 10), r(5, 5, 10, 10), r(10, 0, 10, 10), r(-5, -5, 3, 3), r(2, 2, 4, 4)];
  for (const a of rects) for (const b of rects) {
    assert.equal(G.intersects(a, b), WA.intersects(a, b));
    assert.deepEqual(G.intersection(a, b), WA.intersection(a, b));
    assert.deepEqual(G.union(a, b), WA.union(a, b));
  }
  for (const p of [{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 4.5, y: 4.5 }, { x: -1, y: 3 }])
    for (const a of rects) assert.equal(G.contains(a, p), WA.contains(a, p));
  assert.deepEqual(G.inset(rects[0], { top: 1, left: 2 }), WA.inset(rects[0], { top: 1, left: 2 }));
  assert.deepEqual(G.center(rects[1]), WA.center(rects[1]));
  assert.deepEqual(G.translate(rects[1], 3, -4), WA.translate(rects[1], 3, -4));
});

test("documented divergences from window-algebra on degenerate input", () => {
  const z = r(5, 5, 0, 0), a = r(0, 0, 10, 10);
  // WA's union does not skip an empty rect, so a zero rect outside the bounds stretches the result.
  assert.deepEqual(WA.union(a, r(20, 20, 0, 0)), r(0, 0, 20, 20));
  assert.deepEqual(G.union(a, r(20, 20, 0, 0)), a);
  // WA's contains does not check size sign for a negative-width rect: x < x + width is false, so it is also empty.
  assert.equal(WA.contains(r(0, 0, -5, 10), { x: -2, y: 1 }), false);
  assert.equal(G.contains(r(0, 0, -5, 10), { x: -2, y: 1 }), false);
  assert.deepEqual(G.union(a, z), a);
});
