import test from 'node:test';
import assert from 'node:assert/strict';
import { filledArea, insideSpans, solveDrum } from '../src/solver.js';
import { circle, cents } from './helpers.js';

const close = (a, b, eps) => assert.ok(Math.abs(a - b) < eps, `${a} vs ${b}`);

test('area counts overlaps once', () => {
  close(filledArea(circle(2)), 4 * Math.PI, 0.01);
  const twice = [...circle(1), ...circle(1)];
  close(filledArea(twice), Math.PI, 0.01);
});

test('inside spans follow the nonzero rule on a figure eight', () => {
  const eight = [0, 0, 2, 2, 2, 0, 0, 2];
  assert.equal(insideSpans(eight, 1, 0.5).length, 4);
  close(filledArea(eight), 2, 0.02);
});

test('pitch falls in proportion as a drum grows', () => {
  const small = solveDrum(circle(1), { nodes: 1200, count: 16 }).lambda;
  const large = solveDrum(circle(2), { nodes: 1200, count: 16 }).lambda;
  small.forEach((l, m) => close(cents(l, 2 * Math.sqrt(large[m])), 0, 0.01));
});

test('awkward outlines still give finite, rising frequencies', () => {
  const spiral = [];
  for (let i = 0; i <= 120; i++) { const t = i / 12; spiral.push((20 + 14 * t) * Math.cos(t), (20 + 14 * t) * Math.sin(t)); }
  for (let i = 120; i >= 0; i--) { const t = i / 12; spiral.push((50 + 14 * t) * Math.cos(t), (50 + 14 * t) * Math.sin(t)); }
  const shapes = { spiral, eight: [0, 0, 200, 200, 200, 0, 0, 200], sliver: [0, 0, 900, 0, 900, 12, 0, 12], spike: [0, 0, 500, 3, 0, 60] };
  for (const [name, poly] of Object.entries(shapes)) {
    const { lambda, shapes: u } = solveDrum(poly, { nodes: 1200, count: 32 });
    assert.equal(lambda.length, 32, name);
    lambda.forEach((l, m) => assert.ok(l > 0 && Number.isFinite(l) && (!m || l > lambda[m - 1] * 0.999), `${name} mode ${m + 1}`));
    assert.ok(u.every(Number.isFinite), name);
  }
});
