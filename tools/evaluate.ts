// Runs the full squeeze on a set, checks every answer decodes back to the exact pixels, and prints the points the
// contest's formula gives. usage: node tools/evaluate.ts <set dir> [ids...]   (OPTS='{"finalists":2}' to override)

import { decodePng } from '../src/png/decode.ts';
import { squeeze, DEFAULT_SQUEEZE } from '../src/squeeze.ts';
import { loadSet, points, sameImage } from './common.ts';

const [dir, ...ids] = process.argv.slice(2);
const extra = JSON.parse(process.env.OPTS ?? '{}');
const opts = { ...DEFAULT_SQUEEZE, ...extra, deflate: { ...DEFAULT_SQUEEZE.deflate, ...(extra.deflate ?? {}) } };
const verbose = process.env.VERBOSE === '1';
let total = 0;
let count = 0;
const start = performance.now();
for (const inst of loadSet(dir, ids)) {
  const t0 = performance.now();
  const log: string[] = [];
  const png = squeeze(inst.image, { ...opts, log: (l: string) => log.push(l) });
  const ms = performance.now() - t0;
  if (!sameImage(decodePng(png), inst.image)) throw new Error(`${inst.id}: the answer does not decode to the same pixels`);
  const pts = points(inst, png.length);
  total += pts;
  count++;
  console.log(`${inst.id} ${inst.theme.padEnd(5)} ${String(png.length).padStart(7)} B  ratio ${(png.length / inst.scale).toFixed(4)}  pts ${pts.toFixed(1).padStart(6)}  ${(ms / 1000).toFixed(1)} s`);
  if (verbose) for (const l of log) console.log('    ' + l);
}
console.log(`mean ${(total / count).toFixed(1)}  (score ${Math.round((1000 * total) / count)})  total ${((performance.now() - start) / 1000).toFixed(1)} s`);
console.log(`peak RSS ${(process.resourceUsage().maxRSS / 1024).toFixed(0)} MB`);
