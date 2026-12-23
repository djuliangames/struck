export const cents = (lambda, k) => 1200 * Math.log2(Math.sqrt(lambda) / k);

export const circle = (r = 1, cx = 0, cy = 0, steps = 720) => {
  const p = [];
  for (let i = 0; i < steps; i++) {
    const t = (i * 2 * Math.PI) / steps;
    p.push(cx + r * Math.cos(t), cy + r * Math.sin(t));
  }
  return p;
};

const besselJ = (m, x) => {
  let sum = 0;
  for (let i = 0; i < 200; i++) {
    const t = ((i + 0.5) * Math.PI) / 200;
    sum += Math.cos(m * t - x * Math.sin(t));
  }
  return sum / 200;
};

/** Exact wavenumbers of the unit circular drum: zeros of Bessel functions. */
export function circleWavenumbers(limit = 23) {
  const zeros = [];
  for (let m = 0; m < limit; m++) {
    const step = 0.05;
    let before = besselJ(m, Math.max(m, 0.5));
    for (let x = Math.max(m, 0.5); x < limit; x += step) {
      const after = besselJ(m, x + step);
      if (before * after < 0) {
        let lo = x, hi = x + step;
        for (let k = 0; k < 40; k++) {
          const mid = (lo + hi) / 2;
          if (before * besselJ(m, mid) <= 0) hi = mid; else lo = mid;
        }
        zeros.push(lo);
        if (m) zeros.push(lo); // one across, one rotated
      }
      before = after;
    }
  }
  return zeros.sort((a, b) => a - b);
}

/** Exact wavenumbers of the unit square drum. */
export function squareWavenumbers() {
  const k = [];
  for (let a = 1; a < 25; a++) for (let b = 1; b < 25; b++) k.push(Math.PI * Math.hypot(a, b));
  return k.sort((a, b) => a - b);
}
