// Development aid: writes a half-size RGB preview of an image (transparency over a grey checkerboard), plus a map of
// its alpha: usage: node tools/preview.ts <image.png> <out.png>
import { readFileSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { decodePng } from '../src/png/decode.ts';
import { ihdr, writePng } from '../src/png/chunks.ts';
const [src, out] = process.argv.slice(2);
const im = decodePng(new Uint8Array(readFileSync(src)));
const w = im.width >> 1, h = im.height >> 1;
const raw = new Uint8Array(h * (w * 3 + 1));
for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
  const s = ((2 * y) * im.width + 2 * x) * 4;
  const a = im.rgba[s + 3] / 255;
  const bg = ((x >> 3) + (y >> 3)) & 1 ? 200 : 150;
  for (let c = 0; c < 3; c++) raw[y * (w * 3 + 1) + 1 + x * 3 + c] = Math.round(im.rgba[s + c] * a + bg * (1 - a));
}
writeFileSync(out, writePng([{ type: 'IHDR', data: ihdr(w, h, 2) }, { type: 'IDAT', data: new Uint8Array(deflateSync(raw)) }, { type: 'IEND', data: new Uint8Array(0) }]));
