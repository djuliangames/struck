// A whole table packed into the part of the address after the #, so sharing a
// kit needs no server: "v1.<tension>.<ring>.<drum>.<drum>...". Each outline
// point is two 12-bit numbers, which is exactly four base64 characters.

import { canRing } from './outline.js';

const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const MIDDLE = 2048;
const MAX_POINTS = 200;

const pack = (v) => {
  const n = Math.max(0, Math.min(4095, Math.round(v) + MIDDLE));
  return DIGITS[n >> 6] + DIGITS[n & 63];
};

export function encodeTable(outlines, { tension, ring }) {
  if (!outlines.length) return '';
  return ['v1', tension, ring, ...outlines.map((poly) => poly.map(pack).join(''))].join('.');
}

/** Returns { outlines, tuning }, or null if the text is not a table. */
export function decodeTable(text, maxDrums = 16) {
  const [version, tension, ring, ...packed] = text.replace(/^#/, '').split('.');
  if (version !== 'v1' || !packed.length || packed.length > maxDrums) return null;
  if (!/^-?\d{1,2}$/.test(tension) || !/^-?\d{1,2}$/.test(ring)) return null;
  const outlines = [];
  for (const drum of packed) {
    if (!/^[\w-]+$/.test(drum) || drum.length % 4 || drum.length > MAX_POINTS * 4) return null;
    const poly = [];
    for (let i = 0; i < drum.length; i += 2) poly.push(DIGITS.indexOf(drum[i]) * 64 + DIGITS.indexOf(drum[i + 1]) - MIDDLE);
    if (!canRing(poly)) return null;
    outlines.push(poly);
  }
  const limit = (v, most) => Math.max(-most, Math.min(most, Number(v)));
  return { outlines, tuning: { tension: limit(tension, 12), ring: limit(ring, 10) } };
}
