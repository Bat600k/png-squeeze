// Choosing a filter for every row, and building the filtered scanline data (each row behind its filter byte).

import { deflateSync } from 'node:zlib';
import { filterRow } from './png/filters.ts';
import { streamDone } from './gc.ts';

export type Layout = { samples: Uint8Array; width: number; height: number; bpp: number };

/** The filtered data for a per-row choice of filter types. */
export function applyFilters(img: Layout, types: Uint8Array): Uint8Array {
  const stride = img.width * img.bpp;
  const raw = new Uint8Array(img.height * (stride + 1));
  for (let y = 0; y < img.height; y++) {
    const at = y * (stride + 1);
    raw[at] = types[y];
    const cur = img.samples.subarray(y * stride, (y + 1) * stride);
    const prev = y === 0 ? null : img.samples.subarray((y - 1) * stride, y * stride);
    filterRow(types[y], cur, prev, img.bpp, raw.subarray(at + 1, at + 1 + stride));
  }
  return raw;
}

/** One filter type for every row. */
export function fixedFilters(height: number, type: number): Uint8Array {
  return new Uint8Array(height).fill(type);
}

/** Calls `visit(y, t, filteredRow)` for every row and filter type; returns nothing. */
function forEachTrial(img: Layout, visit: (y: number, t: number, row: Uint8Array) => void): void {
  const stride = img.width * img.bpp;
  const row = new Uint8Array(stride);
  for (let y = 0; y < img.height; y++) {
    const cur = img.samples.subarray(y * stride, (y + 1) * stride);
    const prev = y === 0 ? null : img.samples.subarray((y - 1) * stride, y * stride);
    for (let t = 0; t < 5; t++) {
      filterRow(t, cur, prev, img.bpp, row);
      visit(y, t, row);
    }
  }
}

/** The PNG specification's minimum sum of absolute (signed) differences heuristic. */
export function minSumFilters(img: Layout): Uint8Array {
  const types = new Uint8Array(img.height);
  let best = Infinity;
  forEachTrial(img, (y, t, row) => {
    let s = 0;
    for (let i = 0; i < row.length; i++) {
      const v = row[i];
      s += v < 128 ? v : 256 - v;
    }
    if (t === 0 || s < best) {
      best = s;
      types[y] = t;
    }
  });
  return types;
}

// log2 table for integer counts, so entropy estimates need no transcendental calls in the hot loop.
const LOG2 = new Float64Array(1 << 16);
for (let i = 1; i < LOG2.length; i++) LOG2[i] = Math.log2(i);
const log2 = (n: number) => (n < LOG2.length ? LOG2[n] : Math.log2(n));

/**
 * Per row, the filter whose bytes cost the fewest bits under a running model of the bytes chosen so far
 * (adaptive order-0 statistics over a decaying window), a cheap stand-in for what Huffman coding will charge.
 */
export function adaptiveEntropyFilters(img: Layout, decay = 0.5): Uint8Array {
  const types = new Uint8Array(img.height);
  const stride = img.width * img.bpp;
  const model = new Float64Array(256).fill(1);
  let total = 256;
  const counts = new Uint32Array(256);
  const rows = Array.from({ length: 5 }, () => new Uint8Array(stride));
  for (let y = 0; y < img.height; y++) {
    const cur = img.samples.subarray(y * stride, (y + 1) * stride);
    const prev = y === 0 ? null : img.samples.subarray((y - 1) * stride, y * stride);
    let bestT = 0;
    let best = Infinity;
    for (let t = 0; t < 5; t++) {
      filterRow(t, cur, prev, img.bpp, rows[t]);
      const row = rows[t];
      let bits = 0;
      for (let i = 0; i < row.length; i++) bits -= Math.log2(model[row[i]] / total);
      if (bits < best) {
        best = bits;
        bestT = t;
      }
    }
    types[y] = bestT;
    counts.fill(0);
    const chosen = rows[bestT];
    for (let i = 0; i < chosen.length; i++) counts[chosen[i]]++;
    total = 0;
    for (let s = 0; s < 256; s++) {
      model[s] = model[s] * decay + counts[s] + 0.02;
      total += model[s];
    }
  }
  return types;
}

/** Per row, the filter whose bytes have the lowest order-0 entropy taken alone. */
export function entropyFilters(img: Layout): Uint8Array {
  const types = new Uint8Array(img.height);
  const counts = new Uint32Array(256);
  let best = Infinity;
  forEachTrial(img, (y, t, row) => {
    counts.fill(0);
    for (let i = 0; i < row.length; i++) counts[row[i]]++;
    let bits = row.length * log2(row.length);
    for (let s = 0; s < 256; s++) if (counts[s] > 1) bits -= counts[s] * log2(counts[s]);
    if (t === 0 || bits < best) {
      best = bits;
      types[y] = t;
    }
  });
  return types;
}

/** Whether rows [y0, y1) each equal the row above them. */
function sameRows(s: Uint8Array, stride: number, y0: number, y1: number): boolean {
  for (let i = y0 * stride; i < y1 * stride; i++) if (s[i] !== s[i - stride]) return false;
  return true;
}

function allZero(s: Uint8Array, from: number, to: number): boolean {
  for (let i = from; i < to; i++) if (s[i] !== 0) return false;
  return true;
}

export type BruteOptions = {
  /** zlib level the trials are weighed at. */
  level: number;
  /** Bytes of already chosen data given to zlib as the dictionary. */
  context: number;
  /** Keep a row unfiltered when that costs at most this fraction more than the best filter. */
  zeroBias: number;
  /** Rows after the current one, filtered the same way, weighed along with it. */
  lookahead: number;
  /** Keep the previous row's filter when that costs at most this fraction more than the best filter. */
  stickyBias: number;
  /** Rows given the chosen filter at each step (at most lookahead + 1): above 1, whole bands share a filter. */
  commit: number;
  /** Whether Average is among the filters tried (it is almost never chosen for colour data). */
  average: boolean;
};

// zlib output chunk for a trial: small enough to come from Node's shared buffer pool, so thousands of trials leave
// little garbage behind (the default, 16 KiB, is a fresh allocation per call).
const TRIAL_CHUNK = 2048;
// memLevel 8 makes the same choices as 9 on every test set with a smaller zlib state per trial.
const TRIAL_MEMLEVEL = 8;

export const BRUTE: BruteOptions = { level: 7, context: 32768, zeroBias: 0, lookahead: 0, stickyBias: 0, commit: 1, average: true };

/**
 * Per row, the filter whose row compresses smallest after the data already chosen: each trial is deflated by zlib
 * with the chosen data before it as the dictionary. With lookahead, the trial also holds the next rows filtered by
 * the same type, so a filter that keeps a run of similar rows consistent is not lost to a locally cheaper one.
 * Ties go to the lower type.
 */
export function bruteFilters(img: Layout, options: Partial<BruteOptions> = {}): Uint8Array {
  const { level, context, zeroBias, lookahead, stickyBias, average } = { ...BRUTE, ...options };
  const commit = Math.max(1, Math.min(options.commit ?? 1, lookahead + 1));
  const types = new Uint8Array(img.height);
  const stride = img.width * img.bpp;
  const raw = new Uint8Array(img.height * (stride + 1));
  const trial = new Uint8Array((lookahead + 1) * (stride + 1));
  const sizes = new Float64Array(5);
  for (let y = 0; y < img.height; y += commit) {
    const at = y * (stride + 1);
    const dict = raw.subarray(Math.max(0, at - context), at);
    const rows = Math.min(lookahead + 1, img.height - y);
    // Rows that repeat the row above filter to zeros under Up: only None and Up are worth weighing, and where the
    // rows are zeros themselves both write the same bytes, so nothing needs weighing at all.
    const repeat = y > 0 && sameRows(img.samples, stride, y, y + rows);
    const blank = repeat && allZero(img.samples, y * stride, (y + rows) * stride);
    sizes.fill(Infinity);
    let bestT = 0;
    for (let t = 0; t < 5 && !blank; t++) {
      if ((repeat && t !== 0 && t !== 2) || (t === 3 && !average)) continue;
      for (let k = 0; k < rows; k++) {
        const yy = y + k;
        const cur = img.samples.subarray(yy * stride, (yy + 1) * stride);
        const prev = yy === 0 ? null : img.samples.subarray((yy - 1) * stride, yy * stride);
        trial[k * (stride + 1)] = t;
        filterRow(t, cur, prev, img.bpp, trial.subarray(k * (stride + 1) + 1, (k + 1) * (stride + 1)));
      }
      const input = trial.subarray(0, rows * (stride + 1));
      sizes[t] = deflateSync(input, dict.length > 0 ? { level, memLevel: TRIAL_MEMLEVEL, chunkSize: TRIAL_CHUNK, dictionary: dict } : { level, memLevel: TRIAL_MEMLEVEL, chunkSize: TRIAL_CHUNK }).length;
      streamDone();
      if (sizes[t] < sizes[bestT]) bestT = t;
    }
    // Unfiltered rows keep matching unfiltered rows above them; prefer them unless a filter clearly wins.
    if (zeroBias > 0 && sizes[0] <= sizes[bestT] * (1 + zeroBias)) bestT = 0;
    else if (stickyBias > 0 && y > 0 && sizes[types[y - 1]] <= sizes[bestT] * (1 + stickyBias)) bestT = types[y - 1];
    for (let yy = y; yy < Math.min(y + commit, img.height); yy++) {
      types[yy] = bestT;
      const cur = img.samples.subarray(yy * stride, (yy + 1) * stride);
      const prev = yy === 0 ? null : img.samples.subarray((yy - 1) * stride, yy * stride);
      const a = yy * (stride + 1);
      raw[a] = bestT;
      filterRow(bestT, cur, prev, img.bpp, raw.subarray(a + 1, a + 1 + stride));
    }
  }
  return types;
}


/**
 * A plan stitched band by band from several plans: for each band of `band` rows, in order, the plan whose rows
 * compress smallest after the stitched data so far (zlib with that data as the dictionary). Regions that suit
 * different plans (flat interface rows, photographs) each get the one that serves them.
 */
export function stitchPlans(img: Layout, plans: Uint8Array[], band = 16, level = 6, context = 32768): Uint8Array {
  const stride = img.width * img.bpp;
  const raws = plans.map((p) => applyFilters(img, p));
  const out = new Uint8Array(img.height);
  const stitched = new Uint8Array(img.height * (stride + 1));
  for (let y = 0; y < img.height; y += band) {
    const y1 = Math.min(img.height, y + band);
    const at = y * (stride + 1);
    const end = y1 * (stride + 1);
    const dict = stitched.subarray(Math.max(0, at - context), at);
    let best = Infinity;
    let pick = 0;
    for (let k = 0; k < plans.length; k++) {
      // Plans that agree on every row of the band cost the same: weigh each distinct band once.
      let dup = -1;
      for (let j = 0; j < k && dup < 0; j++) {
        let same = true;
        for (let r = y; r < y1 && same; r++) same = plans[j][r] === plans[k][r];
        if (same) dup = j;
      }
      if (dup >= 0) continue;
      const input = raws[k].subarray(at, end);
      const size = deflateSync(input, dict.length > 0 ? { level, memLevel: TRIAL_MEMLEVEL, chunkSize: TRIAL_CHUNK, dictionary: dict } : { level, memLevel: TRIAL_MEMLEVEL, chunkSize: TRIAL_CHUNK }).length;
      streamDone();
      if (size < best) {
        best = size;
        pick = k;
      }
    }
    stitched.set(raws[pick].subarray(at, end), at);
    for (let r = y; r < y1; r++) out[r] = plans[pick][r];
  }
  return out;
}

/** Up for every row identical to the row above (it filters to zeros), no filter elsewhere. */
export function exactUpFilters(img: Layout): Uint8Array {
  const stride = img.width * img.bpp;
  const types = new Uint8Array(img.height);
  const s = img.samples;
  for (let y = 1; y < img.height; y++) {
    let i = 0;
    const a = y * stride;
    const b = a - stride;
    while (i < stride && s[a + i] === s[b + i]) i++;
    if (i === stride) types[y] = 2;
  }
  return types;
}
