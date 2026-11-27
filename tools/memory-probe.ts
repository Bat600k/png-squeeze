// Development aid: squeezes a set image by image and prints memory use after each.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { decodePng } from '../src/png/decode.ts';
import { squeeze } from '../src/squeeze.ts';
const dir = process.argv[2];
const mb = (x: number) => (x / 1048576).toFixed(0).padStart(4);
for (const id of readdirSync(dir).sort()) {
  squeeze(decodePng(new Uint8Array(readFileSync(join(dir, id, "image.png")))));
  if (process.env.GC === "1") (globalThis as { gc?: () => void }).gc?.();
  const m = process.memoryUsage();
  console.log(`${id} rss ${mb(m.rss)} heap ${mb(m.heapUsed)}/${mb(m.heapTotal)} external ${mb(m.external)} arrayBuffers ${mb(m.arrayBuffers)} peak ${mb(process.resourceUsage().maxRSS * 1024)}`);
}
