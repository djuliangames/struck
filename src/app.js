import { Drum } from './drum.js';
import { Line, MAX_MARKS } from './lines.js';
import { Clock } from './clock.js';
import { Sand } from './sand.js';
import { Partials } from './partials.js';
import { Speaker } from './audio.js';
import { SolverPool } from './solver-pool.js';
import { View } from './view.js';
import { canRun, distanceTo, lineFromStroke, outlineFromStroke } from './outline.js';
import { decodeTable, encodeTable } from './link.js';
import { isPair, layPair } from './pair.js';
import { canRecord, Recorder } from './recorder.js';
import { surprise } from './surprise.js';
import { DEFAULT_TUNING, noteName, sympathy } from './physics.js';

const MAX_DRUMS = 16;
const MAX_LINES = 6;
const BOW = 3;
const AHEAD = 0.14; // seconds of hits handed to the audio thread early, so they land on time
const CAPTION = 64; // screen pixels kept clear for the words on the table
const EDGE = 2047;
const HOW = {
  drums: 'Draw a loop to add a drum. Drag a rim to move one. Switch to Lines to send mallets around.',
  lines: 'Draw a line from anywhere, even inside a drum. Tap a line to edit its points.',
};
const EDIT = 'Tap this line to add a point. Drag a point or an end to move it. Remove deletes the line.';
const $ = (id) => document.getElementById(id);

const table = $('table');
const bar = $('partials');
const view = new View(table);
const strip = new Partials(bar);
const speaker = new Speaker();
const pool = new SolverPool();
const tuning = { ...DEFAULT_TUNING };
const clock = new Clock(tuning.tempo);
const pointers = new Map(); // one entry per finger: a stroke, a mallet, or a drum being moved
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const seconds = () => performance.now() / 1000;

let drums = [];
let lines = [];
let chosen = null; // the drum the strip and the readout describe
let chosenLine = null;
let chosenPoint = null; // the number of a hit on the chosen line
let mode = 'drums'; // what drawing makes: 'drums' or 'lines'
let past = []; // earlier tables, for undo
let twins = false; // the table holds exactly the two drums that sound alike
let bowing = null; // { drum, mode } while one partial is held
let flashes = [];
let planned = false; // whether the lines' hits match the drums as they are now
let sentTo = 0; // beats already handed to the audio thread
let shownTo = 0; // beats already shown

// --- The table -------------------------------------------------------------

const snapshot = () => ({ drums, lines, spots: drums.map((drum) => drum.at) });

function setTable(next, { remember = true, before = snapshot() } = {}) {
  if (remember) past = [...past.slice(-39), before];
  for (const drum of drums) if (!next.drums.includes(drum)) speaker.send({ type: 'remove', id: drum.id });
  const added = next.drums.filter((drum) => !drums.includes(drum));
  if (bowing) letGo();
  drums = next.drums;
  lines = next.lines;
  twins = isPair(drums.map((drum) => drum.poly));
  for (const drum of added) if (drum.skin) sendTuning(drum); else solve(drum);
  if (!drums.includes(chosen)) chosen = drums.at(-1) ?? null;
  if (!lines.includes(chosenLine)) chooseLine(null);
  if (!lines.length && clock.running) setPlaying(false);
  $('play').disabled = !lines.length;
  $('undo').disabled = !past.length;
  for (const id of ['clear', 'remove', 'share']) $(id).disabled = !drums.length && !lines.length;
  if (remember) writeAddress();
  replan();
  refresh();
}

function undo() {
  const before = past.pop();
  if (!before) return;
  before.drums.forEach((drum, i) => {
    const [x, y] = before.spots[i];
    if (drum.at[0] !== x || drum.at[1] !== y) drum.move(x - drum.at[0], y - drum.at[1]);
  });
  setTable(before, { remember: false });
  retune(before.tuning);
  writeAddress();
  say('');
}

function removeChosen() {
  if (chosenLine && chosenPoint !== null) {
    swapLine(chosenLine, chosenLine.withoutMark(chosenPoint));
    return say(chosenLine.marks.length ? EDIT : 'No points left on this line. Tap it to add one, or press Remove to delete it.');
  }
  if (chosenLine) setTable({ drums, lines: lines.filter((line) => line !== chosenLine) });
  else if (chosen) setTable({ drums: drums.filter((drum) => drum !== chosen), lines });
  if (!drums.length) say('Draw a loop to make a drum.');
}

function solve(drum) {
  const run = async (quality) => {
    const [x, y] = drum.at;
    const skin = await pool.solve(drum.poly, quality);
    skin.x0 += drum.at[0] - x; // it may have been moved in the meantime
    skin.y0 += drum.at[1] - y;
    drum.setSkin(skin, tuning);
    if (drum.sand) drum.sand.reskin();
    else drum.sand = new Sand(drum, view.scale ** 2);
    if (drums.includes(drum)) { sendTuning(drum); replan(); refresh(); }
  };
  run('quick').then(() => run('full')).catch((error) => {
    console.error(error);
    if (!drum.skin) say('That drum could not be tuned. Undo it and try another shape.');
  });
}

function sendTuning(drum) {
  speaker.send({
    type: 'tune', id: drum.id, freq: drum.freq, decay: drum.decay,
    pan: Math.max(-0.7, Math.min(0.7, drum.centre[0] / 1100)),
  });
}

function showTuning() {
  for (const id of ['tension', 'ring', 'tempo']) $(id).value = tuning[id];
  $('tuned').setAttribute('aria-pressed', tuning.tuned);
}

function retune(change) {
  Object.assign(tuning, change);
  showTuning();
  if (tuning.tempo !== clock.bpm) {
    clock.set(seconds(), { bpm: tuning.tempo });
    resend();
  }
  for (const drum of drums) if (drum.skin) { drum.setTuning(tuning); sendTuning(drum); }
  replan();
  refresh();
  clearTimeout(addressTimer);
  addressTimer = setTimeout(writeAddress, 300);
}

function choose(drum) {
  if (chosen === drum && !chosenLine) return;
  chosen = drum;
  chooseLine(null);
  refresh();
}

function chooseLine(line, point = null) {
  chosenLine = line;
  chosenPoint = point;
  animate();
}

/** Puts an edited line in the old one's place and keeps it chosen. */
function swapLine(old, line, point = null, options) {
  chosenLine = line;
  setTable({ drums, lines: lines.map((l) => (l === old ? line : l)) }, options);
  chooseLine(line, point);
  resend();
}

function setMode(next) {
  mode = next;
  for (const name of ['drums', 'lines']) $(`mode-${name}`).setAttribute('aria-checked', name === mode);
  for (const name of ['drums', 'lines']) $(`mode-${name}`).tabIndex = name === mode ? 0 : -1;
  if (mode === 'drums') chooseLine(null);
  table.style.cursor = 'crosshair';
  animate();
}

// --- Hits ------------------------------------------------------------------

/** A hit, together with whatever it sets ringing in the drums around it. */
function hitParts(drum, x, y, force) {
  const levels = drum.levelsAt(x, y, force);
  const parts = [{ drum, levels }];
  const [cx, cy] = drum.centre;
  for (const other of drums) {
    if (other === drum || !other.skin) continue;
    const [ox, oy] = other.centre;
    const passed = sympathy(levels, drum.freq, other.freq, Math.hypot(ox - cx, oy - cy));
    if (passed) parts.push({ drum: other, levels: passed });
  }
  return parts;
}

function sound(parts, at) {
  for (const { drum, levels } of parts) speaker.send({ type: 'strike', id: drum.id, levels, at });
}

function show(parts, x, y, force) {
  for (const { drum, levels } of parts) drum.kick(levels);
  parts[0].drum.sand.thump(x, y, force);
  flashes.push({ x, y, force, age: 0 });
}

function hit(drum, x, y, force = 1) {
  if (!drum.skin) return;
  drum.lastHit = [x, y];
  strikeAt(drum, x, y, force);
  choose(drum);
}

function strikeAt(drum, x, y, force) {
  const parts = hitParts(drum, x, y, force);
  sound(parts);
  show(parts, x, y, force);
  animate();
}

// --- Mallets on their lines --------------------------------------------------

const replan = () => { planned = false; };

function plan() {
  if (planned) return;
  planned = true;
  for (const line of lines) line.plan((x, y) => view.drumAt(drums, x, y));
}

const partsOf = (event) => (event.parts ??= event.drum?.skin ? hitParts(event.drum, event.x, event.y, event.force) : null);

function setPlaying(running) {
  const now = seconds();
  clock.set(now, { running });
  sentTo = shownTo = clock.beat(now);
  if (!running) speaker.send({ type: 'hush' });
  $('play').textContent = running ? 'Stop' : 'Play';
  animate();
}

/** Takes back hits that were sent early, because the music has changed. */
function resend() {
  speaker.send({ type: 'hush' });
  sentTo = Math.min(sentTo, clock.beat(seconds()));
}

function sendAhead() {
  if (!clock.running || document.hidden) return;
  const now = seconds(), until = clock.beat(now + AHEAD);
  if (!speaker.running) { sentTo = until; return; }
  plan();
  // After a stall, skip what was missed instead of playing it all at once.
  const from = Math.max(sentTo, clock.beat(now) - 0.05);
  for (const line of lines) {
    for (const { event, at } of line.between(from, until)) {
      const parts = partsOf(event);
      if (parts) sound(parts, speaker.timeAt(clock.timeOf(at)));
    }
  }
  sentTo = until;
}

setInterval(sendAhead, 30);

function showHits(now) {
  const beat = clock.beat(now);
  if (clock.running) {
    for (const line of lines) {
      for (const { event } of line.between(Math.max(shownTo, beat - 0.5), beat)) {
        const parts = partsOf(event);
        if (parts) show(parts, event.x, event.y, event.force);
      }
    }
  }
  shownTo = beat;
  return beat;
}

let resume = false;
document.addEventListener('visibilitychange', () => {
  // Nobody wants a hidden tab to keep drumming.
  if (document.hidden) {
    resume = clock.running;
    if (clock.running) setPlaying(false);
  } else if (resume) setPlaying(true);
});

// --- Bowing one partial ------------------------------------------------------

const twinOf = (drum) => (twins ? drums.find((other) => other !== drum) : undefined);

function bow(drum, mode) {
  if (!drum?.skin || (bowing?.drum === drum && bowing.mode === mode)) return;
  if (bowing && bowing.drum !== drum) letGo();
  bowing = { drum, mode };
  strip.mode = mode;
  // Higher notes sound louder to the ear, so ease off as they climb.
  const level = BOW * (drum.freq[0] / drum.freq[mode]) ** 0.4;
  const both = [drum, twinOf(drum)].filter((d) => d?.skin);
  for (const d of both) {
    speaker.send({ type: 'bow', id: d.id, mode, level: level / both.length });
    d.bow(mode, BOW);
  }
  showPitch();
  animate();
}

function letGo() {
  if (!bowing) return;
  bowing = null;
  for (const drum of drums) {
    if (drum.bowed < 0) continue;
    speaker.send({ type: 'bow', id: drum.id, mode: -1, level: 0 });
    drum.bow(-1, 0);
  }
  showPitch();
  animate();
}

// --- What the page says ------------------------------------------------------

function say(text) {
  if ($('note').textContent !== text) $('note').textContent = text;
}

function showPitch() {
  const drum = bowing?.drum ?? chosen;
  const mode = bowing?.mode ?? 0;
  const f = drum?.skin ? drum.freq[mode] : 0;
  $('hz').textContent = f ? `${Math.round(f)} Hz` : '';
  $('name').textContent = f ? (bowing ? `Partial ${mode + 1}, ${noteName(f)}` : `Lowest note ${noteName(f)}`) : '';
  if (!chosen?.skin) return bar.setAttribute('aria-disabled', 'true');
  strip.mode = Math.min(strip.mode, strip.count(chosen) - 1);
  bar.removeAttribute('aria-disabled');
  bar.setAttribute('aria-valuemax', strip.count(chosen));
  bar.setAttribute('aria-valuenow', strip.mode + 1);
  bar.setAttribute('aria-valuetext', `Partial ${strip.mode + 1}, ${Math.round(chosen.freq[strip.mode])} hertz`);
}

function refresh() {
  view.drawStill(drums, chosen);
  showPitch();
  animate();
}

// --- Hands -------------------------------------------------------------------

let greeted = false;

function wake() {
  speaker.wake();
  if (greeted) return;
  greeted = true;
  if (!twins) say(HOW[mode]);
}

/** The drum whose rim is under the pointer. Small drums keep most of their skin for hitting. */
function rimAt(x, y, touch) {
  const near = (touch ? 13 : 8) / view.scale;
  return drums.findLast(({ poly, box }) => {
    const size = Math.min(box.x1 - box.x0, box.y1 - box.y0);
    return distanceTo(poly, x, y, true) < Math.min(near, size * 0.14);
  });
}

/** The mallet point or line end under the pointer, on the chosen line if there is a choice. */
function handleAt(x, y, touch) {
  const near = (touch ? 18 : 11) / view.scale;
  const order = [...lines].sort((a, b) => (b === chosenLine) - (a === chosenLine));
  for (const line of order) {
    let best = null, gap = near;
    line.hits.forEach((hit, point) => {
      const d = Math.hypot(hit.x - x, hit.y - y);
      if (d < gap) { gap = d; best = { line, point }; }
    });
    if (best) return best;
    if (line !== chosenLine) continue;
    for (const corner of [0, line.poly.length / 2 - 1]) {
      if (Math.hypot(line.poly[corner * 2] - x, line.poly[corner * 2 + 1] - y) < near) return { line, corner };
    }
  }
  return null;
}

/** The line passing under the pointer, the chosen one first. */
function lineAt(x, y, touch) {
  const near = (touch ? 16 : 10) / view.scale;
  const close = lines.filter((line) => line.nearest(x, y).distance < near);
  return close.includes(chosenLine) ? chosenLine : close.at(-1) ?? null;
}

table.addEventListener('pointerdown', (event) => {
  if (event.button) return;
  event.preventDefault();
  wake();
  table.setPointerCapture(event.pointerId);
  const [x, y] = view.toTable(event);
  const touch = event.pointerType === 'touch';
  const hold = (held) => { pointers.set(event.pointerId, { touch, ...held }); animate(); };
  plan();
  if (mode === 'lines') {
    const handle = handleAt(x, y, touch);
    if (!handle) return hold({ stroke: [[x, y]] });
    chooseLine(handle.line, handle.point ?? null);
    table.style.cursor = 'grabbing';
    return hold({ ...handle, from: [x, y], shown: handle.line, before: snapshot() });
  }
  const rim = rimAt(x, y, touch);
  if (rim) {
    choose(rim);
    table.style.cursor = 'grabbing';
    return hold({ drag: rim, from: [x, y], start: rim.at, before: snapshot() });
  }
  const drum = view.drumAt(drums, x, y);
  if (drum) hit(drum, x, y);
  hold(drum ? { mallet: [x, y] } : { stroke: [[x, y]], drum: true });
});

function cursorAt(x, y) {
  if (mode === 'lines') return handleAt(x, y) ? 'grab' : lineAt(x, y) ? (lineAt(x, y) === chosenLine ? 'copy' : 'pointer') : 'crosshair';
  return rimAt(x, y) ? 'grab' : view.drumAt(drums, x, y) ? 'pointer' : 'crosshair';
}

table.addEventListener('pointermove', (event) => {
  const held = pointers.get(event.pointerId);
  if (!held) {
    table.style.cursor = cursorAt(...view.toTable(event));
    return;
  }
  if (held.drag) return dragTo(held, ...view.toTable(event));
  if (held.line) return bendTo(held, ...view.toTable(event));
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

/** Drags a mallet point, or an end of a line, and takes the line along. */
function bendTo(held, x, y) {
  if (!lines.includes(held.shown)) return;
  let dx = x - held.from[0], dy = y - held.from[1];
  if (!held.moved && Math.hypot(dx, dy) * view.scale < 5) return;
  held.moved = true;
  // Always bend the line as it was when grabbed, so that nothing drifts.
  held.base ??= held.point === undefined ? held.line : held.line.pinned();
  const corner = held.corner ?? held.base.marks[held.point];
  const at = held.base.poly.slice(corner * 2, corner * 2 + 2);
  dx = Math.max(-EDGE, Math.min(EDGE, at[0] + dx)) - at[0];
  dy = Math.max(-EDGE, Math.min(EDGE, at[1] + dy)) - at[1];
  const line = held.base.bent(corner, dx, dy);
  if (!canRun(line.poly)) return;
  lines = lines.map((l) => (l === held.shown ? line : l));
  held.shown = line;
  chooseLine(line, held.point ?? null);
  replan();
}

function dragTo(held, x, y) {
  const { drag, from, start } = held;
  if (!drums.includes(drag)) return;
  const { x0, y0, x1, y1 } = drag.box;
  const clamp = (d, low, high) => Math.max(-EDGE - low, Math.min(EDGE - high, d));
  const dx = clamp(Math.round(start[0] + x - from[0]) - drag.at[0], x0, x1);
  const dy = clamp(Math.round(start[1] + y - from[1]) - drag.at[1], y0, y1);
  if (!dx && !dy) return;
  held.moved = true;
  drag.move(dx, dy);
  replan();
  refresh();
}

function release(event) {
  const held = pointers.get(event.pointerId);
  pointers.delete(event.pointerId);
  if (held?.drag) {
    table.style.cursor = 'grab';
    if (held.moved && drums.includes(held.drag)) {
      sendTuning(held.drag); // its place in the stereo picture has changed
      resend();
      setTable({ drums, lines }, { before: held.before });
    }
  }
  if (held?.line && lines.includes(held.shown)) {
    table.style.cursor = 'grab';
    if (held.moved) swapLine(held.shown, held.shown, held.point, { before: held.before });
    say(held.point === undefined ? EDIT : 'Drag this point to move it. Remove deletes it.');
  }
  animate();
  return held;
}

table.addEventListener('pointerup', (event) => {
  speaker.wake();
  const held = release(event);
  if (held?.stroke) {
    const [x, y] = held.stroke[0];
    const tapped = held.stroke.every((p) => Math.hypot(p[0] - x, p[1] - y) * view.scale < 8);
    if (tapped) tap(x, y, held);
    else if (held.drum) finishDrum(held.stroke);
    else finishLine(held.stroke);
  } else if (held?.point !== undefined && !held.moved) {
    // A tap on a point plays it, so you can hear what you have picked.
    const { x, y, drum } = held.line.hits[held.point] ?? {};
    if (drum?.skin) strikeAt(drum, x, y, 0.8);
  }
});
table.addEventListener('pointercancel', release);

function tap(x, y, { touch, drum: drawingDrums }) {
  const line = lineAt(x, y, touch);
  if (drawingDrums) return say(line ? 'Switch to Lines to edit that line.' : HOW.drums);
  if (line && line === chosenLine) return addPoint(line, x, y);
  if (line) {
    chooseLine(line);
    return say(EDIT);
  }
  const drum = view.drumAt(drums, x, y);
  if (drum) hit(drum, x, y);
  else { chooseLine(null); say(HOW.lines); }
}

function addPoint(line, x, y) {
  if (line.pinned().marks.length >= MAX_MARKS) return say(`A line can hold ${MAX_MARKS} points.`);
  const added = line.withMark(line.nearest(x, y).s);
  swapLine(line, added.line, added.number);
  const [px, py] = added.line.pointAt(added.line.reach[added.line.marks[added.number]]);
  const drum = view.drumAt(drums, px, py);
  if (drum?.skin) strikeAt(drum, px, py, 0.8);
  say(drum ? 'Point added. Drag it to move it, or press Remove to delete it.' : 'Point added, but it is over no drum, so it is silent. Drag it onto one.');
}

function finishDrum(stroke) {
  const poly = outlineFromStroke(stroke);
  if (!poly) return say('That loop is too thin to ring. Draw a wider one, or switch to Lines for a mallet.');
  if (drums.length >= MAX_DRUMS) return say(`The table is full at ${MAX_DRUMS} drums. Remove one to make room.`);
  const drum = new Drum(poly);
  chosen = drum;
  setTable({ drums: [...drums, drum], lines });
  say(lines.length ? '' : 'Now switch to Lines and draw across your drums. A mallet will play them.');
}

function finishLine(stroke) {
  const poly = lineFromStroke(stroke);
  if (!poly) return say('That line is too short. Draw a longer one.');
  if (lines.length >= MAX_LINES) return say(`There is room for ${MAX_LINES} lines. Tap one and remove it first.`);
  const line = new Line(poly);
  setTable({ drums, lines: [...lines, line] });
  chooseLine(line);
  if (!clock.running) setPlaying(true);
  plan();
  say(line.hits.length ? EDIT : 'This line misses every drum. Drag an end over one, or tap the line to add points.');
}

// --- Buttons and keys ----------------------------------------------------------

let bowTimer = 0;

bar.addEventListener('pointerdown', (event) => {
  if (event.button || !chosen?.skin) return;
  wake();
  clearTimeout(bowTimer);
  bar.setPointerCapture(event.pointerId);
  bow(chosen, strip.nearest(chosen, event.clientX));
});
bar.addEventListener('pointermove', (event) => {
  if (bar.hasPointerCapture(event.pointerId) && bowing) bow(bowing.drum, strip.nearest(bowing.drum, event.clientX));
});
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  bar.addEventListener(type, () => { speaker.wake(); letGo(); });
}
bar.addEventListener('keydown', (event) => {
  if (!chosen?.skin) return;
  const last = strip.count(chosen) - 1;
  const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, Home: -last, End: last, ' ': 0, Enter: 0 }[event.key];
  if (step === undefined) return;
  event.preventDefault();
  wake();
  bow(chosen, Math.max(0, Math.min(last, strip.mode + step)));
  clearTimeout(bowTimer);
  bowTimer = setTimeout(letGo, 2500);
});
bar.addEventListener('blur', letGo);

$('undo').addEventListener('click', undo);
$('remove').addEventListener('click', removeChosen);
$('question').addEventListener('click', answerKac);
$('mode-drums').addEventListener('click', () => { setMode('drums'); say(HOW.drums); });
$('mode-lines').addEventListener('click', () => { setMode('lines'); say(HOW.lines); });
$('modes').addEventListener('keydown', (event) => {
  if (!event.key.startsWith('Arrow')) return;
  event.preventDefault();
  const next = $(mode === 'drums' ? 'mode-lines' : 'mode-drums');
  next.click();
  next.focus();
});
$('clear').addEventListener('click', () => {
  setTable({ drums: [], lines: [] });
  setMode('drums');
  say('Draw a loop to make a drum.');
});
$('play').addEventListener('click', () => { wake(); setPlaying(!clock.running); });
$('tuned').addEventListener('click', () => retune({ tuned: !tuning.tuned }));
$('surprise').addEventListener('click', () => {
  wake();
  const found = makeUp();
  const before = { ...snapshot(), tuning: { ...tuning } };
  layOut(found, { before });
  retune({ ...found.tuning, tuned: true });
  say(HOW[mode]);
  setPlaying(true);
});
for (const id of ['tension', 'ring', 'tempo']) $(id).addEventListener('input', (event) => retune({ [id]: +event.target.value }));

const recorder = new Recorder(table, speaker, (saved) => {
  $('record').textContent = 'Record';
  $('record').classList.remove('live');
  say(saved ? 'Your clip is in your downloads.' : 'Nothing was recorded.');
});
$('record').hidden = !canRecord;
$('record').addEventListener('click', () => {
  wake();
  if (recorder.active) return recorder.stop();
  if (!speaker.running) return say('Sound is still waking up. Press Record once more.');
  try {
    recorder.start();
  } catch (error) {
    console.error(error);
    recorder.active = null;
    return say('This browser could not record the table.');
  }
  if (lines.length && !clock.running) setPlaying(true);
  $('record').textContent = 'Save';
  $('record').classList.add('live');
  say('Recording, for up to a minute. Press Save when you are done.');
  animate();
});

$('share').addEventListener('click', async () => {
  writeAddress();
  const url = location.href;
  try {
    if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ title: 'Struck', url });
    else {
      await navigator.clipboard.writeText(url);
      say('Link copied. It holds your whole table, beat and all.');
    }
  } catch (error) {
    if (error.name !== 'AbortError') say('Copy the address of this page to share your table.');
  }
});

let typed = '';
addEventListener('keydown', (event) => {
  if ((event.metaKey || event.ctrlKey) && !event.shiftKey && event.key.toLowerCase() === 'z') {
    event.preventDefault();
    return undo();
  }
  if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || event.repeat) return;
  const drum = /^[1-9]$/.test(event.key) ? drums[event.key - 1] : null;
  if (drum?.skin) {
    wake();
    hit(drum, ...(drum.lastHit ?? drum.sweetSpot));
  } else if (event.key === 'Delete' || event.key === 'Backspace') removeChosen();
  else if (event.key === 'Escape') { chooseLine(null); say(''); }
  else if (event.key === ' ' && !event.target.closest?.('button, input') && lines.length) {
    event.preventDefault();
    wake();
    setPlaying(!clock.running);
  }
  if (event.key.length === 1) typed = (typed + event.key.toLowerCase()).slice(-3);
  if (typed === 'kac') { typed = ''; answerKac(); }
});

speaker.onfail = () => say('This browser could not start sound. You can still see the drums move.');

// --- Whole tables ----------------------------------------------------------------

let addressTimer = 0;

/** Keeps the address in step with the table. */
function writeAddress() {
  clearTimeout(addressTimer);
  const packed = encodeTable({ drums: drums.map((d) => d.poly), lines }, tuning);
  history.replaceState(null, '', packed ? `#${packed}` : location.pathname + location.search);
}

function layOut(found, options) {
  setTable({ drums: found.drums.map((poly) => new Drum(poly)), lines: found.lines.map(({ poly, marks }) => new Line(poly, marks)) }, options);
}

function readAddress(options) {
  const found = decodeTable(location.hash, MAX_DRUMS, MAX_LINES);
  if (!found) return false;
  Object.assign(tuning, found.tuning);
  showTuning();
  clock.set(seconds(), { bpm: tuning.tempo });
  layOut(found, options);
  view.fit([...drums, ...lines]);
  refresh();
  return true;
}

addEventListener('hashchange', () => {
  if (!readAddress()) return say('That link does not hold a table.');
  say('');
  if (lines.length) setPlaying(true);
});

/** The free part of the table, in table units, with nothing on it. */
function room(margin) {
  view.fit([]);
  const { width, height } = table.getBoundingClientRect();
  const k = view.scale;
  return [(width - margin * 2) / k, (height - CAPTION - margin) / k, (CAPTION - margin) / 2 / k];
}

const makeUp = (random) => surprise(...room(14), random);

/** Mark Kac's question, answered by two drums that differ only in shape. */
function answerKac() {
  const [width, height, lift] = room(20);
  layOut({ drums: layPair(width, height, lift), lines: [] });
  say('Not always. These two drums share every frequency. Hit one and the other answers, or hold a tick below.');
}

// --- Motion ------------------------------------------------------------------------

let frame = 0;
let lastTime = 0;
let turn = 0;
let share = 1; // redraw each skin once every this many frames
let cost = 0;

function animate() {
  if (!frame) {
    lastTime = 0;
    frame = requestAnimationFrame(tick);
  }
}

function tick(now) {
  const began = performance.now();
  const dt = lastTime ? Math.min(0.05, (now - lastTime) / 1000) : 1 / 60;
  lastTime = now;
  turn++;
  plan();
  const beat = showHits(seconds());
  let busy = clock.running || flashes.length > 0 || Boolean(recorder.active);
  drums.forEach((drum, i) => {
    if (!drum.skin) return;
    const moving = drum.step(dt);
    if (moving) busy = true;
    drum.moving = moving && !calm.matches;
    if (drum.sand.pour(dt, calm.matches)) busy = true;
    drum.late = Math.min(0.1, (drum.late ?? 0) + dt);
    if (!moving || (turn + i) % share) return;
    if (drum.moving) drum.shade();
    drum.sand.step(drum.late);
    drum.late = 0;
  });
  for (const flash of flashes) flash.age += dt * 3.2;
  flashes = flashes.filter((flash) => flash.age < 1);
  view.draw({
    drums, lines, chosenLine, chosenPoint, beat, flashes, editing: mode === 'lines',
    strokes: [...pointers.values()].flatMap((p) => (p.stroke ? [{ points: p.stroke, drum: p.drum }] : [])),
  });
  recorder.frame();
  const shown = bowing?.drum ?? chosen;
  strip.draw(shown, twinOf(shown));
  // On a slower machine, let the skins take turns so that the hits stay on time.
  cost += (performance.now() - began - cost) * 0.05;
  if (cost > 10 && share < 4) { share++; cost = 7; } else if (cost < 3 && share > 1) { share--; cost = 5; }
  frame = busy ? requestAnimationFrame(tick) : 0;
}

// --- Start ---------------------------------------------------------------------------

/** Plain numbers in place of chance, so everyone first meets the same table. */
function fixed(seed) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

if (readAddress({ remember: false })) say(lines.length ? 'Tap anywhere for sound.' : 'Tap the drums. Draw a loop to add your own.');
else {
  const lost = location.hash.length > 1;
  const found = makeUp(fixed(1966));
  Object.assign(tuning, found.tuning);
  showTuning();
  clock.set(seconds(), { bpm: tuning.tempo });
  layOut(found, { remember: false });
  say(lost ? 'That link does not hold a table, so here is a fresh one. Tap anywhere for sound.' : 'Tap anywhere for sound.');
}
if (lines.length && !calm.matches) setPlaying(true);
new ResizeObserver(() => { view.fit([...drums, ...lines]); strip.fit(); refresh(); }).observe(table);
