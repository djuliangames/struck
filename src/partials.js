// The strip of partials: one line per frequency the chosen drum can ring at,
// placed by pitch. Holding a line bows that partial alone.

const SHOWN = 48;
const PAD = 8;

export class Partials {
  constructor(canvas) {
    this.canvas = canvas;
    this.mode = 0;
  }

  fit() {
    const { width, height } = this.canvas.getBoundingClientRect();
    this.ratio = Math.min(2, window.devicePixelRatio || 1);
    this.width = width;
    this.height = height;
    this.canvas.width = Math.max(1, Math.round(width * this.ratio));
    this.canvas.height = Math.max(1, Math.round(height * this.ratio));
  }

  count(drum) {
    return Math.min(SHOWN, drum.freq.length);
  }

  place(drum, m) {
    const low = drum.freq[0], high = drum.freq[Math.min(SHOWN, drum.freq.length) - 1];
    return PAD + ((drum.freq[m] - low) / (high - low)) * (this.width - PAD * 2);
  }

  nearest(drum, clientX) {
    const x = clientX - this.canvas.getBoundingClientRect().left;
    let best = 0;
    for (let m = 1; m < this.count(drum); m++) {
      if (Math.abs(this.place(drum, m) - x) < Math.abs(this.place(drum, best) - x)) best = m;
    }
    return best;
  }

  /** With a twin, its lines hang below the drum's own so the two can be compared. */
  draw(drum, twin) {
    const ctx = this.canvas.getContext('2d');
    ctx.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);
    if (!drum?.skin) return;
    if (twin?.skin) {
      this.lines(ctx, drum, this.height / 2 - 1, -1);
      this.lines(ctx, twin, this.height / 2 + 1, 1);
    } else this.lines(ctx, drum, this.height - 2, -1);
  }

  lines(ctx, drum, from, way) {
    const room = way < 0 ? from - 2 : this.height - from - 2;
    for (let m = 0; m < this.count(drum); m++) {
      const level = Math.min(1, Math.hypot(drum.re[m], drum.im[m]) / 2.5);
      const bowed = m === drum.bowed;
      const tall = (0.3 + 0.7 * level) * room;
      ctx.globalAlpha = bowed ? 1 : 0.5 + 0.5 * level;
      ctx.fillStyle = bowed ? '#f0733f' : '#ecdcb9';
      const w = bowed ? 3 : 1.5;
      ctx.fillRect(this.place(drum, m) - w / 2, way < 0 ? from - tall : from, w, tall);
    }
    ctx.globalAlpha = 1;
  }
}
