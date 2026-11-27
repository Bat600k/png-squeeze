// Optimal parsing: the cheapest sequence of literals and matches for a byte range under a given price of every
// symbol (in bits), by a shortest-path pass over the positions, then a walk back from the end.

import { type Lz } from './block.ts';
import { type Matches } from './matcher.ts';
import { DIST_CODE, DIST_EXTRA, LENGTH_CODE, LENGTH_EXTRA, MIN_MATCH } from './tables.ts';

/** Bits each symbol costs: literal bytes, match lengths 0..258 (code plus extra bits) and distance codes 0..29. */
export type Prices = { lit: Float64Array; len: Float64Array; dist: Float64Array };

/** Prices from Huffman-ish code lengths per alphabet symbol (litlen 0..285, dist 0..29). */
export function pricesFromLengths(litlen: ArrayLike<number>, dist: ArrayLike<number>): Prices {
  const lit = new Float64Array(256);
  for (let s = 0; s < 256; s++) lit[s] = litlen[s];
  const len = new Float64Array(259);
  for (let l = MIN_MATCH; l <= 258; l++) {
    const c = LENGTH_CODE[l];
    len[l] = litlen[257 + c] + LENGTH_EXTRA[c];
  }
  const dp = new Float64Array(30);
  for (let c = 0; c < 30; c++) dp[c] = dist[c] + DIST_EXTRA[c];
  return { lit, len, dist: dp };
}

/** Prices from symbol counts by their information content, unseen symbols charged as if seen `floor` times. */
export function pricesFromCounts(litlen: ArrayLike<number>, dist: ArrayLike<number>, floor = 0.5): Prices {
  const toBits = (counts: ArrayLike<number>, n: number) => {
    let total = 0;
    for (let i = 0; i < n; i++) total += Math.max(counts[i], floor);
    const bits = new Float64Array(n);
    for (let i = 0; i < n; i++) bits[i] = Math.log2(total / Math.max(counts[i], floor));
    return bits;
  };
  return pricesFromLengths(toBits(litlen, 286), toBits(dist, 30));
}

// Arrival costs are only ever needed up to MAX_MATCH positions ahead, so they live in a ring; the step taken to reach
// each position is kept for the whole range, for the walk back, in buffers the caller owns.
const RING = 512;
const ring = new Float64Array(RING);
// Length-price rises, rebuilt for each parse (see optimalParse).
const upLen = new Uint16Array(260);
const upRise = new Float64Array(260);
const upFrom = new Uint16Array(261);

/** The parser's per-position buffers, sized for the longest range it will parse. */
export type ParseScratch = { stepLen: Uint16Array; stepDist: Uint16Array };

export function parseScratch(n: number): ParseScratch {
  return { stepLen: new Uint16Array(n + 1), stepDist: new Uint16Array(n + 1) };
}

/**
 * Appends to `lz` the cheapest parse of data[from, to) under `prices`, matches truncated at `to`. Every length of
 * a match up to `relaxCap` is tried as a way to end it; past that only its last `relaxTail` lengths are.
 *
 * Long repeated regions hold a 258-byte match at every position, and trying all its lengths everywhere would cost
 * 256 tries a byte. Most are provably useless: when a match continues one of the previous position's (same
 * distance, one byte shorter, or both at the cap), ending it at i + l costs cost[i] + len(l) against the previous
 * position's cost[i - 1] + len(l + 1) for the same end. Length prices are flat within each length code, so with
 * delta = cost[i] - cost[i - 1] the continuation can only win where delta < 0 (a seam, typically right after a
 * 258-byte match ended) or at the code boundaries where len(l + 1) - len(l) exceeds delta. Only those lengths, and
 * the full length (a new end), are tried. The result is the same parse as trying every length.
 */
export function optimalParse(data: Uint8Array, m: Matches, from: number, to: number, prices: Prices, lz: Lz, work: ParseScratch, relaxCap = 258, relaxTail = 8): void {
  const n = to - from;
  const { stepLen, stepDist } = work;
  const cost = ring;
  const mask = RING - 1;
  cost.fill(Infinity);
  cost[0] = 0;
  const litP = prices.lit;
  const lenP = prices.len;
  const distP = prices.dist;
  const { offset, len: mlen, dist: mdist } = m;
  // The lengths l where the price goes up from l to l + 1, with the rise; upFrom[l] is the first of them at or above
  // l, so a range of lengths maps straight to a range of them.
  let ups = 0;
  for (let l = MIN_MATCH; l < 258; l++) {
    const rise = lenP[l + 1] - lenP[l];
    upFrom[l] = ups;
    if (rise > 0) {
      upLen[ups] = l;
      upRise[ups] = rise;
      ups++;
    }
  }
  upFrom[258] = ups;
  upFrom[259] = ups;
  let prevBase = Infinity;

  for (let i = 0; i < n; i++) {
    const base = cost[i & mask];
    const delta = base - prevBase;
    prevBase = base;
    // This slot next serves position i + RING.
    cost[i & mask] = Infinity;
    const pos = from + i;
    const c = base + litP[data[pos]];
    if (c < cost[(i + 1) & mask]) {
      cost[(i + 1) & mask] = c;
      stepLen[i + 1] = 1;
    }
    const room = n - i;
    const end = offset[pos + 1];
    let k = offset[pos];
    if (k === end) continue;
    let shortest = MIN_MATCH;
    // The previous position's matches (none at the start of the range), to recognise continuations.
    const prevStart = i > 0 ? offset[pos - 1] : k;
    const prevEnd = i > 0 ? k : k;
    for (; k < end; k++) {
      const raw = mlen[k];
      let L = raw + MIN_MATCH;
      const d = mdist[k];
      if (L > room) L = room;
      // Fewer than three bytes left in the range: no match fits.
      if (L < MIN_MATCH) break;
      const dc = base + distP[DIST_CODE[d]];
      // The previous position's entry this one continues, and where that entry's tried lengths began.
      let from1 = -1;
      for (let j = prevStart; j < prevEnd; j++) {
        if (mdist[j] === d && (mlen[j] === raw + 1 || (raw === 255 && mlen[j] === 255))) {
          from1 = j === prevStart ? MIN_MATCH : mlen[j - 1] + MIN_MATCH + 1;
          break;
        }
      }
      if (from1 < 0 || delta < 0) {
        // Not a continuation, or a seam: every length (up to relaxCap, then the last relaxTail).
        const top = L <= relaxCap ? L : relaxCap;
        for (let l = shortest; l <= top; l++) {
          const t = dc + lenP[l];
          if (t < cost[(i + l) & mask]) {
            cost[(i + l) & mask] = t;
            stepLen[i + l] = l;
            stepDist[i + l] = d;
          }
        }
        for (let l = Math.max(top + 1, shortest, L - relaxTail); l <= L; l++) {
          const t = dc + lenP[l];
          if (t < cost[(i + l) & mask]) {
            cost[(i + l) & mask] = t;
            stepLen[i + l] = l;
            stepDist[i + l] = d;
          }
        }
      } else {
        // Lengths below what the previous position tried at this distance are not covered by it.
        const lo = from1 - 1 > shortest ? from1 - 1 : shortest;
        for (let l = shortest; l < lo && l <= L; l++) {
          const t = dc + lenP[l];
          if (t < cost[(i + l) & mask]) {
            cost[(i + l) & mask] = t;
            stepLen[i + l] = l;
            stepDist[i + l] = d;
          }
        }
        const uEnd = upFrom[L];
        for (let u = upFrom[lo]; u < uEnd; u++) {
          if (upRise[u] <= delta) continue;
          const l = upLen[u];
          const t = dc + lenP[l];
          if (t < cost[(i + l) & mask]) {
            cost[(i + l) & mask] = t;
            stepLen[i + l] = l;
            stepDist[i + l] = d;
          }
        }
        const t = dc + lenP[L];
        if (t < cost[(i + L) & mask]) {
          cost[(i + L) & mask] = t;
          stepLen[i + L] = L;
          stepDist[i + L] = d;
        }
      }
      if (L >= room) break;
      shortest = L + 1;
    }
  }

  // Walk back from the end, then emit the steps in order.
  let steps = 0;
  for (let i = n; i > 0; i -= stepLen[i]) steps++;
  let at = lz.count + steps;
  lz.count = at;
  for (let i = n; i > 0; ) {
    const l = stepLen[i];
    at--;
    if (l === 1) {
      lz.len[at] = 0;
      lz.dist[at] = data[from + i - 1];
    } else {
      lz.len[at] = l;
      lz.dist[at] = stepDist[i];
    }
    i -= l;
  }
}
