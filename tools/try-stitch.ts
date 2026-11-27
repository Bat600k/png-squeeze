// Experiment: plans stitched band by band (stitchPlans) against the single plans, through our deflate.
// usage: node tools/try-stitch.ts <set dir> [ids...]
import { formsOf, chunkOverhead } from '../src/forms.ts';
import { applyFilters, bruteFilters, fixedFilters, stitchPlans } from '../src/filtering.ts';
import { zlibCompress } from '../src/deflate/index.ts';
import { deflateSync } from 'node:zlib';
import { loadSet } from './common.ts';
const [dir, ...ids] = process.argv.slice(2);
for (const inst of loadSet(dir, ids)) {
  const form = formsOf(inst.image.rgba).at(-1)!;
  if (form.colourType === 3) continue;
  const img = { samples: form.samples, width: inst.image.width, height: inst.image.height, bpp: form.bpp };
  const r = (b: number) => (b / inst.scale).toFixed(4);
  const show = (name: string, types: Uint8Array) => {
    const raw = applyFilters(img, types);
    return `${name} z${r(deflateSync(raw, { level: 6, memLevel: 9 }).length)} o${r(zlibCompress(raw).length + chunkOverhead(form) + 57)}`;
  };
  const none = fixedFilters(img.height, 0);
  const brute = bruteFilters(img);
  const bands = bruteFilters(img, { lookahead: 2, commit: 2, zeroBias: 0.3 });
  const t0 = performance.now();
  const s16 = stitchPlans(img, [none, brute, bands], 16);
  const ms = performance.now() - t0;
  const s8 = stitchPlans(img, [none, brute, bands], 8);
  console.log(inst.id, inst.theme.padEnd(5), show('none', none), show('brute', brute), show('bands', bands), show('st16', s16), show('st8', s8), `${ms.toFixed(0)}ms`);
}
