// PNG container: the signature, chunk framing and the IHDR body.

import { crc32 } from './crc32.ts';

export const SIGNATURE = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10);

export type Chunk = { type: string; data: Uint8Array };

/** Serialises a list of chunks behind the PNG signature. */
export function writePng(chunks: Chunk[]): Uint8Array {
  let size = SIGNATURE.length;
  for (const c of chunks) size += 12 + c.data.length;
  const out = new Uint8Array(size);
  const view = new DataView(out.buffer);
  out.set(SIGNATURE, 0);
  let at = SIGNATURE.length;
  for (const c of chunks) {
    view.setUint32(at, c.data.length);
    for (let i = 0; i < 4; i++) out[at + 4 + i] = c.type.charCodeAt(i);
    out.set(c.data, at + 8);
    view.setUint32(at + 8 + c.data.length, crc32(out, at + 4, at + 8 + c.data.length));
    at += 12 + c.data.length;
  }
  return out;
}

/** The 13-byte IHDR body: bit depth 8, no interlace. */
export function ihdr(width: number, height: number, colourType: number): Uint8Array {
  const b = new Uint8Array(13);
  const v = new DataView(b.buffer);
  v.setUint32(0, width);
  v.setUint32(4, height);
  b[8] = 8;
  b[9] = colourType;
  return b;
}

/** Splits a PNG file into chunks, checking the signature and every CRC. */
export function readChunks(file: Uint8Array): Chunk[] {
  for (let i = 0; i < SIGNATURE.length; i++) {
    if (file[i] !== SIGNATURE[i]) throw new Error('not a PNG signature');
  }
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const chunks: Chunk[] = [];
  let at = SIGNATURE.length;
  while (at + 12 <= file.length) {
    const len = view.getUint32(at);
    const end = at + 8 + len;
    if (end + 4 > file.length) throw new Error('truncated chunk');
    const type = String.fromCharCode(file[at + 4], file[at + 5], file[at + 6], file[at + 7]);
    if (crc32(file, at + 4, end) !== view.getUint32(end)) throw new Error(`bad CRC in ${type}`);
    chunks.push({ type, data: file.subarray(at + 8, end) });
    at = end + 4;
    if (type === 'IEND') break;
  }
  return chunks;
}
