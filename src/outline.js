import { bounds, filledArea } from './solver.js';

const MAX_POINTS = 120;
const EDGE = 2047; // furthest from the centre that a link can store

/** Drops points that sit within `slack` of the line between their neighbours. */
function simplify(points, slack) {
  const keep = new Uint8Array(points.length);
  const visit = (a, b) => {
    const [ax, ay] = points[a], [bx, by] = points[b];
    const dx = bx - ax, dy = by - ay, length = Math.hypot(dx, dy);
    let worst = slack, at = -1;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = points[i];
      const off = length ? Math.abs((px - ax) * dy - (py - ay) * dx) / length : Math.hypot(px - ax, py - ay);
      if (off > worst) { worst = off; at = i; }
    }
    if (at >= 0) { keep[at] = 1; visit(a, at); visit(at, b); }
  };
  keep[0] = keep[points.length - 1] = 1;
  visit(0, points.length - 1);
  return points.filter((_, i) => keep[i]);
}

/**
 * Turns a drawn stroke into a closed outline on whole table units, or null if
 * it encloses too little to ring. Whole units mean a shared link rebuilds
 * exactly the drum that was drawn.
 */
export function outlineFromStroke(stroke) {
  if (stroke.length < 3) return null;
  // Take the jitter out of the hand, but leave the ends alone.
  const smooth = stroke.map((p, i) => {
    const a = stroke[i - 1] ?? p, b = stroke[i + 1] ?? p;
    return [(a[0] + 2 * p[0] + b[0]) / 4, (a[1] + 2 * p[1] + b[1]) / 4];
  });
  let slack = 0.6, points;
  do {
    points = simplify(smooth, slack);
    slack *= 1.3;
  } while (points.length > MAX_POINTS);
  const poly = [];
  for (const [x, y] of points) {
    const [rx, ry] = [x, y].map((v) => Math.max(-EDGE, Math.min(EDGE, Math.round(v))));
    if (rx !== poly.at(-2) || ry !== poly.at(-1)) poly.push(rx, ry);
  }
  if (poly.length > 2 && poly[0] === poly.at(-2) && poly[1] === poly.at(-1)) poly.length -= 2;
  return canRing(poly) ? poly : null;
}

/** A stroke that comes back near its start is a drum. Any other is a line. */
export function isLoop(stroke) {
  const { x0, y0, x1, y1 } = bounds(stroke.flat());
  const [a, b] = [stroke[0], stroke.at(-1)];
  return Math.hypot(a[0] - b[0], a[1] - b[1]) < Math.max(30, 0.33 * Math.hypot(x1 - x0, y1 - y0));
}

/** Turns a stroke into a line for a mallet, or null if it is too short to run along. */
export function lineFromStroke(stroke) {
  let slack = 1.5, points;
  do {
    points = simplify(stroke, slack);
    slack *= 1.3;
  } while (points.length > MAX_POINTS / 2);
  const poly = points.flat().map((v) => Math.max(-EDGE, Math.min(EDGE, Math.round(v))));
  return canRun(poly) ? poly : null;
}

export function canRun(poly) {
  let length = 0;
  for (let i = 2; i < poly.length; i += 2) length += Math.hypot(poly[i] - poly[i - 2], poly[i + 1] - poly[i - 1]);
  return length > 120;
}

/** Distance from a point to an outline, or to an open line. */
export function distanceTo(poly, x, y, closed) {
  let best = Infinity;
  for (let i = closed ? 0 : 2; i < poly.length; i += 2) {
    const j = (i + poly.length - 2) % poly.length;
    const dx = poly[i] - poly[j], dy = poly[i + 1] - poly[j + 1];
    const t = Math.max(0, Math.min(1, ((x - poly[j]) * dx + (y - poly[j + 1]) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(x - poly[j] - t * dx, y - poly[j + 1] - t * dy));
  }
  return best;
}

export function canRing(poly) {
  if (poly.length < 6) return false;
  let around = 0;
  for (let i = 0; i < poly.length; i += 2) {
    const j = (i + 2) % poly.length;
    around += Math.hypot(poly[j] - poly[i], poly[j + 1] - poly[i + 1]);
  }
  const area = filledArea(poly);
  return area > 2500 && area / around > 5;
}
