// Experiment: which matches does the optimal parse use at positions the skip mode never searches?
// usage: node tools/skip-analysis.ts <dump dir> <file>
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { findMatches } from '../src/deflate/matcher.ts';
import { optimalParse, parseScratch, pricesFromCounts } from '../src/deflate/parse.ts';
import { histogram, newLz } from '../src/deflate/block.ts';
const [dir, file] = process.argv.slice(2);
const data = new Uint8Array(readFileSync(join(dir, file)));
const n = data.length;
// Skipped positions under the default (skip) mode.
const ms = findMatches(data, { depth: 512, nice: 258, keep: 4 });
const skipped = new Uint8Array(n);
for (let i = 0; i < n; i++) {
  const e = ms.offset[i + 1];
  if (e > ms.offset[i] && ms.len[e - 1] + 3 >= 258) for (let j = i + 1; j < Math.min(n, i + 258); j++) skipped[j] = 1;
}
let sk = 0;
for (let i = 0; i < n; i++) sk += skipped[i];
const m = findMatches(data, { depth: 512, nice: 258, keep: 4, noSkip: true });
const work = parseScratch(n);
let lz = newLz(n);
let prices = pricesFromCounts(new Uint32Array(286).fill(1), new Uint32Array(30).fill(1));
for (let p = 0; p < 4; p++) {
  lz = newLz(n);
  optimalParse(data, m, 0, n, prices, lz, work);
  const h = histogram(lz, 0, lz.count);
  prices = pricesFromCounts(h.litlen, h.dist);
}
let pos = 0;
const stats = { matches: 0, inSkipped: 0, bytesInSkipped: 0, sameDistAsPrev: 0, lenHist: new Map<string, number>(), prevLen258: 0 };
let prevDist = -1;
let prevLen = 0;
for (let k = 0; k < lz.count; k++) {
  const l = lz.len[k];
  if (l > 0) {
    stats.matches++;
    if (skipped[pos]) {
      stats.inSkipped++;
      stats.bytesInSkipped += l;
      if (lz.dist[k] === prevDist) stats.sameDistAsPrev++;
      if (prevLen === 258) stats.prevLen258++;
      const b = l >= 258 ? '258' : l >= 100 ? '100-257' : l >= 20 ? '20-99' : '3-19';
      stats.lenHist.set(b, (stats.lenHist.get(b) ?? 0) + 1);
    }
    prevDist = lz.dist[k];
    prevLen = l;
    pos += l;
  } else {
    prevLen = 0;
    pos++;
  }
}
console.log(file, 'n', n, 'skipped positions', sk, 'symbols', lz.count, JSON.stringify({ ...stats, lenHist: Object.fromEntries(stats.lenHist) }));
