// Turns the solver's numbers into sound. The frequencies are the shape's own.
// How hard each one is hit and how fast it fades are simple, tunable models.

const WAVE_SPEED = 85000; // table units per second; the short side of a screen is 1000
const MALLET = 12; // radius of the mallet, in table units; small drums get a smaller one

const SCALE = [0, 2, 4, 7, 9]; // C D E G A: any two of them sit well together
const SYMPATHY = 0.22;

export const DEFAULT_TUNING = { tension: 0, ring: 0, tempo: 96, tuned: true };

const pitchOf = (freq) => 69 + 12 * Math.log2(freq / 440);

/** Semitones from this frequency to the nearest note of the scale. */
function toScale(freq) {
  const pitch = pitchOf(freq);
  let best = Infinity;
  for (let n = Math.floor(pitch) - 3; n <= pitch + 3; n++) {
    if (SCALE.includes(((n % 12) + 12) % 12) && Math.abs(n - pitch) < Math.abs(best)) best = n - pitch;
  }
  return best;
}

/**
 * Tension is in semitones, ring runs from -10 (dry) to 10 (long). A tuned drum
 * is tightened or slackened until its lowest note is on the scale.
 */
export function tune(lambda, { tension, ring, tuned = false }) {
  const nudge = tuned ? toScale((WAVE_SPEED * Math.sqrt(lambda[0])) / (2 * Math.PI)) : 0;
  const c = (WAVE_SPEED * 2 ** ((tension + nudge) / 12)) / (2 * Math.PI);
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

/**
 * What a hit on one drum sets ringing in another through the table. Only
 * partials at nearly the same frequency pass it on. Null if too faint to matter.
 */
export function sympathy(levels, from, to, distance) {
  const out = new Float32Array(to.length);
  const reach = SYMPATHY / (1 + (distance / 600) ** 2);
  let first = 0, most = 0;
  for (let m = 0; m < levels.length; m++) {
    const width = 0.006 * from[m];
    while (first < to.length && to[first] < from[m] - 4 * width) first++;
    for (let k = first; k < to.length && to[k] < from[m] + 4 * width; k++) {
      out[k] += (reach * levels[m]) / (1 + ((to[k] - from[m]) / width) ** 2);
      most = Math.max(most, Math.abs(out[k]));
    }
  }
  return most > 0.04 ? out : null;
}

const NOTES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];

export function noteName(freq) {
  const midi = Math.round(pitchOf(freq));
  return NOTES[((midi % 12) + 12) % 12] + (Math.floor(midi / 12) - 1);
}
