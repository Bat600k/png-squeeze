// Development aid: zlib cost of each 16-row band of an image's chosen candidate, with its filter types.
// usage: node tools/band-costs.ts <set dir> <id>
import { deflateSync } from 'node:zlib';
import { screen } from '../src/squeeze.ts';
import { loadSet } from './common.ts';
const [dir, id] = process.argv.slice(2);
const inst = loadSet(dir, [id])[0];
const c = screen(inst.image)[0];
const stride = c.raw.length / inst.image.height;
console.log(`${c.form.name}/${c.plan} zlib ${c.screened}`);
let total = 0;
const lines: string[] = [];
for (let y = 0; y < inst.image.height; y += 16) {
  const at = y * stride;
  const dict = c.raw.subarray(Math.max(0, at - 32768), at);
  const band = c.raw.subarray(at, Math.min(c.raw.length, at + 16 * stride));
  const size = deflateSync(band, dict.length ? { level: 6, dictionary: dict } : { level: 6 }).length;
  total += size;
  let types = '';
  for (let k = 0; k < 16 && y + k < inst.image.height; k++) types += c.raw[(y + k) * stride];
  lines.push(`y${String(y).padStart(3)} ${String(size).padStart(6)} ${types}`);
}
console.log(lines.join('\n'));
console.log('sum', total);
