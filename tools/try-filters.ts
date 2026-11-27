// Experiment: filter strategies compared through our own deflate (a lighter setting for speed).
// usage: node tools/try-filters.ts <set dir> [ids...]

import { formsOf, chunkOverhead } from '../src/forms.ts';
import { applyFilters, fixedFilters, minSumFilters, entropyFilters, bruteFilters, adaptiveEntropyFilters } from '../src/filtering.ts';
import { zlibCompress, DEFAULT_OPTIONS } from '../src/deflate/index.ts';
import { loadSet } from './common.ts';

const [dir, ...ids] = process.argv.slice(2);
const opts = { ...DEFAULT_OPTIONS, ...JSON.parse(process.env.OPTS ?? '{}') };
for (const inst of loadSet(dir, ids)) {
  const { width, height, rgba } = inst.image;
  const forms = formsOf(rgba);
  const form = forms.find((f) => f.name === 'palette/count') ?? forms.at(-1)!;
  const img = { samples: form.samples, width, height, bpp: form.bpp };
  const out: string[] = [];
  for (const [name, make] of [
    ['b7zL1', () => bruteFilters(img, { zeroBias: 0.3, lookahead: 1 })],
    ['band4', () => bruteFilters(img, { lookahead: 3, commit: 4 })],
    ['band4z', () => bruteFilters(img, { lookahead: 3, commit: 4, zeroBias: 0.3 })],
    ['band8z', () => bruteFilters(img, { lookahead: 7, commit: 8, zeroBias: 0.3 })],
    ['band2zL1', () => bruteFilters(img, { lookahead: 2, commit: 2, zeroBias: 0.3 })],
  ] as [string, () => Uint8Array][]) {
    const t0 = performance.now();
    const types = make();
    const t1 = performance.now();
    const size = zlibCompress(applyFilters(img, types), opts).length + chunkOverhead(form) + 57;
    out.push(`${name} ${(size / inst.scale).toFixed(4)} (${(t1 - t0).toFixed(0)}ms)`);
  }
  console.log(`${inst.id} ${inst.theme.padEnd(5)} ${form.name.padEnd(8)} ${out.join('  ')}`);
}
