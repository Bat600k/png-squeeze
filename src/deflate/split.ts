// Block splitting: where to start new DEFLATE blocks so that each gets Huffman trees fitted to its own content.
//
// Works on a parse (the symbol stream). Candidate cuts sit on a grid of symbol positions. A range is split in two
// where an entropy estimate of the two halves is lowest, but only when the exact cost of the two blocks (trees,
// header and data, as they would be written) beats the exact cost of the range as one block; each half is then
// tried again, so the blocks only ever get cheaper.

import { dynamicBits, type Histogram, type Lz } from './block.ts';
import { DIST_CODE, LENGTH_CODE } from './tables.ts';

const SYMS = 286 + 30;

// c * log2(c) for small counts, the inner term of every entropy estimate.
const XLOGX = new Float64Array(1 << 16);
for (let c = 1; c < XLOGX.length; c++) XLOGX[c] = c * Math.log2(c);
const xlogx = (c: number) => (c < XLOGX.length ? XLOGX[c] : c * Math.log2(c));

/** Prefix histograms of the parse at every `step` symbols, and the byte position of each grid point. */
type Grid = { points: number; step: number; prefix: Int32Array; bytes: Float64Array; symbol: Int32Array };

function gridOf(lz: Lz, step: number): Grid {
  const points = Math.ceil(lz.count / step) + 1;
  const prefix = new Int32Array(points * SYMS);
  const bytes = new Float64Array(points);
  const symbol = new Int32Array(points);
  const run = new Int32Array(SYMS);
  let pos = 0;
  let g = 1;
  for (let i = 0; i < lz.count; i++) {
    const l = lz.len[i];
    if (l === 0) {
      run[lz.dist[i]]++;
      pos++;
    } else {
      run[257 + LENGTH_CODE[l]]++;
      run[286 + DIST_CODE[lz.dist[i]]]++;
      pos += l;
    }
    if ((i + 1) % step === 0 || i + 1 === lz.count) {
      prefix.set(run, g * SYMS);
      bytes[g] = pos;
      symbol[g] = i + 1;
      g++;
    }
  }
  return { points: g, step, prefix, bytes, symbol };
}

const scratch = new Int32Array(SYMS);

/** Entropy estimate (bits, without headers or extra bits) of grid range [a, b). */
function estimate(grid: Grid, a: number, b: number): number {
  const pa = a * SYMS;
  const pb = b * SYMS;
  let litTotal = 1;
  let distTotal = 0;
  let used = 1;
  let bits = 0;
  const p = grid.prefix;
  for (let s = 0; s < 286; s++) {
    const c = p[pb + s] - p[pa + s];
    if (c > 0) {
      litTotal += c;
      bits -= xlogx(c);
      used++;
    }
  }
  for (let s = 286; s < SYMS; s++) {
    const c = p[pb + s] - p[pa + s];
    if (c > 0) {
      distTotal += c;
      bits -= xlogx(c);
      used++;
    }
  }
  return bits + xlogx(litTotal) + xlogx(distTotal) + 4 * used;
}

/** Exact bits of grid range [a, b) as one dynamic block. */
function exact(grid: Grid, a: number, b: number): number {
  const pa = a * SYMS;
  const pb = b * SYMS;
  for (let s = 0; s < SYMS; s++) scratch[s] = grid.prefix[pb + s] - grid.prefix[pa + s];
  const h: Histogram = { litlen: new Uint32Array(286), dist: new Uint32Array(30) };
  for (let s = 0; s < 286; s++) h.litlen[s] = scratch[s];
  for (let s = 0; s < 30; s++) h.dist[s] = scratch[286 + s];
  h.litlen[256] = 1;
  return dynamicBits(h);
}

/**
 * Splits the parse into blocks. Returns the cuts as symbol indices (first 0, last lz.count); the byte position of
 * each cut follows from the parse.
 */
export function splitSymbols(lz: Lz, maxBlocks = 64, gridPoints = 1500, tries = 3): number[] {
  const step = Math.max(16, Math.ceil(lz.count / gridPoints));
  const grid = gridOf(lz, step);
  const last = grid.points - 1;
  const cuts = new Set<number>([0, last]);
  const todo: [number, number, number][] = [[0, last, exact(grid, 0, last)]];
  while (todo.length > 0 && cuts.size - 1 < maxBlocks) {
    const [a, b, whole] = todo.pop() as [number, number, number];
    if (b - a < 2) continue;
    // Rank the interior cut points by estimate, then check the most promising exactly.
    const ranked: [number, number][] = [];
    for (let s = a + 1; s < b; s++) ranked.push([estimate(grid, a, s) + estimate(grid, s, b), s]);
    ranked.sort((x, y) => x[0] - y[0]);
    let bestS = -1;
    let bestL = 0;
    let bestR = 0;
    let bestSum = whole;
    for (let k = 0; k < Math.min(tries, ranked.length); k++) {
      const s = ranked[k][1];
      const l = exact(grid, a, s);
      const r = exact(grid, s, b);
      if (l + r < bestSum) {
        bestSum = l + r;
        bestS = s;
        bestL = l;
        bestR = r;
      }
    }
    if (bestS < 0) continue;
    cuts.add(bestS);
    todo.push([a, bestS, bestL], [bestS, b, bestR]);
  }
  return [...cuts].sort((x, y) => x - y).map((g) => grid.symbol[g]);
}

