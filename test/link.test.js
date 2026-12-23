import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeTable, encodeTable } from '../src/link.js';
import { outlineFromStroke } from '../src/outline.js';
import { isPair, layPair } from '../src/pair.js';

const loop = (r, cx = 0, cy = 0) => Array.from({ length: 200 }, (_, i) => [cx + r * Math.cos(i / 32), cy + r * Math.sin(i / 32)]);

test('a table survives the trip through a link unchanged', () => {
  const outlines = [outlineFromStroke(loop(200)), outlineFromStroke(loop(60, -900, 412))];
  const tuning = { tension: -7, ring: 4 };
  assert.deepEqual(decodeTable('#' + encodeTable(outlines, tuning)), { outlines, tuning });
});

test('broken or hostile links are refused, not guessed at', () => {
  const good = encodeTable([outlineFromStroke(loop(200))], { tension: 0, ring: 0 });
  assert.ok(decodeTable(good));
  const drum = good.split('.')[3];
  for (const bad of ['', '#', 'about', 'v2.0.0.' + drum, good.slice(0, -1), 'v1.x.0.' + drum, 'v1.0.0.', 'v1.0.0.AAAA', 'v1.0.0.<b>', 'v1.0.0.' + drum.repeat(20), 'v1.0.0' + ('.' + drum).repeat(17)]) {
    assert.equal(decodeTable(bad), null, bad.slice(0, 30));
  }
  assert.equal(decodeTable('v1.99.-99.' + drum).tuning.tension, 12);
});

test('strokes that enclose nothing are not drums', () => {
  assert.equal(outlineFromStroke([[0, 0]]), null);
  assert.equal(outlineFromStroke(loop(10)), null);
  assert.equal(outlineFromStroke(Array.from({ length: 100 }, (_, i) => [i * 8, i * 3])), null);
});

test('outlines stay small and inside what a link can hold', () => {
  const wild = Array.from({ length: 3000 }, (_, i) => [3000 * Math.cos(i / 480) * (1 + 0.1 * Math.sin(i / 5)), 900 * Math.sin(i / 480)]);
  const poly = outlineFromStroke(wild);
  assert.ok(poly.length <= 240);
  assert.ok(poly.every((v) => v >= -2047 && v <= 2047));
});

test('the pair is recognised on wide and tall tables, also after sharing', () => {
  for (const [w, h] of [[1700, 1000], [1000, 1600]]) {
    const pair = layPair(w, h);
    assert.ok(pair.every((p) => p.every((v, k) => Math.abs(v) <= (k % 2 ? h : w) / 2)));
    assert.ok(isPair(decodeTable(encodeTable(pair, { tension: 0, ring: 0 })).outlines));
    assert.ok(!isPair([pair[0], pair[0]]));
  }
});
