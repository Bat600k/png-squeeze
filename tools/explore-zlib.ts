// Experiment: every form x filter strategy, compressed by Node's zlib at level 9, as a ratio of the scale's bytes.
// usage: node tools/explore-zlib.ts <set dir> [ids...]

import { deflateSync, constants } from 'node:zlib';
import { formsOf, chunkOverhead } from '../src/forms.ts';
import { applyFilters, fixedFilters, minSumFilters, entropyFilters, adaptiveEntropyFilters } from '../src/filtering.ts';
import { loadSet } from './common.ts';

const [dir, ...ids] = process.argv.slice(2);
for (const inst of loadSet(dir, ids)) {
  const { width, height, rgba } = inst.image;
  const lines: string[] = [];
  for (const form of formsOf(rgba)) {
    const img = { samples: form.samples, width, height, bpp: form.bpp };
    const strategies: [string, Uint8Array][] = [
      ['f0', fixedFilters(height, 0)],
      ['f1', fixedFilters(height, 1)],
      ['f2', fixedFilters(height, 2)],
      ['f4', fixedFilters(height, 4)],
      ['minsum', minSumFilters(img)],
      ['entropy', entropyFilters(img)],
      ['adaptive', adaptiveEntropyFilters(img)],
    ];
    for (const [name, types] of strategies) {
      const raw = applyFilters(img, types);
      for (const strategy of [constants.Z_DEFAULT_STRATEGY, constants.Z_FILTERED]) {
        const z = deflateSync(raw, { level: 9, memLevel: 9, strategy }).length;
        const total = z + chunkOverhead(form) + 57;
        lines.push(`${form.name.padEnd(14)} ${name.padEnd(9)} s${strategy} ${(total / inst.scale).toFixed(4)}`);
      }
    }
  }
  console.log(`${inst.id} ${inst.theme} scale=${inst.scale}`);
  lines.sort((a, b) => Number(a.split(' ').at(-1)) - Number(b.split(' ').at(-1)));
  console.log('  ' + lines.slice(0, 6).join('\n  '));
}
