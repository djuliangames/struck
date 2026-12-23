// Makes up a table: a handful of shapes and a few lines through them.

const round = (points) => points.flatMap(([x, y]) => [Math.round(x), Math.round(y)]);

const polar = (steps, radius) => (r, turn) => Array.from({ length: steps }, (_, i) => {
  const t = (i / steps) * 2 * Math.PI, k = r * radius(t);
  return [k * Math.cos(t + turn), k * Math.sin(t + turn)];
});

function shapes(random) {
  const between = (a, b) => a + (b - a) * random();
  const n = 3 + Math.floor(random() * 5), a = between(0, 6), b = between(0, 6);
  return [
    polar(64, (t) => 0.77 * (1 + 0.16 * Math.cos(2 * t + a) + 0.13 * Math.cos(3 * t + b))), // pebble
    polar(n, () => 1), // polygon
    polar(n * 2 + 4, (t) => (Math.round((t / 2 / Math.PI) * (n * 2 + 4)) % 2 ? 0.5 : 1)), // star
    polar(96, (t) => 0.78 * (1 + 0.27 * Math.cos(n * t))), // flower
    polar(80, (t) => 0.8 + 0.16 * Math.tanh(4 * Math.sin((n + 2) * t))), // cog
    polar(72, (t) => (Math.abs(Math.cos(t)) ** 5 + Math.abs(Math.sin(t) / 0.72) ** 5) ** -0.2 * 0.8), // soft box
    (r, turn) => { // crescent
      const outer = Array.from({ length: 34 }, (_, i) => { const t = 0.75 + (i / 33) * 4.8; return [r * Math.cos(t), r * Math.sin(t)]; });
      const inner = Array.from({ length: 24 }, (_, i) => { const t = 5.3 - (i / 23) * 4.3; return [r * (0.36 + 0.58 * Math.cos(t)), r * 0.58 * Math.sin(t)]; });
      return [...outer, ...inner].map(([x, y]) => [x * Math.cos(turn) - y * Math.sin(turn), x * Math.sin(turn) + y * Math.cos(turn)]);
    },
  ];
}

/** A smooth curve through the given points. */
function curve(points) {
  const out = [];
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i - 1] ?? points[i], p1 = points[i], p2 = points[i + 1], p3 = points[i + 2] ?? p2;
    for (let k = 0; k < 16; k++) {
      const t = k / 16;
      out.push([0, 1].map((c) => 0.5 * (2 * p1[c] + (p2[c] - p0[c]) * t
        + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t * t + (3 * p1[c] - p0[c] - 3 * p2[c] + p3[c]) * t ** 3)));
    }
  }
  out.push(points.at(-1));
  return out;
}

/** Outlines, lines and settings that fit a table of this size, `lift` above its centre. */
export function surprise(width, height, lift = 0, random = Math.random) {
  const shuffle = (list) => {
    const all = [...list];
    for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [all[i], all[j]] = [all[j], all[i]]; }
    return all;
  };
  const across = Math.max(2, Math.min(4, Math.round(width / 430)));
  const down = Math.max(1, Math.min(4, Math.round(height / 400)));
  const cw = width / across, ch = height / down, room = Math.min(cw, ch) / 2;
  const cells = shuffle(Array.from({ length: across * down }, (_, i) => [i % across, Math.floor(i / across)])).slice(0, 7);
  const kinds = shuffle(shapes(random));
  const spots = cells.map(([i, j], k) => {
    // One big, low drum to hold the rest together.
    const r = room * (k ? 0.45 + 0.4 * random() : 1);
    const play = (size) => (random() - 0.5) * Math.max(0, size - 2 * r) * 0.7;
    return { r, x: (i + 0.5) * cw - width / 2 + play(cw), y: (j + 0.5) * ch - height / 2 + play(ch) - lift };
  });
  const drums = spots.map(({ r, x, y }, k) => round(kinds[k % kinds.length](r, random() * 6.28).map(([a, b]) => [a + x, b + y])));
  const lines = [];
  const count = spots.length > 4 ? 3 : 2;
  for (let k = 0; k < count; k++) {
    const stops = shuffle(spots.slice(1)).slice(0, 1 + k % 3);
    if (k !== 1 || stops.length < 2) stops.splice(Math.floor(random() * (stops.length + 1)), 0, spots[0]);
    const through = stops.map(({ r, x, y }) => [x + (random() - 0.5) * r * 0.7, y + (random() - 0.5) * r * 0.7]);
    lines.push({ poly: round(curve(through)), marks: null });
  }
  // Slack skins for weight, and a tempo to suit the mood.
  const pick = (list) => list[Math.floor(random() * list.length)];
  return { drums, lines, tuning: { tension: pick([-17, -15, -14, -12, -10]), tempo: pick([80, 90, 96, 104, 112, 124]) } };
}
