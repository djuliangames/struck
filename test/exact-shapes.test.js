import test from 'node:test';
import assert from 'node:assert/strict';
import { solveDrum } from '../src/solver.js';
import { cents, circle, circleWavenumbers, squareWavenumbers } from './helpers.js';

const within = (lambda, exact, limit) => {
  lambda.forEach((l, m) => {
    const error = cents(l, exact[m]);
    assert.ok(Math.abs(error) < limit, `mode ${m + 1} is off by ${error.toFixed(2)} cents`);
  });
};

test('circular drum matches the Bessel zeros, repeated modes included', () => {
  within(solveDrum(circle()).lambda, circleWavenumbers(), 1.5);
});

test('square drum matches its closed form', () => {
  within(solveDrum([0, 0, 1, 0, 1, 1, 0, 1]).lambda, squareWavenumbers(), 1.5);
});

test('turning the square on the grid leaves its pitch alone', () => {
  const c = Math.cos(0.3), s = Math.sin(0.3);
  within(solveDrum([0, 0, c, s, c - s, s + c, -s, c]).lambda, squareWavenumbers(), 2);
});

test('the quick first pass is already close', () => {
  within(solveDrum(circle(), { nodes: 1200, count: 32 }).lambda, circleWavenumbers(), 5);
});
