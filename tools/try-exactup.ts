// Experiment: rows identical to the row above written with the Up filter (all zeros) instead of unfiltered,
// for palette and channel images. usage: node tools/try-exactup.ts <set dir> [ids...]
import { formsOf, chunkOverhead } from '../src/forms.ts';
import { applyFilters, fixedFilters } from '../src/filtering.ts';
import { zlibCompress } from '../src/deflate/index.ts';
import { loadSet } from './common.ts';

/** Up where a row equals the one above (wholly, or in at least `share` of its bytes), else `base`. */
function exactUp(img: { samples: Uint8Array; width: number; height: number; bpp: number }, share: number, base: Uint8Array): Uint8Array {
  const stride = img.width * img.bpp;
  const t = Uint8Array.from(base);
  for (let y = 1; y < img.height; y++) {
    let same = 0;
    for (let i = 0; i < stride; i++) if (img.samples[y * stride + i] === img.samples[(y - 1) * stride + i]) same++;
    if (same >= share * stride) t[y] = 2;
  }
  return t;
}

const [dir, ...ids] = process.argv.slice(2);
for (const inst of loadSet(dir, ids)) {
  const forms = formsOf(inst.image.rgba);
  const form = forms.find((f) => f.name === 'palette/count') ?? forms.at(-1)!;
  const img = { samples: form.samples, width: inst.image.width, height: inst.image.height, bpp: form.bpp };
  const size = (types: Uint8Array) => ((zlibCompress(applyFilters(img, types)).length + chunkOverhead(form) + 57) / inst.scale).toFixed(4);
  const none = fixedFilters(img.height, 0);
  console.log(inst.id, inst.theme.padEnd(5), form.name.padEnd(14), 'none', size(none), ' up=1.0', size(exactUp(img, 1, none)), ' up>=0.9', size(exactUp(img, 0.9, none)), ' up>=0.6', size(exactUp(img, 0.6, none)), ' allUp', size(fixedFilters(img.height, 2)));
}
