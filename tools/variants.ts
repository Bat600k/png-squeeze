// Experiment: many filter plans per image, each weighed by zlib and by our own deflate, saved as JSON so selection
// rules can be compared offline. usage: node tools/variants.ts <set dir> <out.json>
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { formsOf, chunkOverhead } from '../src/forms.ts';
import { applyFilters, bruteFilters, entropyFilters, fixedFilters, minSumFilters, type BruteOptions } from '../src/filtering.ts';
import { zlibCompress } from '../src/deflate/index.ts';
import { loadSet } from './common.ts';

const [dir, outFile, which] = process.argv.slice(2);
const allPlans: [string, Partial<BruteOptions> | string][] = [
  ['none', 'none'], ['paeth', 'paeth'], ['minsum', 'minsum'], ['entropy', 'entropy'],
  ['b7', {}], ['b7L1', { lookahead: 1 }], ['b7z', { zeroBias: 0.3 }], ['b7zL1', { zeroBias: 0.3, lookahead: 1 }],
  ['b7z15L1', { zeroBias: 0.15, lookahead: 1 }], ['b7z50L1', { zeroBias: 0.5, lookahead: 1 }], ['b7zL2', { zeroBias: 0.3, lookahead: 2 }],
  ['b7s10L1', { stickyBias: 0.1, lookahead: 1 }], ['b8zL1', { level: 8, zeroBias: 0.3, lookahead: 1 }], ['b6zL1', { level: 6, zeroBias: 0.3, lookahead: 1 }],
  ['band2zL1', { lookahead: 2, commit: 2, zeroBias: 0.3 }], ['band4z', { lookahead: 3, commit: 4, zeroBias: 0.3 }], ['band8z', { lookahead: 7, commit: 8, zeroBias: 0.3 }],
  ['band4', { lookahead: 3, commit: 4 }], ['band2L1', { lookahead: 2, commit: 2 }], ['b7L2', { lookahead: 2 }],
];
// An optional comma-separated list of plan names limits the run to those plans.
const plans = which ? allPlans.filter(([name]) => which.split(',').includes(name)) : allPlans;
const results: object[] = [];
for (const inst of loadSet(dir)) {
  const form = formsOf(inst.image.rgba).at(-1)!;
  if (form.colourType === 3) continue;
  const img = { samples: form.samples, width: inst.image.width, height: inst.image.height, bpp: form.bpp };
  const row: Record<string, unknown> = { id: inst.id, theme: inst.theme, scale: inst.scale, floor: inst.floor, target: inst.target };
  for (const [name, p] of plans) {
    const t0 = performance.now();
    const types = p === 'none' ? fixedFilters(img.height, 0) : p === 'paeth' ? fixedFilters(img.height, 4) : p === 'minsum' ? minSumFilters(img) : p === 'entropy' ? entropyFilters(img) : bruteFilters(img, p as Partial<BruteOptions>);
    const ms = performance.now() - t0;
    const raw = applyFilters(img, types);
    const extra = chunkOverhead(form) + 57;
    row[name] = { zlib: deflateSync(raw, { level: 9, memLevel: 9 }).length + extra, own: zlibCompress(raw).length + extra, ms: Math.round(ms) };
  }
  results.push(row);
  console.log(inst.id, JSON.stringify(row).slice(0, 200));
}
writeFileSync(outFile, JSON.stringify(results, null, 1));
