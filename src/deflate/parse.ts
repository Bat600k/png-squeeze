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

/** The parser's per-position buffers, sized for the longest range it will parse. */
export type ParseScratch = { stepLen: Uint16Array; stepDist: Uint16Array };

export function parseScratch(n: number): ParseScratch {
  return { stepLen: new Uint16Array(n + 1), stepDist: new Uint16Array(n + 1) };
}

/**
 * Appends to `lz` the cheapest parse of data[from, to) under `prices`, matches truncated at `to`. Every length of a
 * match up to `relaxCap` is tried as a way to end it; past that only its last `relaxTail` lengths are. Where a
 * match merely continues one of the previous position's (same distance, one byte shorter or both at the 258 cap),
 * the ends in between were already tried from the previous position at almost the same price, so only its first
 * `contCap` lengths and its full length are: this keeps long repeated regions, where every position holds a
 * 258-byte match, from costing 256 tries a byte.
 */
export function optimalParse(data: Uint8Array, m: Matches, from: number, to: number, prices: Prices, lz: Lz, work: ParseScratch, relaxCap = 258, relaxTail = 8, contCap = 258): void {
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

  for (let i = 0; i < n; i++) {
    const base = cost[i & mask];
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
    // The previous position's matches, to recognise continuations (none at the start of the range).
    const prevStart = i > 0 ? offset[pos - 1] : k;
    for (; k < end; k++) {
      const raw = mlen[k];
      let L = raw + MIN_MATCH;
      const d = mdist[k];
      if (L > room) L = room;
      const dc = base + distP[DIST_CODE[d]];
      // A continuation: the previous position had this distance one byte longer (or both at the 258 cap).
      let cont = false;
      for (let j = prevStart; j < offset[pos] && !cont; j++) cont = mdist[j] === d && (mlen[j] === raw + 1 || (raw === 255 && mlen[j] === 255));
      const cap = cont ? contCap : relaxCap;
      const top = L <= cap ? L : cap;
      // A continuation adds only one end the previous position could not reach: its full length.
      const tail = cont ? 0 : relaxTail;
      for (let l = shortest; l <= top; l++) {
        const t = dc + lenP[l];
        if (t < cost[(i + l) & mask]) {
          cost[(i + l) & mask] = t;
          stepLen[i + l] = l;
          stepDist[i + l] = d;
        }
      }
      if (L > top) {
        for (let l = Math.max(top + 1, shortest, L - tail); l <= L; l++) {
          const t = dc + lenP[l];
          if (t < cost[(i + l) & mask]) {
            cost[(i + l) & mask] = t;
            stepLen[i + l] = l;
            stepDist[i + l] = d;
          }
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
