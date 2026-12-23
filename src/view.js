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
  fit(items) {
    const { width, height } = this.canvas.getBoundingClientRect();
    this.ratio = Math.min(2, window.devicePixelRatio || 1);
    for (const c of [this.canvas, this.still]) {
      c.width = Math.max(1, Math.round(width * this.ratio));
      c.height = Math.max(1, Math.round(height * this.ratio));
    }
    let scale = Math.min(width, height) / SHORT_SIDE;
    let cx = 0, cy = 0;
    if (items.length) {
      const x0 = Math.min(...items.map((d) => d.box.x0)), x1 = Math.max(...items.map((d) => d.box.x1));
      const y0 = Math.min(...items.map((d) => d.box.y0)), y1 = Math.max(...items.map((d) => d.box.y1));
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
    return drums.findLast((d) => x > d.box.x0 && x < d.box.x1 && y > d.box.y0 && y < d.box.y1
      && this.context.isPointInPath(d.path, x, y));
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

  draw({ drums, lines, chosenLine, chosenPoint, editing, strokes, flashes, beat }) {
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
    for (const line of lines) this.drawLine(ctx, line, line === chosenLine, editing, chosenPoint);
    for (const f of flashes) {
      ctx.globalAlpha = 0.8 * (1 - f.age);
      ctx.strokeStyle = '#f3e6c8';
      ctx.lineWidth = 2 / this.scale;
      ctx.beginPath();
      ctx.arc(f.x, f.y, (8 + 26 * f.age * (0.5 + f.force)) / this.scale, 0, 7);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    for (const line of lines) this.drawMallet(ctx, line.malletAt(beat));
    for (const stroke of strokes) this.drawStroke(ctx, stroke);
  }

  drawLine(ctx, { poly, hits }, chosen, editing, chosenPoint) {
    const k = 1 / this.scale;
    const trace = () => {
      ctx.beginPath();
      for (let i = 0; i < poly.length; i += 2) ctx[i ? 'lineTo' : 'moveTo'](poly[i], poly[i + 1]);
      ctx.stroke();
    };
    const colour = chosen ? '#f0d9a4' : '#a5bdb2';
    ctx.strokeStyle = 'rgb(0 0 0 / 0.4)';
    ctx.lineWidth = 5 * k;
    trace();
    ctx.strokeStyle = colour;
    ctx.lineWidth = (chosen ? 2.5 : 1.5) * k;
    trace();
    if (chosen) {
      // Square handles on the ends, which can be dragged too.
      ctx.fillStyle = '#101514';
      ctx.lineWidth = 2 * k;
      for (const i of [0, poly.length - 2]) {
        ctx.fillRect(poly[i] - 5 * k, poly[i + 1] - 5 * k, 10 * k, 10 * k);
        ctx.strokeRect(poly[i] - 5 * k, poly[i + 1] - 5 * k, 10 * k, 10 * k);
      }
    }
    hits.forEach(({ x, y, drum }, i) => {
      const picked = chosen && i === chosenPoint;
      ctx.beginPath();
      ctx.arc(x, y, (chosen ? 7 : editing ? 5.5 : 3.5) * k, 0, 7);
      // Hollow: this point is over no drum, so it makes no sound.
      ctx.fillStyle = picked ? '#f0733f' : drum ? colour : '#101514';
      ctx.fill();
      if (!drum || editing) {
        ctx.strokeStyle = drum ? '#101514' : colour;
        ctx.lineWidth = 1.5 * k;
        ctx.stroke();
      }
      if (picked) {
        ctx.strokeStyle = '#ffd9c4';
        ctx.lineWidth = 2 * k;
        ctx.beginPath();
        ctx.arc(x, y, 11 * k, 0, 7);
        ctx.stroke();
      }
    });
  }

  /** The mallet head, seen from above: it grows and leaves its shadow as it hops. */
  drawMallet(ctx, { x, y, up }) {
    const r = 9 / this.scale, lift = (up * 16) / this.scale;
    ctx.fillStyle = `rgb(0 0 0 / ${0.55 - 0.25 * up})`;
    ctx.beginPath();
    ctx.arc(x + lift * 0.35, y + lift * 0.5, r * (1 + 0.15 * up), 0, 7);
    ctx.fill();
    const cy = y - lift * 0.6, size = r * (1 + 0.3 * up);
    const glow = ctx.createRadialGradient(x - size * 0.35, cy - size * 0.4, size * 0.1, x, cy, size);
    glow.addColorStop(0, '#fffaf0');
    glow.addColorStop(0.6, '#cfe0d6');
    glow.addColorStop(1, '#7f988c');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, cy, size, 0, 7);
    ctx.fill();
  }

  drawStroke(ctx, { points: stroke, drum }) {
    const loop = drum && stroke.length >= 8;
    ctx.strokeStyle = drum ? '#ecdcb9' : '#a5bdb2';
    ctx.lineWidth = 3 / this.scale;
    ctx.beginPath();
    stroke.forEach(([x, y], i) => ctx[i ? 'lineTo' : 'moveTo'](x, y));
    ctx.stroke();
    if (!loop) return;
    ctx.fillStyle = 'rgb(165 52 31 / 0.35)';
    ctx.fill();
    ctx.lineWidth = 1.5 / this.scale;
    ctx.setLineDash([2 / this.scale, 7 / this.scale]);
    ctx.beginPath();
    ctx.moveTo(...stroke.at(-1));
    ctx.lineTo(...stroke[0]);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}
