import test from 'node:test';
import assert from 'node:assert/strict';
import { solveDrum } from '../src/solver.js';
import { strikeLevels, tune } from '../src/physics.js';
import { circle } from './helpers.js';

const RATE = 48000;
let Resonator;
globalThis.sampleRate = RATE;
globalThis.currentTime = 0;
globalThis.AudioWorkletProcessor = class { port = {}; };
globalThis.registerProcessor = (_, type) => { Resonator = type; };
await import('../src/resonator.js');

function machine() {
  const r = new Resonator();
  return {
    send: (data) => r.port.onmessage({ data }),
    play(seconds) {
      const blocks = Math.ceil((seconds * RATE) / 128), out = new Float32Array(blocks * 128);
      for (let b = 0; b < blocks; b++) {
        const left = new Float32Array(128), right = new Float32Array(128);
        r.process([], [[left, right]]);
        currentTime += 128 / RATE;
        for (let i = 0; i < 128; i++) out[b * 128 + i] = left[i] + right[i];
      }
      return out;
    },
    drums: r.drums,
  };
}

const loudness = (x) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
const strengthAt = (x, f) => {
  let c = 0, s = 0;
  for (let i = 0; i < x.length; i++) { c += x[i] * Math.cos((2 * Math.PI * f * i) / RATE); s += x[i] * Math.sin((2 * Math.PI * f * i) / RATE); }
  return Math.hypot(c, s) / x.length;
};

const skin = solveDrum(circle(200), { nodes: 1200, count: 32 });
const { freq, decay } = tune(skin.lambda, { tension: 0, ring: 0 });

test('a centre hit rings at the drum’s own frequency, then dies away', () => {
  const m = machine();
  m.send({ type: 'tune', id: 1, freq, decay, pan: 0 });
  m.send({ type: 'strike', id: 1, levels: strikeLevels(skin, 0, 0) });
  const x = m.play(0.5);
  assert.ok(x.every(Number.isFinite));
  assert.ok(Math.abs(x[0]) < 0.2 * Math.max(...x), 'starts without a click');
  assert.ok(strengthAt(x, freq[0]) > 5 * strengthAt(x, freq[0] * 1.25));
  m.play(5);
  assert.equal(loudness(m.play(0.05)), 0);
});

test('a bowed partial holds steady and stops when let go', () => {
  const m = machine();
  m.send({ type: 'tune', id: 1, freq, decay, pan: 0 });
  m.send({ type: 'bow', id: 1, mode: 5, level: 3 });
  m.play(0.5);
  const a = loudness(m.play(0.2)), b = loudness(m.play(0.2));
  assert.ok(a > 1 && Math.abs(a / b - 1) < 0.02, `${a} ${b}`);
  m.send({ type: 'bow', id: 1, mode: -1, level: 0 });
  m.play(4);
  assert.equal(loudness(m.play(0.05)), 0);
});

test('a strike sent early waits for its moment, unless hushed', () => {
  const m = machine();
  m.send({ type: 'tune', id: 1, freq, decay, pan: 0 });
  const levels = strikeLevels(skin, 0, 0);
  m.send({ type: 'strike', id: 1, levels, at: currentTime + 0.1 });
  assert.equal(loudness(m.play(0.09)), 0);
  assert.ok(loudness(m.play(0.05)) > 0.1);
  m.play(5);
  m.send({ type: 'strike', id: 1, levels, at: currentTime + 0.1 });
  m.send({ type: 'hush' });
  assert.equal(loudness(m.play(0.3)), 0);
});

test('removing a ringing drum fades it out and forgets it', () => {
  const m = machine();
  m.send({ type: 'tune', id: 1, freq, decay, pan: 0 });
  m.send({ type: 'strike', id: 1, levels: strikeLevels(skin, 50, 0) });
  m.play(0.05);
  m.send({ type: 'remove', id: 1 });
  m.play(1);
  assert.equal(m.drums.size, 0);
});
