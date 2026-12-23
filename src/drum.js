import { bounds } from './solver.js';
import { strikeLevels, tune } from './physics.js';

const SLOWED = 70; // the skin is shown moving this many times slower than it sounds
const STILL = 0.004;

let nextId = 1;

/** One drum on the table: its outline, its modes, and how it is moving now. */
export class Drum {
  constructor(poly) {
    this.id = nextId++;
    this.at = [0, 0]; // how far it has been moved since it was drawn
    this.setOutline(poly);
    this.skin = null;
    this.bowed = -1;
    this.bowLevel = 0;
    this.relief = document.createElement('canvas');
  }

  setOutline(poly) {
    this.poly = poly;
    this.box = bounds(poly);
    this.path = new Path2D();
    for (let i = 0; i < poly.length; i += 2) this.path[i ? 'lineTo' : 'moveTo'](poly[i], poly[i + 1]);
    this.path.closePath();
  }

  get centre() {
    return [(this.box.x0 + this.box.x1) / 2, (this.box.y0 + this.box.y1) / 2];
  }

  /** Slides the drum, sand and all, by whole table units. */
  move(dx, dy) {
    this.at = [this.at[0] + dx, this.at[1] + dy];
    this.setOutline(this.poly.map((v, k) => v + (k % 2 ? dy : dx)));
    if (this.lastHit) this.lastHit = [this.lastHit[0] + dx, this.lastHit[1] + dy];
    if (!this.skin) return;
    this.skin.x0 += dx;
    this.skin.y0 += dy;
    this.sand.move(dx, dy);
  }

  setSkin(skin, tuning) {
    const re = new Float32Array(skin.lambda.length), im = new Float32Array(skin.lambda.length);
    if (this.skin) { re.set(this.re.subarray(0, re.length)); im.set(this.im.subarray(0, im.length)); }
    Object.assign(this, { skin, re, im });
    // Sweeping the grid through this list is much faster than testing every cell.
    this.cells = new Int32Array(skin.n);
    skin.index.forEach((id, cell) => { if (id >= 0) this.cells[id] = cell; });
    this.height = new Float32Array(skin.n);
    this.field = new Float32Array(skin.nx * skin.ny);
    this.relief.width = skin.nx;
    this.relief.height = skin.ny;
    this.pixels = new ImageData(skin.nx, skin.ny);
    this.setTuning(tuning);
  }

  setTuning(tuning) {
    if (this.skin) Object.assign(this, tune(this.skin.lambda, tuning));
  }

  /** Where a keyboard hit lands: a little off the liveliest point, for a fuller sound. */
  get sweetSpot() {
    const { n, nx, h, x0, y0, shapes } = this.skin;
    let peak = 0, best = 0, gap = Infinity;
    for (let i = 0; i < n; i++) peak = Math.max(peak, shapes[i]);
    for (let i = 0; i < n; i++) {
      const d = Math.abs(shapes[i] - peak * 0.7);
      if (d < gap) { gap = d; best = i; }
    }
    const cell = this.cells[best];
    return [x0 + (cell % nx) * h, y0 + Math.floor(cell / nx) * h];
  }

  levelsAt(x, y, force) {
    return strikeLevels(this.skin, x, y, force);
  }

  /** Sets the visible skin moving. */
  kick(levels) {
    for (let m = 0; m < Math.min(levels.length, this.re.length); m++) this.re[m] += levels[m];
  }

  bow(mode, level) {
    this.bowed = mode;
    this.bowLevel = level;
  }

  /** Moves the visible skin on by `dt` seconds. Returns false once it is still. */
  step(dt) {
    let moving = false;
    for (let m = 0; m < this.re.length; m++) {
      const size = Math.hypot(this.re[m], this.im[m]);
      if (size < STILL && m !== this.bowed) { this.re[m] = this.im[m] = 0; continue; }
      moving = true;
      let r = Math.exp(-this.decay[m] * dt);
      if (m === this.bowed) {
        const now = Math.max(size, STILL);
        if (size < STILL) this.re[m] = STILL;
        r = (now + (this.bowLevel - now) * (1 - Math.exp(-dt * 9))) / now;
      }
      const turn = (2 * Math.PI * this.freq[m] * dt) / SLOWED;
      const c = r * Math.cos(turn), s = r * Math.sin(turn);
      const re = this.re[m] * c - this.im[m] * s;
      this.im[m] = this.re[m] * s + this.im[m] * c;
      this.re[m] = re;
    }
    return moving;
  }

  /** Redraws the skin as if lit from the upper left. */
  shade() {
    const { n, nx, ny, shapes } = this.skin;
    const { height, field, cells, pixels } = this;
    height.fill(0);
    for (let m = 0; m < this.im.length; m++) {
      // Displacement: for the same energy, faster partials move the skin less.
      const a = (this.im[m] * this.freq[0]) / this.freq[m];
      if (Math.abs(a) < 0.008) continue;
      const at = m * n;
      for (let i = 0; i < n; i++) height[i] += a * shapes[at + i];
    }
    for (let i = 0; i < n; i++) field[cells[i]] = height[i];
    const data = pixels.data;
    const gain = 9 * Math.sqrt(n);
    for (let i = 0; i < n; i++) {
      const c = cells[i], x = c % nx;
      const l = x > 0 ? field[c - 1] : 0, r = x < nx - 1 ? field[c + 1] : 0;
      const u = c >= nx ? field[c - nx] : 0, d = c < nx * (ny - 1) ? field[c + nx] : 0;
      const slope = (r - l + d - u) * gain;
      const strength = (Math.abs(slope) / (Math.abs(slope) + 900)) * 190;
      const light = slope > 0;
      data[c * 4] = light ? 255 : 0;
      data[c * 4 + 1] = light ? 222 : 0;
      data[c * 4 + 2] = light ? 186 : 0;
      data[c * 4 + 3] = light ? strength * 0.7 : strength;
    }
    this.relief.getContext('2d').putImageData(pixels, 0, 0);
  }
}
