// A whole table packed into the part of the address after the #, so sharing a
// kit needs no server: "v2.<tension>.<ring>.<tempo>.<tuned>.<item>.<item>...", where
// an item is "d" and a drum or "m" and a mallet line. Each point is two 12-bit numbers, which is exactly four base64 characters.

import { canRing, canRun } from './outline.js';

const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const MIDDLE = 2048;
const MAX_POINTS = 200;

const pack = (v) => {
  const n = Math.max(0, Math.min(4095, Math.round(v) + MIDDLE));
  return DIGITS[n >> 6] + DIGITS[n & 63];
};

export function encodeTable({ drums, lines = [] }, { tension, ring, tempo, tuned }) {
  if (!drums.length && !lines.length) return '';
  const items = (kind, polys) => polys.map((poly) => kind + poly.map(pack).join(''));
  return ['v2', tension, ring, tempo, tuned ? 1 : 0, ...items('d', drums), ...items('m', lines)].join('.');
}

function unpack(text) {
  if (!/^[\w-]+$/.test(text) || text.length % 4 || text.length > MAX_POINTS * 4) return null;
  const poly = [];
  for (let i = 0; i < text.length; i += 2) poly.push(DIGITS.indexOf(text[i]) * 64 + DIGITS.indexOf(text[i + 1]) - MIDDLE);
  return poly;
}

/** Returns { drums, lines, tuning }, or null if the text is not a table. */
export function decodeTable(text, maxDrums = 16, maxLines = 6) {
  const parts = text.replace(/^#/, '').split('.');
  const version = parts.shift();
  if (version !== 'v1' && version !== 'v2') return null;
  const settings = parts.splice(0, version === 'v1' ? 2 : 4);
  if (!parts.length || !settings.every((v) => /^-?\d{1,3}$/.test(v))) return null;
  // The first version held only drums, and none of them were pulled to a scale.
  const [tension, ring, tempo = 96, tuned = 0] = settings.map(Number);
  const drums = [], lines = [];
  for (const part of parts) {
    const kind = version === 'v1' ? 'd' : part[0];
    const poly = unpack(version === 'v1' ? part : part.slice(1));
    if (!poly) return null;
    if (kind === 'd' && canRing(poly)) drums.push(poly);
    else if (kind === 'm' && canRun(poly)) lines.push(poly);
    else return null;
  }
  if (drums.length > maxDrums || lines.length > maxLines) return null;
  const limit = (v, least, most) => Math.max(least, Math.min(most, v));
  return {
    drums, lines,
    tuning: { tension: limit(tension, -24, 12), ring: limit(ring, -10, 10), tempo: limit(tempo, 50, 180), tuned: tuned === 1 },
  };
}
