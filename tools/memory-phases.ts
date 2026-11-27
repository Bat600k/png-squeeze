// Development aid: peak memory after each phase of one image (decode, screening, our deflate).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { decodePng } from '../src/png/decode.ts';
import { screen } from '../src/squeeze.ts';
import { zlibCompress } from '../src/deflate/index.ts';
const [dir, id] = process.argv.slice(2);
const peak = () => (process.resourceUsage().maxRSS / 1024).toFixed(0);
const rss = () => (process.memoryUsage().rss / 1048576).toFixed(0);
console.log(`start rss ${rss()} peak ${peak()}`);
const image = decodePng(new Uint8Array(readFileSync(join(dir, id, 'image.png'))));
console.log(`decoded rss ${rss()} peak ${peak()}`);
const c = screen(image)[0];
console.log(`screened rss ${rss()} peak ${peak()}`);
zlibCompress(c.raw);
console.log(`deflated rss ${rss()} peak ${peak()}`);
