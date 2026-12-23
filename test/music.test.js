import test from 'node:test';
import assert from 'node:assert/strict';
import { Clock } from '../src/clock.js';
import { Line } from '../src/lines.js';
import { canRing, canRun } from '../src/outline.js';
import { sympathy, tune } from '../src/physics.js';
import { surprise } from '../src/surprise.js';

const drumAt = (x) => (x > 100 && x < 200 ? 'left' : x > 400 && x < 900 ? 'right' : undefined);

test('a line hits each drum it crosses, there and back, on the quarter beat', () => {
  const line = new Line([0, 0, 1140, 0]); // three beats long
  line.plan(drumAt);
  assert.equal(line.beats, 3);
  assert.deepEqual(line.hits.map((h) => h.drum), ['left', 'right', 'right', 'right']);
  assert.equal(line.events.length, 8);
  for (const { beat } of line.events) assert.ok(beat > 0 && beat < 6 && Number.isInteger(beat * 4));
});

test('the mallet is on the skin at the very beat of every hit', () => {
  const line = new Line([0, 0, 500, 300, 1140, 0]);
  line.plan(drumAt);
  for (const { beat, x, y } of line.events) {
    const at = line.malletAt(beat + 60);
    assert.ok(Math.hypot(at.x - x, at.y - y) < 1e-6 && at.up < 1e-9);
  }
});

test('no hit is lost or doubled when time is cut into slices', () => {
  const line = new Line([0, 0, 1140, 0]);
  line.plan(drumAt);
  let found = 0;
  for (let b = 0; b < 60; b += 0.07) found += line.between(b, Math.min(60, b + 0.07)).length;
  assert.equal(found, 8 * 10);
});

test('tempo changes do not make the beat jump', () => {
  const clock = new Clock(60);
  clock.set(10, { running: true });
  assert.equal(clock.beat(14), 4);
  clock.set(14, { bpm: 120 });
  assert.equal(clock.beat(14), 4);
  assert.equal(clock.beat(15), 6);
  assert.equal(clock.timeOf(6), 15);
});

test('tuned drums land on the scale, and tension moves them by semitones', () => {
  for (const k of [0.006, 0.0101, 0.0177, 0.033]) {
    const lambda = [k * k, 2.5 * k * k];
    const pitch = (t) => 69 + 12 * Math.log2(tune(lambda, t).freq[0] / 440);
    const note = pitch({ tension: 0, ring: 0, tuned: true });
    assert.ok(Math.abs(note - Math.round(note)) < 1e-3 && [0, 2, 4, 7, 9].includes(Math.round(note) % 12));
    assert.ok(Math.abs(note - pitch({ tension: 0, ring: 0 })) <= 1.51);
    assert.ok(Math.abs(pitch({ tension: 5, ring: 0, tuned: true }) - note - 5) < 1e-3);
  }
});

test('a drum answers its match and ignores a stranger', () => {
  const answer = sympathy([1, 0, 0.5], [100, 230, 400], [100, 230, 400], 100);
  assert.ok(answer[0] > 0.15 && answer[0] < 0.25 && answer[1] < 0.01 && answer[2] > 0.05);
  assert.equal(sympathy([1], [100], [110, 190], 100), null);
});

test('every surprise fits its table and can be played', () => {
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const [w, h] of [[1700, 900], [980, 1250], [980, 700]]) {
    for (let i = 0; i < 60; i++) {
      const { drums, lines } = surprise(w, h, 0, random);
      assert.ok(drums.length >= 2 && lines.length >= 2);
      assert.ok(drums.every(canRing) && lines.every((line) => canRun(line.poly)), `${w}x${h} #${i}`);
      for (const p of drums) assert.ok(p.every((v, k) => Math.abs(v) <= (k % 2 ? h : w) / 2 + 2), `${w}x${h} #${i}`);
    }
  }
});

test('pinning a line keeps every hit where and when it was', () => {
  const line = new Line([0, 0, 500, 300, 1140, 0]);
  line.plan(drumAt);
  const pinned = line.pinned();
  pinned.plan(drumAt);
  assert.equal(pinned.marks.length, line.hits.length);
  pinned.hits.forEach((hit, i) => {
    assert.ok(Math.hypot(hit.x - line.hits[i].x, hit.y - line.hits[i].y) < 1);
    assert.equal(hit.beat, line.hits[i].beat);
  });
});

test('points can be added, dragged and removed without touching the others', () => {
  const start = new Line([0, 0, 1140, 0], []);
  const { line: one } = start.withMark(300);
  const { line: two, number } = one.withMark(800);
  assert.equal(number, 1);
  assert.equal(one.withMark(100).number, 0);
  const moved = two.bent(two.marks[1], 40, 200);
  moved.plan(drumAt);
  assert.deepEqual(moved.hits.map((h) => [h.x, h.y]), [[300, 0], [840, 200]]);
  assert.deepEqual([...moved.poly.slice(0, 2), ...moved.poly.slice(-2)], [0, 0, 1140, 0]);
  assert.deepEqual(two.poly, [0, 0, 300, 0, 800, 0, 1140, 0], 'the old line is left alone for undo');
  assert.equal(moved.withoutMark(0).marks.length, 1);
  assert.deepEqual(two.bent(0, -50, 10).poly, [-50, 10, 300, 0, 800, 0, 1140, 0]);
});

test('a point over no drum keeps its beat but is silent', () => {
  const line = new Line([0, 0, 300, 0, 1140, 0], [1]);
  line.plan(drumAt);
  assert.equal(line.hits[0].drum, undefined);
  assert.equal(line.events.length, 2);
});

test('crowded points all get a beat of their own', () => {
  let line = new Line([0, 0, 400, 0], []);
  for (let i = 0; i < 12; i++) line = line.withMark(150 + i * 2).line;
  line.plan(drumAt);
  const beats = line.hits.map((h) => h.beat);
  assert.equal(new Set(beats).size, 12);
  assert.ok(beats.every((b, i) => b > 0 && b < line.beats && (!i || b > beats[i - 1])));
});
