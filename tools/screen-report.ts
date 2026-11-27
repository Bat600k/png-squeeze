// Development aid: every screened candidate of an image with its zlib weight and our deflate's file size (as a
// ratio of the scale). usage: node tools/screen-report.ts <set dir> <id>...
import { screen, pngOf } from '../src/squeeze.ts';
import { zlibCompress, DEFAULT_OPTIONS } from '../src/deflate/index.ts';
import { loadSet } from './common.ts';
const [dir, ...ids] = process.argv.slice(2);
for (const inst of loadSet(dir, ids)) {
  const out: string[] = [];
  for (const c of screen(inst.image)) {
    const grey = c.form.colourType === 0;
    const file = pngOf(inst.image.width, inst.image.height, c.form, zlibCompress(c.raw, { ...DEFAULT_OPTIONS, passes: grey ? 4 : 3, blockRounds: grey ? 3 : 2, blockPasses: 2, basins: [grey ? 'greedy' : 'literal'] })).length;
    out.push(`${c.plan} z${(c.screened / inst.scale).toFixed(4)} o${(file / inst.scale).toFixed(4)}`);
  }
  console.log(inst.id, inst.theme.padEnd(5), out.join('  '));
}
