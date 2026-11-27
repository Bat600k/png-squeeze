// Development aid: CPU split of our deflate on one saved candidate. usage: node --cpu-prof tools/profile-raw.ts <raw file>
import { readFileSync } from 'node:fs';
import { zlibCompress } from '../src/deflate/index.ts';
const raw = new Uint8Array(readFileSync(process.argv[2]));
const t = performance.now();
const z = zlibCompress(raw);
console.log(`${raw.length} -> ${z.length} bytes in ${(performance.now() - t).toFixed(0)} ms`);
