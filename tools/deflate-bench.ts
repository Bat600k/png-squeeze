// Development aid: compresses saved candidates (tools/dump-raw.ts) with our deflate under the given settings and
// prints the points and time. usage: node tools/deflate-bench.ts <dump dir>... (OPTS='{"depth":256}')

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { zlibCompress, DEFAULT_OPTIONS } from '../src/deflate/index.ts';

const opts = { ...DEFAULT_OPTIONS, ...JSON.parse(process.env.OPTS ?? '{}') };
const only = process.env.RANK ?? '0';
let total = 0;
let count = 0;
let ms = 0;
const rows: string[] = [];
for (const dir of process.argv.slice(2)) {
  const index = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8'));
  for (const e of index) {
    if (String(e.rank) !== only) continue;
    const raw = new Uint8Array(readFileSync(join(dir, e.file)));
    // SMALL=1 keeps the palette and grey candidates only, SMALL=0 the others.
    if (process.env.SMALL !== undefined && (raw.length <= 1_100_000) !== (process.env.SMALL === '1')) continue;
    const t0 = performance.now();
    // Grey candidates start from a greedy parse's prices, as squeeze.ts does.
    const z = zlibCompress(raw, String(e.plan).startsWith('ct0') && !process.env.OPTS?.includes('basins') ? { ...opts, basins: ['greedy'] } : opts);
    ms += performance.now() - t0;
    if (process.env.CHECK === '1' && Buffer.compare(inflateSync(z), raw) !== 0) throw new Error(`${e.file}: round trip failed`);
    const bytes = z.length + e.extra;
    const pts = 1000 * Math.min(1, Math.max(0, (e.floor - bytes) / (e.floor - e.target)));
    total += pts;
    count++;
    rows.push(`${e.id}:${(bytes / e.scale).toFixed(4)}`);
  }
}
if (process.env.ROWS === '1') console.log(rows.join(' '));
console.log(`mean ${(total / count).toFixed(2)} over ${count}  deflate ${(ms / 1000).toFixed(1)} s  ${JSON.stringify(JSON.parse(process.env.OPTS ?? '{}'))}`);
