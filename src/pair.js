// Two different outlines with exactly the same resonant frequencies, found by
// Carolyn Gordon, David Webb and Scott Wolpert in 1992. Both are made of seven
// copies of one triangle. Units: the short side of that triangle.
export const PAIR = [
  [0, 0, 0, 1, 2, 3, 2, 2, 3, 2, 2, 1, 1, 1, 1, 0],
  [1, 0, 0, 1, 0, 2, 2, 2, 2, 3, 3, 2, 2, 1, 1, 1],
];

/** The two outlines side by side, or stacked on a tall table, `lift` above centre. */
export function layPair(width, height, lift = 0) {
  const wide = width >= height;
  const [across, down] = wide ? [7.4, 3.6] : [3.6, 7.2];
  const unit = Math.floor(Math.min(width / across, height / down, 260));
  return PAIR.map((poly, i) => {
    const shift = Math.round((i ? 0.35 : -3.35) * unit);
    const centre = Math.round(-1.5 * unit);
    return poly.map((v, k) => v * unit + ((k % 2 === 0) === wide ? shift : centre) - (k % 2 ? Math.round(lift) : 0));
  });
}

/** True if these outlines are the pair, at any one size and anywhere. */
export function isPair(outlines) {
  if (outlines.length !== 2) return false;
  const size = (poly) => Math.max(...poly.filter((_, k) => k % 2 === 0)) - Math.min(...poly.filter((_, k) => k % 2 === 0));
  const unit = size(outlines[0]) / 3;
  const same = (poly, model) => poly.length === model.length
    && poly.every((v, k) => Math.abs(v - poly[k % 2] - (model[k] - model[k % 2]) * unit) < 0.5);
  return same(outlines[0], PAIR[0]) && same(outlines[1], PAIR[1]);
}
