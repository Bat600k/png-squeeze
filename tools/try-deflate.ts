// Experiment: for each image, the best form/filter by zlib level 9, then the same data through our own deflate.
// Checks that the stream inflates back exactly. usage: node tools/try-deflate.ts <set dir> [ids...]

import { deflateSync, inflateSync } from 'node:zlib';
import { formsOf, chunkOverhead } from '../src/forms.ts';
import { applyFilters, fixedFilters, minSumFilters, entropyFilters } from '../src/filtering.ts';
import { zlibCompress, DEFAULT_OPTIONS } from '../src/deflate/index.ts';
import { loadSet, points } from './common.ts';

const [dir, ...ids] = process.argv.slice(2);
let sumZ = 0;
let sumOwn = 0;
for (const inst of loadSet(dir, ids)) {
  const { width, height, rgba } = inst.image;
  let best: { raw: Uint8Array; z: number; extra: number; label: string } | null = null;
  for (const form of formsOf(rgba)) {
    const img = { samples: form.samples, width, height, bpp: form.bpp };
    for (const [name, types] of [
      ['f0', fixedFilters(height, 0)],
      ['f4', fixedFilters(height, 4)],
      ['minsum', minSumFilters(img)],
      ['entropy', entropyFilters(img)],
    ] as [string, Uint8Array][]) {
      const raw = applyFilters(img, types);
      const z = deflateSync(raw, { level: 9, memLevel: 9 }).length;
      if (best === null || z + chunkOverhead(form) < best.z + best.extra) best = { raw, z, extra: chunkOverhead(form), label: `${form.name}/${name}` };
    }
  }
  if (best === null) throw new Error('no form');
  const t0 = performance.now();
  const own = zlibCompress(best.raw, { ...DEFAULT_OPTIONS, ...JSON.parse(process.env.OPTS ?? "{}") });
  const ms = performance.now() - t0;
  const back = new Uint8Array(inflateSync(own));
  if (back.length !== best.raw.length || back.some((v, i) => v !== best.raw[i])) throw new Error(`${inst.id}: round trip failed`);
  const fileZ = best.z + best.extra + 57;
  const fileOwn = own.length + best.extra + 57;
  sumZ += points(inst, fileZ);
  sumOwn += points(inst, fileOwn);
  console.log(`${inst.id} ${inst.theme.padEnd(5)} ${best.label.padEnd(22)} zlib9 ${(fileZ / inst.scale).toFixed(4)}  own ${(fileOwn / inst.scale).toFixed(4)}  pts ${points(inst, fileOwn).toFixed(1)}  ${ms.toFixed(0)} ms`);
}
console.log(`mean points: zlib9 ${(sumZ / 8).toFixed(1)}  own ${(sumOwn / 8).toFixed(1)}`);
