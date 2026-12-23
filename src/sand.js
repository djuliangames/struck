// Sand on a drumhead. Each grain hops about where the skin shakes hard enough
// to throw it and stays put where it does not, so the grains end up lining the
// places that never move. Nothing draws the patterns; they are what is left.

const THROW = 0.16; // shaking below this leaves a grain where it is
const REACH = 11; // longest hop per frame, in table units
const TONES = ['#f3e6c8', '#dcc697', '#c0a673'];
const GRAIN = 1.35; // in screen pixels

export class Sand {
  constructor(drum, perPixel) {
    const { skin } = drum;
    this.drum = drum;
    this.count = Math.round(Math.min(9000, Math.max(250, (skin.area * perPixel) / 13)));
    this.x = new Float32Array(this.count);
    this.y = new Float32Array(this.count);
    this.shown = 0;
    this.canvas = document.createElement('canvas');
    this.stale = true;
    this.thumps = [];
    this.reskin();
    for (let g = 0; g < this.count; g++) this.drop(g);
  }

  /** Call when the drum gets a finer grid. */
  reskin() {
    const { n, nx, ny, index } = this.drum.skin;
    const { cells } = this.drum;
    this.shake = new Float32Array(n);
    // Mark the ring of cells beside the rim, three deep.
    let edge = new Uint8Array(n);
    for (let pass = 0; pass < 3; pass++) {
      const next = edge.slice();
      for (let i = 0; i < n; i++) {
        const c = cells[i], x = c % nx, y = (c / nx) | 0;
        const near = [x > 0 ? index[c - 1] : -1, x < nx - 1 ? index[c + 1] : -1, y > 0 ? index[c - nx] : -1, y < ny - 1 ? index[c + nx] : -1];
        if (near.some((id) => id < 0 || edge[id])) next[i] = 1;
      }
      edge = next;
    }
    this.edge = edge;
  }

  drop(g) {
    const { n, nx, h, x0, y0 } = this.drum.skin;
    const c = this.drum.cells[(Math.random() * n) | 0];
    this.x[g] = x0 + ((c % nx) + Math.random() - 0.5) * h;
    this.y[g] = y0 + (((c / nx) | 0) + Math.random() - 0.5) * h;
  }

  /** Pours in new sand, or shows it all at once. Returns true while pouring. */
  pour(dt, instantly) {
    if (this.shown >= this.count) return false;
    this.shown = instantly ? this.count : Math.min(this.count, this.shown + Math.ceil(this.count * dt * 2.5));
    this.stale = true;
    return true;
  }

  move(dx, dy) {
    for (let g = 0; g < this.count; g++) { this.x[g] += dx; this.y[g] += dy; }
    this.thumps = [];
  }

  /** The mallet lands: grains near it are knocked outwards for a moment. */
  thump(x, y, force) {
    this.thumps.push({ x, y, force, left: 0.13 });
  }

  /** Works out how hard each part of the skin shakes, then throws the grains. */
  step(dt) {
    const { skin, re, im, freq } = this.drum;
    const { n, nx, ny, h, x0, y0, index, shapes } = skin;
    const { shake, edge, x, y } = this;
    shake.fill(0);
    // The strongest partial is read with its sign, so that between two grid
    // points moving in opposite directions there is a true zero for sand to find.
    let lead = 0, most = 0;
    for (let m = 0; m < re.length; m++) {
      const power = (re[m] * re[m] + im[m] * im[m]) * (freq[m] / freq[0]);
      if (power > most) { most = power; lead = m; }
    }
    for (let m = 0; m < re.length; m++) {
      if (m === lead) continue;
      // Quick partials jolt the grains harder than slow ones of the same energy.
      const power = (re[m] * re[m] + im[m] * im[m]) * (freq[m] / freq[0]);
      if (power < 0.004) continue;
      const at = m * n;
      for (let i = 0; i < n; i++) shake[i] += power * shapes[at + i] * shapes[at + i];
    }
    const frames = dt * 60;
    const refill = 1 - Math.exp(-dt * 0.5);
    const leadAt = lead * n;
    const thumpReach = Math.min(120, 0.32 * Math.sqrt(skin.area));
    for (let g = 0; g < this.shown; g++) {
      const gx = (x[g] - x0) / h, gy = (y[g] - y0) / h;
      const cx = Math.round(gx), cy = Math.round(gy);
      const id = cx >= 0 && cy >= 0 && cx < nx && cy < ny ? index[cy * nx + cx] : -1;
      if (id < 0) { this.drop(g); continue; }
      let height = 0, rest = 0;
      const i0 = Math.floor(gx), j0 = Math.floor(gy);
      for (let k = 0; k < 4; k++) {
        const i = i0 + (k & 1), j = j0 + (k >> 1);
        const near = i >= 0 && j >= 0 && i < nx && j < ny ? index[j * nx + i] : -1;
        if (near < 0) continue;
        const w = (k & 1 ? gx - i0 : 1 - gx + i0) * (k >> 1 ? gy - j0 : 1 - gy + j0);
        height += w * shapes[leadAt + near];
        rest += w * shake[near];
      }
      const force = Math.sqrt(most * height * height + rest);
      // The rim never moves, so in time it would take every grain. A few of
      // those are scattered back over the skin to keep the drum supplied.
      if (edge[id] && Math.random() < refill) { this.drop(g); continue; }
      const hop = force < THROW ? 0 : Math.min(REACH, (force - THROW) * 2.4) * frames * Math.random();
      const turn = Math.random() * 6.2832;
      let nextX = x[g] + hop * Math.cos(turn), nextY = y[g] + hop * Math.sin(turn);
      for (const t of this.thumps) {
        const dx = x[g] - t.x, dy = y[g] - t.y, away = Math.hypot(dx, dy) || 1;
        if (away > thumpReach) continue;
        const push = t.force * (1 - away / thumpReach) * thumpReach * 0.14 * frames * (0.4 + Math.random());
        nextX += (dx / away) * push;
        nextY += (dy / away) * push;
      }
      const i = Math.round((nextX - x0) / h), j = Math.round((nextY - y0) / h);
      if (i >= 0 && j >= 0 && i < nx && j < ny && index[j * nx + i] >= 0) { x[g] = nextX; y[g] = nextY; }
    }
    this.thumps = this.thumps.filter((t) => (t.left -= dt) > 0);
    this.stale = true;
  }

  /** Paints the grains at screen resolution. `scale` is device pixels per unit. */
  paint(scale, ratio) {
    const { x0, y0, x1, y1 } = this.drum.box;
    const width = Math.max(1, Math.ceil((x1 - x0) * scale)), height = Math.max(1, Math.ceil((y1 - y0) * scale));
    const { canvas } = this;
    if (!this.stale && canvas.width === width && canvas.height === height) return;
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, width, height);
    const size = GRAIN * ratio;
    TONES.forEach((tone, t) => {
      ctx.fillStyle = tone;
      for (let g = t; g < this.shown; g += TONES.length) {
        ctx.fillRect((this.x[g] - x0) * scale - size / 2, (this.y[g] - y0) * scale - size / 2, size, size);
      }
    });
    this.stale = false;
  }
}
