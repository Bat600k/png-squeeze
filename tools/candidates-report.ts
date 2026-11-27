// Experiment: every screened candidate of each channel image with its zlib weight and our deflate's bytes, as JSON
// lines, to compare selection rules. usage: node tools/candidates-report.ts <set dir> > out.jsonl
import { screen, pngOf } from '../src/squeeze.ts';
import { zlibCompress, DEFAULT_OPTIONS } from '../src/deflate/index.ts';
import { loadSet } from './common.ts';
const [dir] = process.argv.slice(2);
for (const inst of loadSet(dir)) {
  const cands = screen(inst.image);
  if (cands[0].form.colourType === 3) continue;
  const row: Record<string, unknown> = { set: dir.split(/[\/]/).pop(), id: inst.id, theme: inst.theme, scale: inst.scale, floor: inst.floor, target: inst.target };
  for (const c of cands) {
    const grey = c.form.colourType === 0;
    const settings = { ...DEFAULT_OPTIONS, passes: grey ? 4 : 3, blockRounds: grey ? 3 : 2, blockPasses: 2, basins: [grey ? 'greedy' : 'literal'] as ('greedy' | 'literal')[] };
    row[c.plan] = { zlib: c.screened, own: pngOf(inst.image.width, inst.image.height, c.form, zlibCompress(c.raw, settings)).length };
  }
  console.log(JSON.stringify(row));
}
