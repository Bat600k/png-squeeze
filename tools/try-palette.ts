// Experiment: filter plans for palette images, by palette order, through our deflate.
// usage: node tools/try-palette.ts <set dir> [ids...]
import { formsOf, chunkOverhead } from '../src/forms.ts';
import { applyFilters, bruteFilters, exactUpFilters, fixedFilters, stitchPlans } from '../src/filtering.ts';
import { zlibCompress } from '../src/deflate/index.ts';
import { loadSet } from './common.ts';
const [dir, ...ids] = process.argv.slice(2);
for (const inst of loadSet(dir, ids)) {
  for (const form of formsOf(inst.image.rgba).filter((f) => f.colourType === 3)) {
    const img = { samples: form.samples, width: inst.image.width, height: inst.image.height, bpp: 1 };
    const own = (t: Uint8Array) => ((zlibCompress(applyFilters(img, t)).length + chunkOverhead(form) + 57) / inst.scale).toFixed(4);
    const none = fixedFilters(img.height, 0);
    const up = exactUpFilters(img);
    const brute = bruteFilters(img);
    const bands = bruteFilters(img, { lookahead: 2, commit: 2, zeroBias: 0.3 });
    const st = stitchPlans(img, [none, up, brute, bands]);
    console.log(inst.id, form.name.padEnd(14), 'none', own(none), 'xup', own(up), 'brute', own(brute), 'bands', own(bands), 'stitch', own(st));
  }
}
