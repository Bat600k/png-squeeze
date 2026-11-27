// Experiment: does a light setting of our deflate rank an image's top two saved candidates (tools/dump-raw.ts) the
// way the full setting does? usage: node tools/proxy-check.ts <dump dir>...   (LIGHT='{"depth":64}' to change)

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { zlibCompress, DEFAULT_OPTIONS } from '../src/deflate/index.ts';

const light = { ...DEFAULT_OPTIONS, depth: 64, skipDepth: 64, passes: 1, blockRounds: 1, blockPasses: 1, ...JSON.parse(process.env.LIGHT ?? '{}') };
let agree = 0;
let pairs = 0;
let lostBytes = 0;
let ms = 0;
for (const dir of process.argv.slice(2)) {
  const index = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8'));
  for (const e of index.filter((x: { rank: number }) => x.rank === 1)) {
    const other = index.find((x: { id: string; rank: number }) => x.id === e.id && x.rank === 0);
    const sizes = [other, e].map((c) => {
      const raw = new Uint8Array(readFileSync(join(dir, c.file)));
      const t0 = performance.now();
      const l = zlibCompress(raw, light).length;
      ms += performance.now() - t0;
      return { light: l, full: zlibCompress(raw).length };
    });
    const pickLight = sizes[0].light <= sizes[1].light ? 0 : 1;
    const pickFull = sizes[0].full <= sizes[1].full ? 0 : 1;
    pairs++;
    if (pickLight === pickFull) agree++;
    else lostBytes += Math.abs(sizes[0].full - sizes[1].full);
    console.log(`${dir.split(/[\\/]/).pop()} ${e.id} light ${sizes[0].light}/${sizes[1].light} full ${sizes[0].full}/${sizes[1].full} ${pickLight === pickFull ? 'ok' : 'WRONG'}`);
  }
}
console.log(`agree ${agree}/${pairs}, bytes lost ${lostBytes}, light ${(ms / 1000).toFixed(1)} s`);
