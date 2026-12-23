// Finds the resonant modes of a drumhead with a fixed rim: the eigenvalues and
// eigenfunctions of the Laplacian, -∇²u = λu, with u = 0 on the outline.
//
// 1. Lay a square grid over the outline. Grid edges that cross the outline use
//    the true distance to it, so curved and slanted rims stay accurate
//    (the symmetric scheme of Gibou et al., 2002).
// 2. Factor the banded matrix once, then run block Krylov iteration on its
//    inverse. Blocks matter: symmetric shapes have repeated frequencies, which
//    a single starting vector can miss.
//
// Outlines are flat arrays, [x0, y0, x1, y1, ...], closed implicitly and filled
// with the nonzero rule, the same one the canvas uses.

const MIN_CUT = 1e-4;

/** Stretches of the line `axis = c` that lie inside the outline, as [start, end, ...]. */
export function insideSpans(poly, axis, c) {
  const hits = [];
  const n = poly.length;
  for (let i = 0; i < n; i += 2) {
    const j = (i + 2) % n;
    const a = poly[i + axis], b = poly[j + axis];
    if ((a <= c) === (b <= c)) continue;
    const p = poly[i + 1 - axis], q = poly[j + 1 - axis];
    hits.push([p + ((c - a) / (b - a)) * (q - p), a <= c ? 1 : -1]);
  }
  hits.sort((u, v) => u[0] - v[0]);
  const spans = [];
  let winding = 0;
  for (const [pos, dir] of hits) {
    const before = winding;
    winding += dir;
    if (before === 0) {
      if (spans.length && spans[spans.length - 1] >= pos) spans.pop();
      else spans.push(pos);
    } else if (winding === 0) spans.push(pos);
  }
  return spans;
}

export function bounds(poly) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < poly.length; i += 2) {
    x0 = Math.min(x0, poly[i]); x1 = Math.max(x1, poly[i]);
    y0 = Math.min(y0, poly[i + 1]); y1 = Math.max(y1, poly[i + 1]);
  }
  return { x0, y0, x1, y1 };
}

/** Area enclosed by the outline, counting overlapping loops once. */
export function filledArea(poly, lines = 400) {
  const { y0, y1 } = bounds(poly);
  const dy = (y1 - y0) / lines;
  let sum = 0;
  for (let k = 0; k < lines; k++) {
    const s = insideSpans(poly, 1, y0 + (k + 0.5) * dy);
    for (let i = 0; i < s.length; i += 2) sum += s[i + 1] - s[i];
  }
  return sum * dy;
}

function discretize(poly, targetNodes) {
  const box = bounds(poly);
  const area = filledArea(poly);
  const h = Math.sqrt(area / targetNodes);
  const nx = Math.ceil((box.x1 - box.x0) / h) + 1;
  const ny = Math.ceil((box.y1 - box.y0) / h) + 1;
  const x0 = box.x0 + 0.5 * h, y0 = box.y0 + 0.5 * h;

  // rowSpan/colSpan: which inside stretch each grid point belongs to, or -1.
  // Two neighbours are joined only if they share one, so slits stay slits.
  const cells = nx * ny;
  const rowSpan = new Int32Array(cells).fill(-1);
  const colSpan = new Int32Array(cells).fill(-1);
  const rows = [], cols = [];
  for (let j = 0; j < ny; j++) {
    const s = (rows[j] = insideSpans(poly, 1, y0 + j * h));
    for (let k = 0; k < s.length; k += 2) {
      const to = Math.min(nx - 1, Math.ceil((s[k + 1] - x0) / h) - 1);
      for (let i = Math.max(0, Math.floor((s[k] - x0) / h) + 1); i <= to; i++) rowSpan[j * nx + i] = k;
    }
  }
  for (let i = 0; i < nx; i++) {
    const s = (cols[i] = insideSpans(poly, 0, x0 + i * h));
    for (let k = 0; k < s.length; k += 2) {
      const to = Math.min(ny - 1, Math.ceil((s[k + 1] - y0) / h) - 1);
      for (let j = Math.max(0, Math.floor((s[k] - y0) / h) + 1); j <= to; j++) colSpan[j * nx + i] = k;
    }
  }

  // Number the points along the shorter side to keep the matrix band narrow.
  const index = new Int32Array(cells).fill(-1);
  const cellOf = [];
  const byRow = nx <= ny;
  for (let a = 0; a < (byRow ? ny : nx); a++) {
    for (let b = 0; b < (byRow ? nx : ny); b++) {
      const cell = byRow ? a * nx + b : b * nx + a;
      if (rowSpan[cell] >= 0 && colSpan[cell] >= 0) {
        index[cell] = cellOf.length;
        cellOf.push(cell);
      }
    }
  }

  const n = cellOf.length;
  const diag = new Float64Array(n);
  const link = new Int32Array(n * 4).fill(-1); // left, right, up, down
  let band = 1;
  for (let id = 0; id < n; id++) {
    const cell = cellOf[id], i = cell % nx, j = (cell / nx) | 0;
    const x = x0 + i * h, y = y0 + j * h;
    const r = rowSpan[cell], c = colSpan[cell];
    const sides = [
      [i > 0 && rowSpan[cell - 1] === r ? index[cell - 1] : -1, x - rows[j][r]],
      [i < nx - 1 && rowSpan[cell + 1] === r ? index[cell + 1] : -1, rows[j][r + 1] - x],
      [j > 0 && colSpan[cell - nx] === c ? index[cell - nx] : -1, y - cols[i][c]],
      [j < ny - 1 && colSpan[cell + nx] === c ? index[cell + nx] : -1, cols[i][c + 1] - y],
    ];
    for (let s = 0; s < 4; s++) {
      const [other, gap] = sides[s];
      if (other >= 0) {
        diag[id] += 1;
        link[id * 4 + s] = other;
        band = Math.max(band, Math.abs(other - id));
      } else {
        diag[id] += 1 / Math.min(1, Math.max(MIN_CUT, gap / h));
      }
    }
  }
  return { n, nx, ny, h, x0, y0, area, index, diag, link, band };
}

function factor({ n, diag, link, band }) {
  const w = band + 1;
  const L = new Float64Array(n * w); // row i holds columns i-band..i
  for (let i = 0; i < n; i++) {
    L[i * w + band] = diag[i];
    for (let s = 0; s < 4; s++) {
      const j = link[i * 4 + s];
      if (j >= 0 && j < i) L[i * w + band - (i - j)] = -1;
    }
  }
  for (let i = 0; i < n; i++) {
    const ri = i * w + band - i;
    const first = Math.max(0, i - band);
    for (let j = first; j <= i; j++) {
      const rj = j * w + band - j;
      let sum = L[ri + j];
      for (let k = Math.max(first, j - band); k < j; k++) sum -= L[ri + k] * L[rj + k];
      L[ri + j] = i === j ? Math.sqrt(sum) : sum / L[rj + j];
    }
  }
  return L;
}

function solveInPlace(L, n, band, x) {
  const w = band + 1;
  for (let i = 0; i < n; i++) {
    const r = i * w + band - i;
    let sum = x[i];
    for (let k = Math.max(0, i - band); k < i; k++) sum -= L[r + k] * x[k];
    x[i] = sum / L[r + i];
  }
  for (let i = n - 1; i >= 0; i--) {
    const r = i * w + band - i;
    const v = (x[i] /= L[r + i]);
    for (let k = Math.max(0, i - band); k < i; k++) x[k] -= L[r + k] * v;
  }
}

function dot(a, b) {
  let s0 = 0, s1 = 0, s2 = 0, s3 = 0, i = 0;
  const n = a.length, m = n - (n % 4);
  for (; i < m; i += 4) {
    s0 += a[i] * b[i]; s1 += a[i + 1] * b[i + 1];
    s2 += a[i + 2] * b[i + 2]; s3 += a[i + 3] * b[i + 3];
  }
  for (; i < n; i++) s0 += a[i] * b[i];
  return s0 + s1 + s2 + s3;
}

function addScaled(y, a, x) {
  for (let i = 0; i < y.length; i++) y[i] += a * x[i];
}

/** Small seeded generator, so one outline always gives one answer. */
function seededRandom(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** All eigenpairs of a dense symmetric matrix (Householder, then implicit QL). */
export function symmetricEigen(A, n) {
  const V = Float64Array.from(A), d = new Float64Array(n), e = new Float64Array(n);
  const at = (i, j) => i * n + j;
  for (let j = 0; j < n; j++) d[j] = V[at(n - 1, j)];
  for (let i = n - 1; i > 0; i--) {
    let scale = 0, h = 0;
    for (let k = 0; k < i; k++) scale += Math.abs(d[k]);
    if (scale === 0) {
      e[i] = d[i - 1];
      for (let j = 0; j < i; j++) { d[j] = V[at(i - 1, j)]; V[at(i, j)] = 0; V[at(j, i)] = 0; }
    } else {
      for (let k = 0; k < i; k++) { d[k] /= scale; h += d[k] * d[k]; }
      let f = d[i - 1];
      let g = f > 0 ? -Math.sqrt(h) : Math.sqrt(h);
      e[i] = scale * g; h -= f * g; d[i - 1] = f - g;
      for (let j = 0; j < i; j++) e[j] = 0;
      for (let j = 0; j < i; j++) {
        f = d[j]; V[at(j, i)] = f; g = e[j] + V[at(j, j)] * f;
        for (let k = j + 1; k <= i - 1; k++) { g += V[at(k, j)] * d[k]; e[k] += V[at(k, j)] * f; }
        e[j] = g;
      }
      f = 0;
      for (let j = 0; j < i; j++) { e[j] /= h; f += e[j] * d[j]; }
      const hh = f / (h + h);
      for (let j = 0; j < i; j++) e[j] -= hh * d[j];
      for (let j = 0; j < i; j++) {
        f = d[j]; g = e[j];
        for (let k = j; k <= i - 1; k++) V[at(k, j)] -= f * e[k] + g * d[k];
        d[j] = V[at(i - 1, j)]; V[at(i, j)] = 0;
      }
    }
    d[i] = h;
  }
  for (let i = 0; i < n - 1; i++) {
    V[at(n - 1, i)] = V[at(i, i)]; V[at(i, i)] = 1;
    const h = d[i + 1];
    if (h !== 0) {
      for (let k = 0; k <= i; k++) d[k] = V[at(k, i + 1)] / h;
      for (let j = 0; j <= i; j++) {
        let g = 0;
        for (let k = 0; k <= i; k++) g += V[at(k, i + 1)] * V[at(k, j)];
        for (let k = 0; k <= i; k++) V[at(k, j)] -= g * d[k];
      }
    }
    for (let k = 0; k <= i; k++) V[at(k, i + 1)] = 0;
  }
  for (let j = 0; j < n; j++) { d[j] = V[at(n - 1, j)]; V[at(n - 1, j)] = 0; }
  V[at(n - 1, n - 1)] = 1; e[0] = 0;

  for (let i = 1; i < n; i++) e[i - 1] = e[i];
  e[n - 1] = 0;
  let f = 0, tst1 = 0;
  for (let l = 0; l < n; l++) {
    tst1 = Math.max(tst1, Math.abs(d[l]) + Math.abs(e[l]));
    let m = l;
    while (m < n - 1 && Math.abs(e[m]) > 2.22e-16 * tst1) m++;
    if (m > l) {
      let sweeps = 0;
      do {
        let g = d[l], p = (d[l + 1] - g) / (2 * e[l]), r = Math.hypot(p, 1);
        if (p < 0) r = -r;
        d[l] = e[l] / (p + r); d[l + 1] = e[l] * (p + r);
        const dl1 = d[l + 1];
        let h = g - d[l];
        for (let i = l + 2; i < n; i++) d[i] -= h;
        f += h; p = d[m];
        let c = 1, c2 = 1, c3 = 1, s = 0, s2 = 0;
        const el1 = e[l + 1];
        for (let i = m - 1; i >= l; i--) {
          c3 = c2; c2 = c; s2 = s;
          g = c * e[i]; h = c * p; r = Math.hypot(p, e[i]);
          e[i + 1] = s * r; s = e[i] / r; c = p / r;
          p = c * d[i] - s * g; d[i + 1] = h + s * (c * g + s * d[i]);
          for (let k = 0; k < n; k++) {
            const row = k * n + i;
            h = V[row + 1];
            V[row + 1] = s * V[row] + c * h; V[row] = c * V[row] - s * h;
          }
        }
        p = (-s * s2 * c3 * el1 * e[l]) / dl1;
        e[l] = s * p; d[l] = c * p;
      } while (Math.abs(e[l]) > 2.22e-16 * tst1 && ++sweeps < 60);
    }
    d[l] += f; e[l] = 0;
  }
  return { values: d, vectors: V };
}

function lowestModes(grid, wanted) {
  const { n, band } = grid;
  const L = factor(grid);
  const block = 4;
  const size = Math.min(n, Math.ceil((wanted * 2.1 + 24) / block) * block);
  const random = seededRandom(1966);
  const Q = [];
  const T = new Float64Array(size * size);

  const orthogonalize = (v, coeffs) => {
    for (let pass = 0; pass < 2; pass++) {
      for (let k = 0; k < Q.length; k++) {
        const c = dot(Q[k], v);
        addScaled(v, -c, Q[k]);
        if (coeffs) coeffs[k] += c;
      }
    }
    return Math.sqrt(dot(v, v));
  };
  const push = (v, norm) => {
    for (let i = 0; i < n; i++) v[i] /= norm;
    Q.push(v);
  };
  const pushRandom = () => {
    const v = Float64Array.from({ length: n }, () => random() - 0.5);
    push(v, orthogonalize(v, null));
  };

  while (Q.length < Math.min(block, size)) pushRandom();
  for (let j = 0; j < size; j++) {
    const v = Float64Array.from(Q[j]);
    solveInPlace(L, n, band, v);
    const before = Math.sqrt(dot(v, v));
    const coeffs = new Float64Array(size);
    const norm = orthogonalize(v, coeffs);
    for (let k = 0; k < Q.length; k++) T[k * size + j] = coeffs[k];
    if (Q.length < size) {
      if (norm > 1e-10 * before) {
        T[Q.length * size + j] = norm;
        push(v, norm);
      } else pushRandom();
    }
  }
  for (let i = 0; i < size; i++) {
    for (let j = 0; j < i; j++) {
      const mean = (T[i * size + j] + T[j * size + i]) / 2;
      T[i * size + j] = T[j * size + i] = mean;
    }
  }
  const { values, vectors } = symmetricEigen(T, size);
  const order = Array.from(values.keys()).sort((a, b) => values[b] - values[a]);
  const count = Math.min(wanted, size);
  const modes = [];
  for (let m = 0; m < count; m++) {
    const u = new Float64Array(n);
    for (let k = 0; k < size; k++) addScaled(u, vectors[k * size + order[m]], Q[k]);
    modes.push({ value: 1 / values[order[m]], u });
  }
  return modes;
}

/**
 * The lowest `count` modes of a drum with this outline.
 *
 * `lambda[m]` is in 1/length². `shapes` holds the mode shapes one after another,
 * each sampled at the `n` interior grid points and scaled to mean square 1.
 * `index` maps a grid cell (row * nx + column) to its interior point, or -1.
 */
export function solveDrum(poly, { count = 96, nodes = 6000 } = {}) {
  const grid = discretize(poly, nodes);
  const { n, nx, ny, h, x0, y0, area, index, link } = grid;
  const modes = lowestModes(grid, count).map(({ value, u }) => {
    // The grid slightly slows short waves. Measure how much from the mode's own
    // fourth derivatives and take it back out.
    let bend = 0;
    for (let i = 0; i < n; i++) {
      for (let s = 0; s < 4; s += 2) {
        const a = link[i * 4 + s], b = link[i * 4 + s + 1];
        if (a >= 0 && b >= 0) bend += (u[a] - 2 * u[i] + u[b]) ** 2;
      }
    }
    return { lambda: (value + bend / 12) / (h * h), u };
  });
  modes.sort((a, b) => a.lambda - b.lambda); // the correction can swap near-equals
  const lambda = Float64Array.from(modes, (mode) => mode.lambda);
  const shapes = new Float32Array(modes.length * n);
  modes.forEach(({ u }, m) => {
    let peak = 0;
    for (let i = 0; i < n; i++) if (Math.abs(u[i]) > Math.abs(peak)) peak = u[i];
    const scale = Math.sign(peak) * Math.sqrt(n);
    for (let i = 0; i < n; i++) shapes[m * n + i] = u[i] * scale;
  });
  return { n, nx, ny, h, x0, y0, area, index, lambda, shapes };
}
