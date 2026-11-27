// Experiment: stitching with the fixed filter plans added. usage: node tools/try-stitch2.ts <set dir> [ids...]
import { formsOf, chunkOverhead } from '../src/forms.ts';
import { applyFilters, bruteFilters, fixedFilters, stitchPlans } from '../src/filtering.ts';
import { zlibCompress } from '../src/deflate/index.ts';
import { loadSet } from './common.ts';
const [dir, ...ids] = process.argv.slice(2);
for (const inst of loadSet(dir, ids)) {
  const form = formsOf(inst.image.rgba).at(-1)!;
  if (form.colourType === 3) continue;
  const img = { samples: form.samples, width: inst.image.width, height: inst.image.height, bpp: form.bpp };
  const own = (types: Uint8Array) => ((zlibCompress(applyFilters(img, types)).length + chunkOverhead(form) + 57) / inst.scale).toFixed(4);
  const h = img.height;
  const none = fixedFilters(h, 0);
  const brute = bruteFilters(img);
  const bands = bruteFilters(img, { lookahead: 2, commit: 2, zeroBias: 0.3 });
  const fixed = [1, 2, 3, 4].map((t) => fixedFilters(h, t));
  const t0 = performance.now();
  const s3 = stitchPlans(img, [none, brute, bands], 16);
  const t1 = performance.now();
  const s7 = stitchPlans(img, [none, brute, bands, ...fixed], 16);
  const t2 = performance.now();
  const s7b8 = stitchPlans(img, [none, brute, bands, ...fixed], 8);
  const s7l9 = stitchPlans(img, [none, brute, bands, ...fixed], 16, 9);
  console.log(inst.id, inst.theme.padEnd(5), 'st3', own(s3), `(${(t1 - t0).toFixed(0)}ms)`, 'st7', own(s7), `(${(t2 - t1).toFixed(0)}ms)`, 'st7/8', own(s7b8), 'st7/L9', own(s7l9));
}
