// One DEFLATE block: its symbol histogram, the Huffman trees and dynamic header that cost the fewest bits, the
// exact bit cost of each block type, and the writer.

import { BitWriter } from './bits.ts';
import { codeLengths, canonicalCodes } from './huffman.ts';
import { DIST_CODE, DIST_EXTRA, DIST_SYMBOLS, END_OF_BLOCK, LENGTH_CODE, LENGTH_EXTRA, LENGTH_BASE, DIST_BASE, LITLEN_SYMBOLS } from './tables.ts';

/** An LZ77 parse: item i is a literal (len[i] = 0, dist[i] = the byte) or a match of len[i] bytes at dist[i]. */
export type Lz = { len: Uint16Array; dist: Uint16Array; count: number };

export function newLz(capacity: number): Lz {
  return { len: new Uint16Array(capacity), dist: new Uint16Array(capacity), count: 0 };
}

export type Histogram = { litlen: Uint32Array; dist: Uint32Array };

export function histogram(lz: Lz, from: number, to: number): Histogram {
  const litlen = new Uint32Array(LITLEN_SYMBOLS);
  const dist = new Uint32Array(DIST_SYMBOLS);
  for (let i = from; i < to; i++) {
    const l = lz.len[i];
    if (l === 0) litlen[lz.dist[i]]++;
    else {
      litlen[257 + LENGTH_CODE[l]]++;
      dist[DIST_CODE[lz.dist[i]]]++;
    }
  }
  litlen[END_OF_BLOCK] = 1;
  return { litlen, dist };
}

/** Extra bits the histogram's length and distance codes carry. */
function extraBits(h: Histogram): number {
  let bits = 0;
  for (let c = 0; c < 29; c++) bits += h.litlen[257 + c] * LENGTH_EXTRA[c];
  for (let c = 0; c < 30; c++) bits += h.dist[c] * DIST_EXTRA[c];
  return bits;
}

const CL_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

type Header = {
  hlit: number;
  hdist: number;
  hclen: number;
  clLengths: Uint8Array;
  /** The run-length coded sequence: symbol 0..18 and its extra value. */
  rle: { sym: number; extra: number }[];
  bits: number;
};

/** The code-length sequence run-length coded with the repeat codes allowed by the flags. */
function runLengths(seq: Uint8Array, use16: boolean, use17: boolean, use18: boolean): { sym: number; extra: number }[] {
  const out: { sym: number; extra: number }[] = [];
  let i = 0;
  while (i < seq.length) {
    const v = seq[i];
    let run = 1;
    while (i + run < seq.length && seq[i + run] === v) run++;
    i += run;
    if (v === 0) {
      while (run > 0) {
        if (use18 && run >= 11) {
          const r = Math.min(run, 138);
          out.push({ sym: 18, extra: r - 11 });
          run -= r;
        } else if (use17 && run >= 3) {
          const r = Math.min(run, 10);
          out.push({ sym: 17, extra: r - 3 });
          run -= r;
        } else {
          out.push({ sym: 0, extra: 0 });
          run--;
        }
      }
    } else {
      out.push({ sym: v, extra: 0 });
      run--;
      while (run > 0) {
        if (use16 && run >= 3) {
          const r = Math.min(run, 6);
          out.push({ sym: 16, extra: r - 3 });
          run -= r;
        } else {
          out.push({ sym: v, extra: 0 });
          run--;
        }
      }
    }
  }
  return out;
}

const RLE_EXTRA_BITS = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 3, 7];

/** The cheapest dynamic header for the two trees' code lengths. */
function bestHeader(litLengths: Uint8Array, distLengths: Uint8Array): Header {
  let hlit = LITLEN_SYMBOLS;
  while (hlit > 257 && litLengths[hlit - 1] === 0) hlit--;
  let hdist = DIST_SYMBOLS;
  while (hdist > 1 && distLengths[hdist - 1] === 0) hdist--;
  const seq = new Uint8Array(hlit + hdist);
  seq.set(litLengths.subarray(0, hlit), 0);
  seq.set(distLengths.subarray(0, hdist), hlit);

  let best: Header | null = null;
  for (let flags = 0; flags < 8; flags++) {
    const rle = runLengths(seq, (flags & 1) !== 0, (flags & 2) !== 0, (flags & 4) !== 0);
    const freq = new Uint32Array(19);
    for (const r of rle) freq[r.sym]++;
    const clLengths = codeLengths(freq, 7);
    let hclen = 19;
    while (hclen > 4 && clLengths[CL_ORDER[hclen - 1]] === 0) hclen--;
    let bits = 5 + 5 + 4 + 3 * hclen;
    for (const r of rle) bits += clLengths[r.sym] + RLE_EXTRA_BITS[r.sym];
    if (best === null || bits < best.bits) best = { hlit, hdist, hclen, clLengths, rle, bits };
  }
  return best as Header;
}

/**
 * Counts nudged so that neighbouring symbols with similar counts get equal counts, hence often equal code lengths,
 * which the header's run-length coding stores in fewer bits. Zero counts stay zero.
 */
export function evenedCounts(counts: Uint32Array): Uint32Array {
  const out = Uint32Array.from(counts);
  let i = 0;
  while (i < counts.length) {
    if (counts[i] === 0) {
      i++;
      continue;
    }
    let j = i;
    let sum = 0;
    while (j < counts.length && counts[j] > 0) {
      const mean = (sum + counts[j]) / (j - i + 1);
      // Every member must stay close to the run's mean.
      let close = true;
      for (let k = i; k <= j && close; k++) close = Math.abs(counts[k] - mean) <= Math.max(2, mean * 0.25);
      if (!close) break;
      sum += counts[j];
      j++;
    }
    if (j - i >= 4) out.fill(Math.max(1, Math.round(sum / (j - i))), i, j);
    i = Math.max(j, i + 1);
  }
  return out;
}

/** Huffman lengths for a histogram, made safe for every inflater: at least two codes in each tree. */
export function treesFor(h: Histogram): { lit: Uint8Array; dist: Uint8Array } {
  const lit = codeLengths(h.litlen, 15);
  const distFreq = Uint32Array.from(h.dist);
  let used = 0;
  for (let i = 0; i < DIST_SYMBOLS; i++) if (distFreq[i] > 0) used++;
  // A complete distance code needs two symbols; give unused ones a token count so the tree has two leaves.
  if (used < 2) {
    if (distFreq[0] === 0) distFreq[0] = 1;
    else distFreq[1] = 1;
  }
  const dist = codeLengths(distFreq, 15);
  return { lit, dist };
}

export type BlockPlan = { type: 0 | 1 | 2; bits: number; lit?: Uint8Array; dist?: Uint8Array; header?: Header };

const FIXED_LIT = new Uint8Array(288);
FIXED_LIT.fill(8, 0, 144);
FIXED_LIT.fill(9, 144, 256);
FIXED_LIT.fill(7, 256, 280);
FIXED_LIT.fill(8, 280, 288);
const FIXED_DIST = new Uint8Array(30).fill(5);

function dataBits(h: Histogram, lit: Uint8Array, dist: Uint8Array): number {
  let bits = 0;
  for (let s = 0; s < LITLEN_SYMBOLS; s++) bits += h.litlen[s] * lit[s];
  for (let s = 0; s < DIST_SYMBOLS; s++) bits += h.dist[s] * dist[s];
  return bits + extraBits(h);
}

/** Bits a dynamic block with this histogram costs (header included, the 3 block-type bits too). */
export function dynamicBits(h: Histogram): number {
  const { lit, dist } = treesFor(h);
  return 3 + bestHeader(lit, dist).bits + dataBits(h, lit, dist);
}

/**
 * The cheapest way to write the symbols [from, to) of `lz`, covering `bytes` input bytes. `thorough` also tries
 * trees from evened counts (a few bytes saved a block; worth it when writing, not when comparing layouts).
 */
export function planBlock(lz: Lz, from: number, to: number, bytes: number, thorough = false): BlockPlan {
  const h = histogram(lz, from, to);
  let { lit, dist } = treesFor(h);
  let header = bestHeader(lit, dist);
  let dyn = 3 + header.bits + dataBits(h, lit, dist);
  if (thorough) {
    // Trees from evened counts cost a little more in data but may save more in the header.
    const even = treesFor({ litlen: evenedCounts(h.litlen), dist: evenedCounts(h.dist) });
    const evenHeader = bestHeader(even.lit, even.dist);
    const evenDyn = 3 + evenHeader.bits + dataBits(h, even.lit, even.dist);
    if (evenDyn < dyn) {
      ({ lit, dist } = even);
      header = evenHeader;
      dyn = evenDyn;
    }
  }
  const fixed = 3 + dataBits(h, FIXED_LIT, FIXED_DIST);
  // Stored: worst-case alignment padding plus 4 bytes of length fields per 65535-byte piece.
  const stored = bytes <= 0 ? Infinity : 3 + 7 + Math.ceil(bytes / 65535) * (32 + 3 + 7) + bytes * 8;
  if (dyn <= fixed && dyn <= stored) return { type: 2, bits: dyn, lit, dist, header };
  if (fixed <= stored) return { type: 1, bits: fixed, lit: FIXED_LIT, dist: FIXED_DIST };
  return { type: 0, bits: stored };
}

/** Writes the symbols [from, to) as one block of the planned type; `data` and `start` serve stored blocks. */
export function writeBlock(w: BitWriter, plan: BlockPlan, lz: Lz, from: number, to: number, data: Uint8Array, start: number, end: number, final: boolean): void {
  if (plan.type === 0) {
    let at = start;
    do {
      const piece = Math.min(65535, end - at);
      const last = final && at + piece >= end;
      w.write(last ? 1 : 0, 1);
      w.write(0, 2);
      w.align();
      w.write(piece & 0xff, 8);
      w.write(piece >>> 8, 8);
      w.write(~piece & 0xff, 8);
      w.write((~piece >>> 8) & 0xff, 8);
      for (let i = 0; i < piece; i++) w.writeByte(data[at + i]);
      at += piece;
    } while (at < end);
    return;
  }
  w.write(final ? 1 : 0, 1);
  w.write(plan.type, 2);
  const lit = plan.lit as Uint8Array;
  const dist = plan.dist as Uint8Array;
  if (plan.type === 2) {
    const hd = plan.header as Header;
    w.write(hd.hlit - 257, 5);
    w.write(hd.hdist - 1, 5);
    w.write(hd.hclen - 4, 4);
    for (let i = 0; i < hd.hclen; i++) w.write(hd.clLengths[CL_ORDER[i]], 3);
    const clCodes = canonicalCodes(hd.clLengths);
    for (const r of hd.rle) {
      w.writeCode(clCodes[r.sym], hd.clLengths[r.sym]);
      if (r.sym >= 16) w.write(r.extra, RLE_EXTRA_BITS[r.sym]);
    }
  }
  const litCodes = canonicalCodes(lit);
  const distCodes = canonicalCodes(dist);
  for (let i = from; i < to; i++) {
    const l = lz.len[i];
    if (l === 0) {
      const b = lz.dist[i];
      w.writeCode(litCodes[b], lit[b]);
    } else {
      const lc = LENGTH_CODE[l];
      w.writeCode(litCodes[257 + lc], lit[257 + lc]);
      if (LENGTH_EXTRA[lc] > 0) w.write(l - LENGTH_BASE[lc], LENGTH_EXTRA[lc]);
      const d = lz.dist[i];
      const dc = DIST_CODE[d];
      w.writeCode(distCodes[dc], dist[dc]);
      if (DIST_EXTRA[dc] > 0) w.write(d - DIST_BASE[dc], DIST_EXTRA[dc]);
    }
  }
  w.writeCode(litCodes[END_OF_BLOCK], lit[END_OF_BLOCK]);
}
