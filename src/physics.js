// Turns the solver's numbers into sound. The frequencies are the shape's own.
// How hard each one is hit and how fast it fades are simple, tunable models.

const WAVE_SPEED = 85000; // table units per second; the short side of a screen is 1000
const MALLET = 12; // radius of the mallet, in table units; small drums get a smaller one

export const DEFAULT_TUNING = { tension: 0, ring: 0 };

/** Tension is in semitones, ring runs from -10 (dry) to 10 (long). */
export function tune(lambda, { tension, ring }) {
  const c = (WAVE_SPEED * 2 ** (tension / 12)) / (2 * Math.PI);
  const freq = Float32Array.from(lambda, (l) => c * Math.sqrt(l));
  const base = 2.4 * 4 ** (-ring / 10) * Math.sqrt(freq[0] / 130);
  // High partials lose their energy to the air and the skin much sooner.
  const decay = freq.map((f) => base * (0.7 + 0.3 * (f / freq[0]) ** 1.5));
  return { freq, decay };
}

/** Height of every mode at a point. Zero outside the skin. */
export function modesAt(skin, x, y) {
  const { n, nx, ny, h, x0, y0, index, shapes, lambda } = skin;
  const gx = (x - x0) / h, gy = (y - y0) / h;
  const i = Math.floor(gx), j = Math.floor(gy), fx = gx - i, fy = gy - j;
  const out = new Float32Array(lambda.length);
  for (const [a, b, w] of [[i, j, (1 - fx) * (1 - fy)], [i + 1, j, fx * (1 - fy)], [i, j + 1, (1 - fx) * fy], [i + 1, j + 1, fx * fy]]) {
    const id = a >= 0 && b >= 0 && a < nx && b < ny ? index[b * nx + a] : -1;
    if (id >= 0) for (let m = 0; m < out.length; m++) out[m] += w * shapes[m * n + id];
  }
  return out;
}

/** How much a mallet landing at (x, y) excites each mode. */
export function strikeLevels(skin, x, y, force = 1) {
  // The soft mallet head cannot push waves shorter than itself.
  const head = Math.min(MALLET, 0.05 * Math.sqrt(skin.area));
  return modesAt(skin, x, y).map((v, m) => force * v * Math.exp((-skin.lambda[m] * head * head) / 2));
}

const NOTES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];

export function noteName(freq) {
  const midi = Math.round(69 + 12 * Math.log2(freq / 440));
  return NOTES[((midi % 12) + 12) % 12] + (Math.floor(midi / 12) - 1);
}
