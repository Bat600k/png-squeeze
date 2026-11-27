// Development aid: lists every screened candidate of an image with its zlib weight, a light setting of our deflate
// and the full setting. usage: node tools/screen-report.ts <set dir> <id>   (LIGHT='{"depth":32}' to change)
import { screen, pngOf } from '../src/squeeze.ts';
import { zlibCompress, DEFAULT_OPTIONS } from '../src/deflate/index.ts';
import { loadSet } from './common.ts';
const [dir, id] = process.argv.slice(2);
const light = { ...DEFAULT_OPTIONS, depth: 48, passes: 1, blockRounds: 0, ...JSON.parse(process.env.LIGHT ?? '{}') };
const inst = loadSet(dir, [id])[0];
for (const c of screen(inst.image)) {
  const t0 = performance.now();
  const lite = zlibCompress(c.raw, light).length;
  const t1 = performance.now();
  const file = pngOf(inst.image.width, inst.image.height, c.form, zlibCompress(c.raw)).length;
  const r = (b: number) => (b / inst.scale).toFixed(4);
  console.log(`${c.form.name}/${c.plan}`.padEnd(22), 'zlib', r(c.screened), ' light', r(lite), `(${(t1 - t0).toFixed(0)} ms)`, ' own', r(file));
}
