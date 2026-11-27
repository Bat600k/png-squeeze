// Development aid: runs one parse pass over a saved candidate and checks every match against the data.
// usage: node tools/check-parse.ts <raw file>
import { readFileSync } from 'node:fs';
import { findMatches } from '../src/deflate/matcher.ts';
import { optimalParse, parseScratch, pricesFromCounts } from '../src/deflate/parse.ts';
import { histogram, newLz } from '../src/deflate/block.ts';
const data = new Uint8Array(readFileSync(process.argv[2]));
const n = data.length;
const m = findMatches(data, { depth: 512, nice: 258, keep: 4, noSkip: true });
// Matches themselves.
let bad = 0;
for (let i = 0; i < n && bad < 3; i++) for (let k = m.offset[i]; k < m.offset[i + 1]; k++) {
  const L = m.len[k] + 3, d = m.dist[k];
  for (let x = 0; x < L; x++) if (data[i + x] !== data[i + x - d]) { console.log('bad match at', i, 'len', L, 'dist', d, 'mismatch at', x); bad++; break; }
}
const from = Number(process.argv[3] ?? 0), to = Number(process.argv[4] ?? n);
const work = parseScratch(n);
let prices = pricesFromCounts(new Uint32Array(286).fill(1), new Uint32Array(30).fill(1));
for (let pass = 0; pass < 3; pass++) {
  const lz = newLz(n);
  optimalParse(data, m, from, to, prices, lz, work);
  let pos = from;
  for (let s = 0; s < lz.count; s++) {
    const l = lz.len[s];
    if (l === 0) { if (lz.dist[s] !== data[pos]) { console.log('bad literal at', pos); break; } pos++; continue; }
    const d = lz.dist[s];
    let ok = l >= 3 && l <= 258 && d >= 1 && d <= pos && pos + l <= to;
    for (let x = 0; ok && x < l; x++) if (data[pos + x] !== data[pos + x - d]) ok = false;
    if (!ok) { console.log(`pass ${pass}: bad symbol ${s} at ${pos}: len ${l} dist ${d}`); break; }
    pos += l;
  }
  console.log(`pass ${pass}: ${lz.count} symbols, covers ${pos - from} of ${to - from}`);
  const h = histogram(lz, 0, lz.count);
  prices = pricesFromCounts(h.litlen, h.dist);
}
