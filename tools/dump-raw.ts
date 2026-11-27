// Development aid: saves each image's top screened candidates (filtered scanlines plus what the PNG needs besides
// the IDAT) so deflate settings can be compared quickly with tools/deflate-bench.ts.
// usage: node tools/dump-raw.ts <set dir> <out dir> [top]

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chunkOverhead } from '../src/forms.ts';
import { screen } from '../src/squeeze.ts';
import { loadSet } from './common.ts';

const [dir, out, top = '1'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const index: object[] = [];
for (const inst of loadSet(dir)) {
  screen(inst.image)
    .slice(0, Number(top))
    .forEach((c, k) => {
      const file = `${inst.id}-${k}.raw`;
      writeFileSync(join(out, file), c.raw);
      index.push({ id: inst.id, theme: inst.theme, rank: k, plan: `${c.form.name}/${c.plan}`, file, extra: chunkOverhead(c.form) + 57, scale: inst.scale, floor: inst.floor, target: inst.target });
    });
}
writeFileSync(join(out, 'index.json'), JSON.stringify(index, null, 1));
