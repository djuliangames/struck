// A line drawn on the table is a track for a mallet. It runs to the far end and
// back, hitting the drums it crosses. The drawing decides the rhythm: a longer
// line takes more beats, and each hit is pulled to the nearest quarter beat.
//
// A fresh line finds its own hits, and finds them again when a drum moves. Once
// someone edits its points they are "marks": corners of the line that stay where
// they were put. Lines are never changed in place, so undo can keep old ones.

import { bounds } from './solver.js';

const UNITS_PER_BEAT = 380;
const SPACING = 210; // a crossing longer than this gets more than one hit
const LENGTHS = [1, 2, 3, 4, 6, 8, 12, 16];
const GRID = 4; // hits per beat, at most

export const MAX_MARKS = 60;

export class Line {
  /** `marks` lists which corners are hits, in order, or is null to find them. */
  constructor(poly, marks = null) {
    this.poly = poly;
    this.marks = marks;
    this.box = bounds(poly);
    this.reach = [0];
    for (let i = 2; i < poly.length; i += 2) {
      this.reach.push(this.reach.at(-1) + Math.hypot(poly[i] - poly[i - 2], poly[i + 1] - poly[i - 1]));
    }
    this.length = this.reach.at(-1);
    const wanted = this.length / UNITS_PER_BEAT;
    this.beats = LENGTHS.reduce((a, b) => (Math.abs(Math.log(b / wanted)) < Math.abs(Math.log(a / wanted)) ? b : a));
    // Crowded points need more beats to fit in.
    while (marks && marks.length > this.beats * GRID - 1) this.beats = LENGTHS[LENGTHS.indexOf(this.beats) + 1];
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

  /** The closest place on the line: how far along it is, and how far away. */
  nearest(x, y) {
    let best = { s: 0, distance: Infinity };
    for (let i = 1; i < this.reach.length; i++) {
      const k = i * 2, dx = this.poly[k] - this.poly[k - 2], dy = this.poly[k + 1] - this.poly[k - 1];
      const t = Math.max(0, Math.min(1, ((x - this.poly[k - 2]) * dx + (y - this.poly[k - 1]) * dy) / (dx * dx + dy * dy || 1)));
      const distance = Math.hypot(x - this.poly[k - 2] - t * dx, y - this.poly[k - 1] - t * dy);
      if (distance < best.distance) best = { s: this.reach[i - 1] + t * (this.reach[i] - this.reach[i - 1]), distance };
    }
    return best;
  }

  /** The same line with its hits pinned down as marks, ready to edit. */
  pinned() {
    if (this.marks) return this;
    return this.hits.reduce((line, hit) => line.withMark(hit.s).line, new Line(this.poly, []));
  }

  /** Adds a mark `s` units along. Returns the new line and the mark's number. */
  withMark(s) {
    const { reach, poly, marks } = this.marks ? this : this.pinned();
    let corner = 1;
    while (corner < reach.length - 1 && reach[corner] < s) corner++;
    const at = this.pointAt(s).map(Math.round);
    const number = marks.filter((m) => m < corner).length;
    return {
      line: new Line(
        [...poly.slice(0, corner * 2), ...at, ...poly.slice(corner * 2)],
        [...marks.slice(0, number), corner, ...marks.slice(number).map((m) => m + 1)],
      ),
      number,
    };
  }

  withoutMark(number) {
    const line = this.pinned();
    return new Line(line.poly, line.marks.filter((_, k) => k !== number));
  }

  /**
   * Moves one corner by (dx, dy). The stretch on each side follows, less and
   * less, as far as the next mark or the end of the line.
   */
  bent(corner, dx, dy) {
    const { reach, poly, marks } = this;
    const last = reach.length - 1;
    const held = [0, ...(marks ?? []), last].filter((c) => c !== corner);
    const before = Math.max(-1, ...held.filter((c) => c < corner));
    const after = Math.min(last + 1, ...held.filter((c) => c > corner));
    const next = poly.slice();
    for (let c = Math.max(0, before); c <= Math.min(last, after); c++) {
      if (c === before || c === after) continue;
      const end = c < corner ? before : after;
      const t = c === corner ? 1 : Math.abs(reach[c] - reach[end]) / (Math.abs(reach[corner] - reach[end]) || 1);
      const pull = t * t * (3 - 2 * t);
      next[c * 2] = Math.round(poly[c * 2] + dx * pull);
      next[c * 2 + 1] = Math.round(poly[c * 2 + 1] + dy * pull);
    }
    return new Line(next, marks);
  }

  /** Places along the line to hit: the marks, or the middle of every crossing. */
  places(drumAt) {
    if (this.marks) return this.marks.map((corner) => this.reach[corner]);
    const step = 5, spans = [];
    let span = null;
    for (let s = 0; s <= this.length; s += step) {
      const drum = drumAt(...this.pointAt(s));
      if (drum && span?.drum === drum) span.to = s;
      else if (drum) spans.push((span = { drum, from: s, to: s }));
      else span = null;
    }
    return spans.flatMap(({ from, to }) => {
      const count = 1 + Math.floor((to - from) / SPACING);
      return Array.from({ length: count }, (_, i) => from + ((i + 0.5) / count) * (to - from));
    }).slice(0, this.beats * GRID - 1);
  }

  /**
   * Works out the hits afresh. `drumAt(x, y)` gives the drum on top there, if
   * any. A mark that is over no drum still gets its beat, but makes no sound.
   */
  plan(drumAt) {
    const places = this.places(drumAt);
    const last = this.beats * GRID - 1;
    const slots = [];
    for (const s of places) slots.push(Math.max((slots.at(-1) ?? 0) + 1, Math.round((s / this.length) * this.beats * GRID)));
    for (let i = slots.length - 1, most = last; i >= 0; i--, most--) slots[i] = Math.min(slots[i], most);
    this.hits = places.map((s, i) => {
      const [x, y] = this.pointAt(s);
      return { drum: drumAt(x, y), s, x, y, beat: slots[i] / GRID, lands: true };
    });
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
    const up = a.lands && b.lands ? 4 * f * (1 - f) : a.lands ? 1 - (1 - f) ** 2 : b.lands ? 1 - f * f : 1;
    return { x, y, up };
  }
}
