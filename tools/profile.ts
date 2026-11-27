// Development aid: times the deflate phases on one image's unfiltered (0) or entropy-filtered (e) data.
// usage: node tools/profile.ts <set dir> <id> [0|e]

import { formsOf } from '../src/forms.ts';
import { applyFilters, fixedFilters, entropyFilters } from '../src/filtering.ts';
import { findMatches } from '../src/deflate/matcher.ts';
import { optimalParse, pricesFromCounts } from '../src/deflate/parse.ts';
import { newLz, histogram } from '../src/deflate/block.ts';
import { splitSymbols } from '../src/deflate/split.ts';
import { DEFAULT_OPTIONS } from '../src/deflate/index.ts';
import { loadSet } from './common.ts';

const [dir, id, filt] = process.argv.slice(2);
const inst = loadSet(dir, [id])[0];
const form = formsOf(inst.image.rgba).at(-1)!;
const img = { samples: form.samples, width: inst.image.width, height: inst.image.height, bpp: form.bpp };
const raw = applyFilters(img, filt === 'e' ? entropyFilters(img) : fixedFilters(img.height, 0));
const time = (label: string, f: () => string) => {
  const t = performance.now();
  const note = f();
  console.log(`${label.padEnd(8)} ${(performance.now() - t).toFixed(0).padStart(6)} ms  ${note}`);
};
let m = findMatches(raw, { depth: 1, nice: 258 });
time('matches', () => {
  m = findMatches(raw, { depth: DEFAULT_OPTIONS.depth, nice: DEFAULT_OPTIONS.nice });
  return `${m.len.length} entries over ${raw.length} bytes`;
});
let lz = newLz(raw.length);
time('parse', () => {
  optimalParse(raw, m, 0, raw.length, pricesFromCounts(new Uint32Array(286).fill(1), new Uint32Array(30).fill(1)), lz);
  return `${lz.count} symbols`;
});
for (let p = 2; p <= 3; p++) {
  time(`parse${p}`, () => {
    const h = histogram(lz, 0, lz.count);
    lz = newLz(raw.length);
    optimalParse(raw, m, 0, raw.length, pricesFromCounts(h.litlen, h.dist), lz);
    return `${lz.count} symbols`;
  });
}
time('split', () => `${splitSymbols(lz, DEFAULT_OPTIONS.maxBlocks).length - 1} blocks`);
