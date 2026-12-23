import test from 'node:test';
import assert from 'node:assert/strict';
import { solveDrum } from '../src/solver.js';
import { PAIR } from '../src/pair.js';
import { cents } from './helpers.js';

test('the two Gordon-Webb-Wolpert drums sound the same, and match published values', () => {
  const [a, b] = PAIR.map((p) => solveDrum(p).lambda);
  a.forEach((l, m) => {
    const gap = cents(l, Math.sqrt(b[m]));
    assert.ok(Math.abs(gap) < 5, `mode ${m + 1} differs by ${gap.toFixed(2)} cents`);
  });
  // Driscoll, "Eigenmodes of isospectral drums" (1997), for triangles twice this size.
  const published = [2.53794, 3.65551, 5.17556, 6.53756, 7.24808, 9.20929, 10.59699, 11.5414, 12.33701];
  published.forEach((l, m) => assert.ok(Math.abs(cents(a[m] / 4, Math.sqrt(l))) < 5, `mode ${m + 1}`));
});
