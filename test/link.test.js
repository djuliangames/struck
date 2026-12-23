import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeTable, encodeTable } from '../src/link.js';
import { Line } from '../src/lines.js';
import { lineFromStroke, outlineFromStroke } from '../src/outline.js';
import { isPair, layPair } from '../src/pair.js';

const loop = (r, cx = 0, cy = 0) => Array.from({ length: 200 }, (_, i) => [cx + r * Math.cos(i / 32), cy + r * Math.sin(i / 32)]);

const setup = { tension: -7, ring: 4, tempo: 132, tuned: true };

test('a table survives the trip through a link unchanged', () => {
  const drums = [outlineFromStroke(loop(200)), outlineFromStroke(loop(60, -900, 412))];
  const lines = [{ poly: lineFromStroke([[-900, 400], [-200, 90], [150, -300]]), marks: null }];
  assert.deepEqual(decodeTable('#' + encodeTable({ drums, lines }, setup)), { drums, lines, tuning: setup });
  assert.deepEqual(decodeTable(encodeTable({ drums: [], lines }, setup)).lines, lines);
});

test('links from the first version still open, sounding as they did', () => {
  const drum = outlineFromStroke(loop(200));
  const old = 'v1.5.-3.' + encodeTable({ drums: [drum] }, setup).split('.')[5].slice(1);
  assert.deepEqual(decodeTable(old), { drums: [drum], lines: [], tuning: { tension: 5, ring: -3, tempo: 96, tuned: false } });
});

test('broken or hostile links are refused, not guessed at', () => {
  const good = encodeTable({ drums: [outlineFromStroke(loop(200))] }, setup);
  assert.ok(decodeTable(good));
  const drum = good.split('.')[5], head = 'v2.0.0.96.1.';
  assert.ok(decodeTable(head + drum));
  for (const bad of ['', '#', 'about', 'v3.0.0.96.1.' + drum, good.slice(0, -1), 'v2.x.0.96.1.' + drum, head, head + 'd', head + 'x' + drum.slice(1), head + 'mAAAA', head + 'd<b>', head + 'd' + drum.slice(1).repeat(20), 'v2.0.0.96.1' + ('.' + drum).repeat(17)]) {
    assert.equal(decodeTable(bad), null, bad.slice(0, 30));
  }
  assert.equal(decodeTable('v2.99.-99.999.1.' + drum).tuning.tempo, 180);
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
    assert.ok(isPair(decodeTable(encodeTable({ drums: pair }, setup)).drums));
    assert.ok(!isPair([pair[0], pair[0]]));
  }
});

test('a line has to go somewhere', () => {
  assert.equal(lineFromStroke([[0, 0], [40, 0]]), null);
  assert.ok(lineFromStroke(loop(200)), 'a line may close on itself');
});

test('points set by hand travel with their line, and bad ones are refused', () => {
  const line = new Line([0, 0, 400, 0, 800, 100]).withMark(200).line.withMark(600).line;
  const text = encodeTable({ drums: [], lines: [line] }, setup);
  assert.deepEqual(decodeTable(text).lines, [{ poly: line.poly, marks: line.marks }]);
  const silent = encodeTable({ drums: [], lines: [line.withoutMark(0).withoutMark(0)] }, setup);
  assert.deepEqual(decodeTable(silent).lines[0].marks, []);
  const head = text.split('~')[0];
  for (const bad of ['~A', '~AC~AC', '~ACAB', '~ABAB', '~zz', '~<>', '~' + 'AB'.repeat(80)]) {
    const read = decodeTable(head + bad);
    assert.ok(read === null || bad === '~AC~AC', bad);
  }
});
