// A PNG decoder for 8-bit, non-interlaced images of colour types 0, 2, 3, 4 and 6, to straight RGBA.
// Used to read each instance and, in the tools, to check that an answer decodes back exactly.

import { inflateSync } from 'node:zlib';
import { readChunks } from './chunks.ts';
import { unfilterRow } from './filters.ts';

export type Image = { width: number; height: number; rgba: Uint8Array };

const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

export function decodePng(file: Uint8Array): Image {
  const chunks = readChunks(file);
  const head = chunks[0];
  if (head === undefined || head.type !== 'IHDR') throw new Error('IHDR must come first');
  const hv = new DataView(head.data.buffer, head.data.byteOffset, head.data.byteLength);
  const width = hv.getUint32(0);
  const height = hv.getUint32(4);
  const depth = head.data[8];
  const colourType = head.data[9];
  if (depth !== 8 || head.data[12] !== 0) throw new Error('only 8-bit, non-interlaced PNGs are read');
  const channels = CHANNELS[colourType];
  if (channels === undefined) throw new Error(`colour type ${colourType}`);

  let plte: Uint8Array | null = null;
  let trns: Uint8Array | null = null;
  const idat: Uint8Array[] = [];
  for (const c of chunks.slice(1)) {
    if (c.type === 'PLTE') plte = c.data;
    else if (c.type === 'tRNS') trns = c.data;
    else if (c.type === 'IDAT') idat.push(c.data);
  }
  const raw = new Uint8Array(inflateSync(Buffer.concat(idat)));
  const stride = width * channels;
  if (raw.length !== height * (stride + 1)) throw new Error('IDAT holds the wrong number of bytes');

  // Undo the filters into one contiguous sample buffer.
  const samples = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const row = samples.subarray(y * stride, (y + 1) * stride);
    row.set(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    unfilterRow(raw[y * (stride + 1)], row, y === 0 ? null : samples.subarray((y - 1) * stride, y * stride), channels);
  }

  const n = width * height;
  const rgba = new Uint8Array(n * 4);
  if (colourType === 6) {
    rgba.set(samples);
  } else if (colourType === 3) {
    if (plte === null) throw new Error('palette image without PLTE');
    const entries = plte.length / 3;
    for (let i = 0; i < n; i++) {
      const k = samples[i];
      if (k >= entries) throw new Error('palette index out of range');
      rgba[i * 4] = plte[k * 3];
      rgba[i * 4 + 1] = plte[k * 3 + 1];
      rgba[i * 4 + 2] = plte[k * 3 + 2];
      rgba[i * 4 + 3] = trns !== null && k < trns.length ? trns[k] : 255;
    }
  } else if (colourType === 0 || colourType === 4) {
    const key = colourType === 0 && trns !== null ? (trns[0] << 8) | trns[1] : -1;
    for (let i = 0; i < n; i++) {
      const g = samples[i * channels];
      rgba[i * 4] = g;
      rgba[i * 4 + 1] = g;
      rgba[i * 4 + 2] = g;
      rgba[i * 4 + 3] = colourType === 4 ? samples[i * 2 + 1] : g === key ? 0 : 255;
    }
  } else {
    const key = trns !== null ? [(trns[0] << 8) | trns[1], (trns[2] << 8) | trns[3], (trns[4] << 8) | trns[5]] : null;
    for (let i = 0; i < n; i++) {
      const r = samples[i * 3];
      const g = samples[i * 3 + 1];
      const b = samples[i * 3 + 2];
      rgba[i * 4] = r;
      rgba[i * 4 + 1] = g;
      rgba[i * 4 + 2] = b;
      rgba[i * 4 + 3] = key !== null && r === key[0] && g === key[1] && b === key[2] ? 0 : 255;
    }
  }
  return { width, height, rgba };
}
