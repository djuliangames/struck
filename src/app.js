import { Drum } from './drum.js';
import { Speaker } from './audio.js';
import { SolverPool } from './solver-pool.js';
import { View } from './view.js';
import { outlineFromStroke } from './outline.js';
import { DEFAULT_TUNING, noteName } from './physics.js';

const MAX_DRUMS = 16;
const $ = (id) => document.getElementById(id);

const view = new View($('table'));
const speaker = new Speaker();
const pool = new SolverPool();
const tuning = { ...DEFAULT_TUNING };
const pointers = new Map(); // one entry per finger: a stroke being drawn, or a mallet
const calm = matchMedia('(prefers-reduced-motion: reduce)');

let drums = [];
let chosen = null;
let past = []; // earlier tables, for undo
let frame = 0;
let lastTime = 0;

// --- The table -------------------------------------------------------------

function setTable(next, { remember = true } = {}) {
  if (remember) past = [...past.slice(-39), drums];
  for (const drum of drums) if (!next.includes(drum)) speaker.send({ type: 'remove', id: drum.id });
  const added = next.filter((drum) => !drums.includes(drum));
  drums = next;
  for (const drum of added) if (drum.skin) sendTuning(drum); else solve(drum);
  if (!drums.includes(chosen)) chosen = drums.at(-1) ?? null;
  $('undo').disabled = !past.length;
  $('clear').disabled = !drums.length;
  refresh();
}

function solve(drum) {
  const accept = (skin) => {
    drum.setSkin(skin, tuning);
    if (drums.includes(drum)) { sendTuning(drum); refresh(); }
  };
  pool.solve(drum.poly, 'quick').then(accept).then(() => pool.solve(drum.poly, 'full')).then(accept).catch((error) => {
    console.error(error);
    if (!drum.skin) say('That drum could not be tuned. Undo it and try another shape.');
  });
}

function sendTuning(drum) {
  const centre = (drum.box.x0 + drum.box.x1) / 2;
  speaker.send({
    type: 'tune', id: drum.id, freq: drum.freq, decay: drum.decay,
    pan: Math.max(-0.6, Math.min(0.6, centre / 1200)),
  });
}

function retune() {
  tuning.tension = +$('tension').value;
  tuning.ring = +$('ring').value;
  for (const drum of drums) if (drum.skin) { drum.setTuning(tuning); sendTuning(drum); }
  refresh();
}

function choose(drum) {
  if (chosen === drum) return;
  chosen = drum;
  refresh();
}

function hit(drum, x, y, force = 1) {
  if (!drum.skin) return;
  speaker.send({ type: 'strike', id: drum.id, levels: drum.strike(x, y, force) });
  choose(drum);
  animate();
}

// --- What the page says ----------------------------------------------------

function say(text) {
  if ($('note').textContent !== text) $('note').textContent = text;
}

function showPitch() {
  const f = chosen?.skin ? chosen.freq[0] : 0;
  $('hz').textContent = f ? `${Math.round(f)} Hz` : '';
  $('name').textContent = f ? `Lowest note ${noteName(f)}` : '';
}

function refresh() {
  view.drawStill(drums, chosen);
  showPitch();
  animate();
}

// --- Hands -----------------------------------------------------------------

const table = $('table');

table.addEventListener('pointerdown', (event) => {
  if (event.button) return;
  event.preventDefault();
  speaker.wake();
  table.setPointerCapture(event.pointerId);
  const [x, y] = view.toTable(event);
  const drum = view.drumAt(drums, x, y);
  if (drum) hit(drum, x, y);
  pointers.set(event.pointerId, drum ? { mallet: [x, y] } : { stroke: [[x, y]] });
  animate();
});

table.addEventListener('pointermove', (event) => {
  const held = pointers.get(event.pointerId);
  if (!held) {
    const [x, y] = view.toTable(event);
    table.style.cursor = view.drumAt(drums, x, y) ? 'pointer' : 'crosshair';
    return;
  }
  const moves = event.getCoalescedEvents?.() ?? [];
  for (const move of moves.length ? moves : [event]) {
    const [x, y] = view.toTable(move);
    const last = held.mallet ?? held.stroke.at(-1);
    const gone = Math.hypot(x - last[0], y - last[1]);
    if (held.stroke) {
      if (gone * view.scale > 2) held.stroke.push([x, y]);
    } else if (gone > 45) {
      // Sliding across the skins plays a run of lighter hits.
      held.mallet = [x, y];
      const drum = view.drumAt(drums, x, y);
      if (drum) hit(drum, x, y, 0.55);
    }
  }
  animate();
});

table.addEventListener('pointerup', (event) => {
  speaker.wake();
  const held = pointers.get(event.pointerId);
  pointers.delete(event.pointerId);
  if (held?.stroke) finishStroke(held.stroke);
  animate();
});

table.addEventListener('pointercancel', (event) => {
  pointers.delete(event.pointerId);
  animate();
});

function finishStroke(stroke) {
  const poly = outlineFromStroke(stroke);
  if (!poly) return say(stroke.length < 8 ? 'Draw a loop here to make a drum.' : 'Too thin to ring. Draw a wider loop.');
  if (drums.length >= MAX_DRUMS) return say(`The table is full at ${MAX_DRUMS} drums. Undo or clear to make room.`);
  const drum = new Drum(poly);
  chosen = drum;
  setTable([...drums, drum]);
  say('');
}

$('undo').addEventListener('click', () => {
  const before = past.pop();
  if (before) setTable(before, { remember: false });
});

$('clear').addEventListener('click', () => {
  setTable([]);
  say('Draw a loop to make a drum.');
});

$('tension').addEventListener('input', retune);
$('ring').addEventListener('input', retune);
speaker.onfail = () => say('This browser could not start sound. You can still see the drums move.');

// --- Motion ----------------------------------------------------------------

function animate() {
  if (!frame) {
    lastTime = 0;
    frame = requestAnimationFrame(tick);
  }
}

function tick(now) {
  const dt = lastTime ? Math.min(0.05, (now - lastTime) / 1000) : 1 / 60;
  lastTime = now;
  let busy = false;
  for (const drum of drums) {
    if (!drum.skin) continue;
    const moving = drum.step(dt);
    if (moving) busy = true;
    drum.moving = moving && !calm.matches;
    if (drum.moving) drum.shade();
  }
  view.draw(drums, [...pointers.values()].flatMap((p) => (p.stroke ? [p.stroke] : [])));
  frame = busy ? requestAnimationFrame(tick) : 0;
}

// --- Start -----------------------------------------------------------------

function starterDrum() {
  const poly = [];
  for (let i = 0; i < 90; i++) {
    const t = (i / 90) * 2 * Math.PI;
    const r = 235 * (1 + 0.17 * Math.cos(2 * t + 0.6) + 0.13 * Math.cos(3 * t - 1) + 0.05 * Math.cos(5 * t));
    poly.push(Math.round(r * Math.cos(t)), Math.round(r * Math.sin(t)));
  }
  return new Drum(poly);
}

setTable([starterDrum()], { remember: false });
say('Tap the drum. Draw a loop beside it to make another.');
new ResizeObserver(() => { view.fit(drums); refresh(); }).observe(table);
