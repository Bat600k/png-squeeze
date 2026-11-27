// png-squeeze: rewrites each screenshot of a set as the smallest lossless PNG it can find.
//
// Reads /input/<id>/image.png for every instance and writes /output/<id>/image.png. Everything is computed from the
// pixels alone (no clock, no randomness), so two runs write the same bytes. MAKEFUN_INPUT_DIR and MAKEFUN_OUTPUT_DIR
// stand in for /input and /output when run outside the grader.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { decodePng } from './src/png/decode.ts';
import { squeeze } from './src/squeeze.ts';
import { collectGarbage } from './src/gc.ts';

const inputDir = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

for (const id of readdirSync(inputDir).sort()) {
  const source = new Uint8Array(readFileSync(join(inputDir, id, 'image.png')));
  const png = squeeze(decodePng(source));
  mkdirSync(join(outputDir, id), { recursive: true });
  writeFileSync(join(outputDir, id, 'image.png'), png);
  // Each image's buffers are garbage now; release them before the next one is decoded.
  collectGarbage();
}
