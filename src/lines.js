// A line drawn on the table is a track for a mallet. It runs to the far end and
// back, hitting the drums it crosses. The drawing decides the rhythm: a longer
// line takes more beats, and each hit is pulled to the nearest quarter beat.

import { bounds } from './solver.js';

const UNITS_PER_BEAT = 380;
const SPACING = 210; // a crossing longer than this gets more than one hit
const LENGTHS = [1, 2, 3, 4, 6, 8, 12, 16];
const GRID = 4; // hits per beat, at most

let nextId = 1;

export class Line {
  constructor(poly) {
    this.id = nextId++;
    this.poly = poly;
    this.box = bounds(poly);
    this.reach = [0];
    for (let i = 2; i < poly.length; i += 2) {
      this.reach.push(this.reach.at(-1) + Math.hypot(poly[i] - poly[i - 2], poly[i + 1] - poly[i - 1]));
    }
    this.length = this.reach.at(-1);
    const wanted = this.length / UNITS_PER_BEAT;
    this.beats = LENGTHS.reduce((a, b) => (Math.abs(Math.log(b / wanted)) < Math.abs(Math.log(a / wanted)) ? b : a));
    this.hits = [];
    this.events = [];
  }

  /** The point `s` table units along the line. */
  pointAt(s) {
    const { reach, poly } = this;
    let i = 1;
    while (i < reach.length - 1 && reach[i] < s) i++;
    const t = Math.min(1, Math.max(0, (s - reach[i - 1]) / (reach[i] - reach[i - 1] || 1)));
    const k = i * 2;
    return [poly[k - 2] + (poly[k] - poly[k - 2]) * t, poly[k - 1] + (poly[k + 1] - poly[k - 1]) * t];
  }

  /** Works out the hits afresh. `drumAt(x, y)` gives the drum on top there, if any. */
  plan(drumAt) {
    const step = 5, spans = [];
    let span = null;
    for (let s = 0; s <= this.length; s += step) {
      const drum = drumAt(...this.pointAt(s));
      if (drum && span?.drum === drum) span.to = s;
      else if (drum) spans.push((span = { drum, from: s, to: s }));
      else span = null;
    }
    this.hits = [];
    let slot = 0;
    const last = this.beats * GRID - 1;
    for (const { drum, from, to } of spans) {
      const count = 1 + Math.floor((to - from) / SPACING);
      for (let i = 0; i < count; i++) {
        const s = from + ((i + 0.5) / count) * (to - from);
        const at = Math.max(slot + 1, Math.round((s / this.length) * this.beats * GRID));
        if (at > last) break;
        slot = at;
        const [x, y] = this.pointAt(s);
        this.hits.push({ drum, s, x, y, beat: at / GRID });
      }
    }
    const back = this.hits.map((hit) => ({ ...hit, beat: this.beats * 2 - hit.beat }));
    this.events = [...this.hits, ...back].sort((a, b) => a.beat - b.beat)
      .filter((e, i, all) => !i || e.beat !== all[i - 1].beat)
      .map((e) => ({ ...e, force: e.beat % 1 ? (e.beat % 0.5 ? 0.45 : 0.6) : 0.85 }));
  }

  /** Every event with its absolute beat in [from, to). */
  between(from, to) {
    const loop = this.beats * 2, found = [];
    for (let turn = Math.floor(from / loop); turn * loop < to; turn++) {
      for (const event of this.events) {
        const at = turn * loop + event.beat;
        if (at >= from && at < to) found.push({ event, at });
      }
    }
    return found;
  }

  /** Where the mallet is, and how high it has hopped, from 0 to 1. */
  malletAt(beat) {
    const loop = this.beats * 2;
    const t = ((beat % loop) + loop) % loop;
    const out = t <= this.beats ? t : loop - t;
    let a = { beat: 0, s: 0 }, b = { beat: this.beats, s: this.length };
    for (const hit of this.hits) {
      if (hit.beat <= out) a = hit;
      else { b = hit; break; }
    }
    const f = b.beat > a.beat ? (out - a.beat) / (b.beat - a.beat) : 0;
    const [x, y] = this.pointAt(a.s + (b.s - a.s) * f);
    // Ends of the line are turning points in mid-air, not landings.
    const up = a.drum && b.drum ? 4 * f * (1 - f) : a.drum ? 1 - (1 - f) ** 2 : b.drum ? 1 - f * f : 1;
    return { x, y, up };
  }
}
