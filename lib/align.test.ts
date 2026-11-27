import assert from "node:assert/strict";
import test from "node:test";
import { fivePoints, similarityTransform, type Point } from "./align.ts";

function apply(transform: NonNullable<ReturnType<typeof similarityTransform>>, point: Point): Point {
  return {
    x: transform.a * point.x + transform.c * point.y + transform.e,
    y: transform.b * point.x + transform.d * point.y + transform.f,
  };
}

test("an identity landmark set stays in place", () => {
  const points = [
    { x: 10, y: 20 },
    { x: 40, y: 22 },
    { x: 25, y: 40 },
    { x: 16, y: 58 },
    { x: 36, y: 57 },
  ];
  const transform = similarityTransform(points, points);
  assert.ok(transform);
  for (const point of points) {
    const moved = apply(transform, point);
    assert.ok(Math.abs(moved.x - point.x) < 1e-6);
    assert.ok(Math.abs(moved.y - point.y) < 1e-6);
  }
});

test("a scaled and shifted face lands on the template", () => {
  const target = [
    { x: 30, y: 40 },
    { x: 70, y: 42 },
    { x: 50, y: 60 },
    { x: 36, y: 80 },
    { x: 66, y: 81 },
  ];
  const source = target.map((point) => ({ x: point.x * 2 + 15, y: point.y * 2 - 8 }));
  const transform = similarityTransform(source, target);
  assert.ok(transform);
  for (let i = 0; i < target.length; i++) {
    const moved = apply(transform, source[i]);
    assert.ok(Math.abs(moved.x - target[i].x) < 1e-4);
    assert.ok(Math.abs(moved.y - target[i].y) < 1e-4);
  }
});

test("five face points come from the 68-point landmark set", () => {
  const positions = Array.from({ length: 68 }, (_, index) => ({ x: index, y: index + 0.5 }));
  const points = fivePoints(positions);
  assert.ok(points);
  assert.equal(points[2].x, 30);
  assert.equal(points[3].x, 48);
  assert.equal(points[4].x, 54);
  assert.equal(fivePoints(positions.slice(0, 10)), null);
});
