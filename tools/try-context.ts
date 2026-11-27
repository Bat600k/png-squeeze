// Experiment: brute-force dictionary size for grey images vs final size and time.
// usage: node tools/try-context.ts <set dir> [ids...]
import { formsOf, chunkOverhead } from '../src/forms.ts';
import { applyFilters, bruteFilters, fixedFilters, stitchPlans } from '../src/filtering.ts';
import { zlibCompress, DEFAULT_OPTIONS } from '../src/deflate/index.ts';
import { loadSet } from './common.ts';
const [dir, ...ids] = process.argv.slice(2);
for (const inst of loadSet(dir, ids)) {
  const form = formsOf(inst.image.rgba).at(-1)!;
  if (form.colourType !== 0) continue;
  const img = { samples: form.samples, width: inst.image.width, height: inst.image.height, bpp: form.bpp };
  const own = (t: Uint8Array) => ((zlibCompress(applyFilters(img, t), { ...DEFAULT_OPTIONS, basins: ['greedy'] }).length + chunkOverhead(form) + 57) / inst.scale).toFixed(4);
  const out: string[] = [];
  for (const context of [32768, 16384, 10240]) {
    const t0 = performance.now();
    const brute = bruteFilters(img, { context });
    const bands = bruteFilters(img, { context, lookahead: 2, commit: 2, zeroBias: 0.3 });
    const st = stitchPlans(img, [fixedFilters(img.height, 0), brute, bands], 16, 6, context);
    const ms = performance.now() - t0;
    out.push(`${context >> 10}k brute ${own(brute)} bands ${own(bands)} st ${own(st)} (${ms.toFixed(0)}ms)`);
  }
  console.log(dir.split(/[\/]/).pop(), inst.id, out.join(' | '));
}
