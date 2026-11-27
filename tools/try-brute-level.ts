// Experiment: brute-force trial zlib level vs final size and time. usage: node tools/try-brute-level.ts <set dir> [ids...]
import { formsOf, chunkOverhead } from '../src/forms.ts';
import { applyFilters, bruteFilters, fixedFilters, stitchPlans } from '../src/filtering.ts';
import { zlibCompress } from '../src/deflate/index.ts';
import { loadSet } from './common.ts';
const [dir, ...ids] = process.argv.slice(2);
for (const inst of loadSet(dir, ids)) {
  const form = formsOf(inst.image.rgba).at(-1)!;
  if (form.colourType === 3) continue;
  const img = { samples: form.samples, width: inst.image.width, height: inst.image.height, bpp: form.bpp };
  const own = (t: Uint8Array) => ((zlibCompress(applyFilters(img, t)).length + chunkOverhead(form) + 57) / inst.scale).toFixed(4);
  const out: string[] = [];
  for (const level of [7, 5, 4]) {
    const t0 = performance.now();
    const brute = bruteFilters(img, { level });
    const bands = bruteFilters(img, { level, lookahead: 2, commit: 2, zeroBias: 0.3 });
    const st = stitchPlans(img, [fixedFilters(img.height, 0), brute, bands]);
    const ms = performance.now() - t0;
    out.push(`L${level} brute ${own(brute)} bands ${own(bands)} st ${own(st)} (${ms.toFixed(0)}ms)`);
  }
  console.log(inst.id, inst.theme.padEnd(5), out.join(' | '));
}
