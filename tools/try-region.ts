// Experiment: force one filter type on a range of rows of the chosen candidate, through our deflate.
// usage: node tools/try-region.ts <set dir> <id> <y0> <y1>
import { screen, pngOf } from '../src/squeeze.ts';
import { applyFilters } from '../src/filtering.ts';
import { zlibCompress } from '../src/deflate/index.ts';
import { loadSet } from './common.ts';
const [dir, id, a, b] = process.argv.slice(2);
const inst = loadSet(dir, [id])[0];
const c = screen(inst.image)[0];
const h = inst.image.height;
const stride = c.raw.length / h;
const types = new Uint8Array(h);
for (let y = 0; y < h; y++) types[y] = c.raw[y * stride];
const img = { samples: c.form.samples, width: inst.image.width, height: h, bpp: c.form.bpp };
const own = (t: Uint8Array) => (pngOf(inst.image.width, h, c.form, zlibCompress(applyFilters(img, t))).length / inst.scale).toFixed(4);
const out = [`chosen ${own(types)}`];
for (const f of [1, 2, 3, 4]) {
  const t = Uint8Array.from(types);
  t.fill(f, Number(a), Number(b));
  out.push(`f${f} ${own(t)}`);
}
console.log(id, out.join('  '));
