// Draws the table. Everything is placed in table units, where the short side of
// the visible area is 1000, so a drum is the same size and pitch on any screen.

const SHORT_SIDE = 1000;
// Lacquer by pitch: low drums are dark plum, middle ones vermilion, high ones ochre.
const LACQUER = [[80, [74, 24, 42]], [150, [150, 42, 26]], [280, [172, 70, 24]], [520, [178, 118, 40]]];

function lacquer(freq) {
  const x = Math.log(freq);
  let i = 0;
  while (i < LACQUER.length - 2 && x > Math.log(LACQUER[i + 1][0])) i++;
  const [f0, a] = LACQUER[i], [f1, b] = LACQUER[i + 1];
  const t = Math.min(1, Math.max(0, (x - Math.log(f0)) / Math.log(f1 / f0)));
  return a.map((v, k) => v + (b[k] - v) * t);
}

const css = (rgb, k) => `rgb(${rgb.map((v) => Math.min(255, Math.round(v * k))).join(' ')})`;

export class View {
  constructor(canvas) {
    this.canvas = canvas;
    this.context = canvas.getContext('2d');
    this.still = document.createElement('canvas');
    this.scale = 1;
    this.origin = [0, 0];
  }

  /** Matches the canvas to its box, zooming out only if a drum would not fit. */
  fit(drums) {
    const { width, height } = this.canvas.getBoundingClientRect();
    this.ratio = Math.min(2, window.devicePixelRatio || 1);
    for (const c of [this.canvas, this.still]) {
      c.width = Math.max(1, Math.round(width * this.ratio));
      c.height = Math.max(1, Math.round(height * this.ratio));
    }
    let scale = Math.min(width, height) / SHORT_SIDE;
    let cx = 0, cy = 0;
    if (drums.length) {
      const x0 = Math.min(...drums.map((d) => d.box.x0)), x1 = Math.max(...drums.map((d) => d.box.x1));
      const y0 = Math.min(...drums.map((d) => d.box.y0)), y1 = Math.max(...drums.map((d) => d.box.y1));
      const pad = 40;
      const reachX = Math.max(-x0, x1) + pad, reachY = Math.max(-y0, y1) + pad;
      if (reachX * 2 * scale > width || reachY * 2 * scale > height) {
        scale = Math.min(scale, width / (x1 - x0 + pad * 2), height / (y1 - y0 + pad * 2));
        cx = (x0 + x1) / 2;
        cy = (y0 + y1) / 2;
      }
    }
    this.scale = scale || 1;
    this.origin = [width / 2 - cx * this.scale, height / 2 - cy * this.scale];
  }

  toTable(event) {
    const box = this.canvas.getBoundingClientRect();
    return [
      (event.clientX - box.left - this.origin[0]) / this.scale,
      (event.clientY - box.top - this.origin[1]) / this.scale,
    ];
  }

  drumAt(drums, x, y) {
    this.context.setTransform(1, 0, 0, 1, 0, 0);
    return drums.findLast((d) => this.context.isPointInPath(d.path, x, y));
  }

  toTableUnits(ctx) {
    const k = this.scale * this.ratio;
    ctx.setTransform(k, 0, 0, k, this.origin[0] * this.ratio, this.origin[1] * this.ratio);
  }

  /** The parts that only change when the table does. */
  drawStill(drums, chosen) {
    const ctx = this.still.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.still.width, this.still.height);
    this.toTableUnits(ctx);
    ctx.lineJoin = 'round';
    for (const drum of drums) {
      const { x0, y0, x1, y1 } = drum.box;
      const colour = drum.skin ? lacquer(drum.freq[0]) : [52, 58, 56];
      ctx.save();
      ctx.shadowColor = 'rgb(0 0 0 / 0.75)';
      ctx.shadowBlur = 34 * this.scale * this.ratio;
      ctx.shadowOffsetY = 14 * this.scale * this.ratio;
      ctx.strokeStyle = drum === chosen && drums.length > 1 ? '#cbb68c' : '#5d4d38';
      ctx.lineWidth = 15;
      ctx.stroke(drum.path);
      ctx.restore();
      const sheen = ctx.createLinearGradient(x0, y0, x0 + (x1 - x0) * 0.6, y1);
      sheen.addColorStop(0, css(colour, 1.22));
      sheen.addColorStop(0.5, css(colour, 0.92));
      sheen.addColorStop(1, css(colour, 0.6));
      ctx.fillStyle = sheen;
      ctx.fill(drum.path);
      // The rim's shadow falling on the skin.
      ctx.save();
      ctx.clip(drum.path);
      ctx.strokeStyle = 'rgb(0 0 0 / 0.22)';
      for (const w of [6, 14, 24]) { ctx.lineWidth = w; ctx.stroke(drum.path); }
      ctx.restore();
    }
  }

  draw(drums, strokes) {
    const ctx = this.context;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.drawImage(this.still, 0, 0);
    this.toTableUnits(ctx);
    for (const drum of drums) {
      if (!drum.sand) continue;
      const { h, nx, ny, x0, y0 } = drum.skin;
      const { canvas } = drum.sand, k = this.scale * this.ratio;
      drum.sand.paint(k, this.ratio);
      ctx.save();
      ctx.clip(drum.path);
      if (drum.moving) ctx.drawImage(drum.relief, x0 - h / 2, y0 - h / 2, nx * h, ny * h);
      ctx.drawImage(canvas, drum.box.x0, drum.box.y0, canvas.width / k, canvas.height / k);
      ctx.restore();
    }
    ctx.lineJoin = ctx.lineCap = 'round';
    for (const stroke of strokes) {
      ctx.strokeStyle = '#ecdcb9';
      ctx.lineWidth = 3 / this.scale;
      ctx.beginPath();
      stroke.forEach(([x, y], i) => ctx[i ? 'lineTo' : 'moveTo'](x, y));
      ctx.stroke();
      if (stroke.length < 8) continue;
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = 1.5 / this.scale;
      ctx.setLineDash([2 / this.scale, 7 / this.scale]);
      ctx.beginPath();
      ctx.moveTo(...stroke.at(-1));
      ctx.lineTo(...stroke[0]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }
  }
}
