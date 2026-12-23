import { filledArea } from './solver.js';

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
