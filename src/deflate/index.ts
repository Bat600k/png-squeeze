// The DEFLATE/zlib encoder: match finding once, optimal parsing iterated under prices learnt from the previous parse,
// block splitting, a re-parse of each block under its own prices, and the cheapest coding of every block. Every
// candidate layout is costed exactly and the cheapest one is written.

import { BitWriter } from './bits.ts';
import { histogram, newLz, planBlock, writeBlock, type Lz } from './block.ts';
import { findMatches, hideInteriors, type Matches } from './matcher.ts';
import { optimalParse, parseScratch, pricesFromCounts, type ParseScratch, type Prices } from './parse.ts';
import { splitSymbols } from './split.ts';
import { MIN_MATCH } from './tables.ts';
import { adler32 } from '../png/crc32.ts';

export type DeflateOptions = {
  /** Match finder tree nodes visited per position. */
  depth: number;
  /** Tree nodes visited when inserting positions inside a long match. */
  skipDepth: number;
  nice: number;
  /** Whole-stream parse passes before splitting. */
  passes: number;
  /** Rounds of split, then re-parse every block under its own prices. */
  blockRounds: number;
  /** Parse passes per block in each round. */
  blockPasses: number;
  maxBlocks: number;
  /** Match lengths up to this are all tried as ends of a match in the parse; longer ones only near their end. */
  relaxCap: number;
  /** Most matches kept per position. */
  keep: number;
  /** Search inside long matches too. */
  noSkip?: boolean;
  /** Positions at the end of a long match that keep their matches (hideInteriors); MAX_MATCH keeps all. */
  freeTail: number;
  /** Run the whole-stream passes on the hidden-interior matches. */
  globalSkip: boolean;
  /** Lengths tried at the start of a match that continues the previous position's. */
  contCap: number;
  /** Candidate cut points over the parse, and how many of the best-estimated ones are costed exactly. */
  gridPoints: number;
  splitTries: number;
  /** Price-iteration starting points, each followed to the end; the cheapest result wins. */
  basins: ('greedy' | 'literal')[];
};

export const DEFAULT_OPTIONS: DeflateOptions = { depth: 512, skipDepth: 512, nice: 258, passes: 5, blockRounds: 3, blockPasses: 3, maxBlocks: 64, relaxCap: 258, keep: 4, contCap: 32, noSkip: true, freeTail: 258, globalSkip: true, gridPoints: 1500, splitTries: 3, basins: ['literal'] };

/** Buffers one compression reuses across its passes: the parser's, and one parse-sized symbol buffer that every pass
 * writes into (what is kept is copied out at its exact size). */
type Work = { parse: ParseScratch; lz: Lz };

let cachedWork: Work | null = null;

/** The work buffers for an input of n bytes, reused from the previous call when they are big enough. */
function workFor(n: number): Work {
  if (cachedWork === null || cachedWork.lz.len.length < n) cachedWork = { parse: parseScratch(n), lz: newLz(n) };
  return cachedWork;
}

function fresh(work: Work): Lz {
  work.lz.count = 0;
  return work.lz;
}

function compact(lz: Lz): Lz {
  return { len: lz.len.slice(0, lz.count), dist: lz.dist.slice(0, lz.count), count: lz.count };
}

/** A first parse to learn prices from: the longest match wherever there is one. */
function greedyParse(data: Uint8Array, m: Matches, work: Work): Lz {
  const lz = fresh(work);
  let i = 0;
  while (i < data.length) {
    const s = m.offset[i];
    const e = m.offset[i + 1];
    if (e > s) {
      const l = m.len[e - 1] + MIN_MATCH;
      lz.len[lz.count] = l;
      lz.dist[lz.count++] = m.dist[e - 1];
      i += l;
    } else {
      lz.len[lz.count] = 0;
      lz.dist[lz.count++] = data[i];
      i++;
    }
  }
  return compact(lz);
}

function pricesOf(lz: Lz, from: number, to: number): Prices {
  const h = histogram(lz, from, to);
  return pricesFromCounts(h.litlen, h.dist);
}

/** Prices as if every byte were a literal: matches look dear, so the first parse takes only the clearly good ones. */
function literalPrices(data: Uint8Array): Prices {
  const lit = new Uint32Array(286);
  for (let i = 0; i < data.length; i++) lit[data[i]]++;
  return pricesFromCounts(lit, new Uint32Array(30));
}

/** A parse with its blocks: symbol index cuts and the matching byte positions. */
type Layout = { lz: Lz; symCuts: number[]; byteCuts: number[]; bits: number };

function byteCutsOf(lz: Lz, symCuts: number[]): number[] {
  const out: number[] = [];
  let pos = 0;
  let c = 0;
  for (let i = 0; i <= lz.count; i++) {
    while (c < symCuts.length && symCuts[c] === i) {
      out.push(pos);
      c++;
    }
    if (i < lz.count) pos += lz.len[i] === 0 ? 1 : lz.len[i];
  }
  return out;
}

function layoutOf(lz: Lz, symCuts: number[]): Layout {
  const byteCuts = byteCutsOf(lz, symCuts);
  let bits = 0;
  for (let b = 0; b + 1 < symCuts.length; b++) bits += planBlock(lz, symCuts[b], symCuts[b + 1], byteCuts[b + 1] - byteCuts[b]).bits;
  return { lz, symCuts, byteCuts, bits };
}

/** Re-parses every block of `layout` alone (no match crosses a cut) under prices learnt from its own symbols. */
/** Re-parses every block of `layout` alone (no match crosses a cut) under prices learnt from its own symbols. */
function reparseBlocks(data: Uint8Array, m: Matches, layout: Layout, passes: number, relaxCap: number, contCap: number, work: Work): Layout {
  const { lz, symCuts, byteCuts } = layout;
  const next = fresh(work);
  const cuts = [0];
  const chain = (matches: Matches, start: number, b: number) => {
    let prices = pricesOf(lz, symCuts[b], symCuts[b + 1]);
    for (let p = 0; p < passes; p++) {
      next.count = start;
      optimalParse(data, matches, byteCuts[b], byteCuts[b + 1], prices, next, work.parse, relaxCap, 8, contCap);
      if (p + 1 < passes) prices = pricesOf(next, start, next.count);
    }
  };
  for (let b = 0; b + 1 < symCuts.length; b++) {
    chain(m, next.count, b);
    cuts.push(next.count);
  }
  return layoutOf(compact(next), cuts);
}

function copyMatches(m: Matches): Matches {
  return { offset: m.offset.slice(), len: m.len.slice(), dist: m.dist.slice() };
}

/** Raw DEFLATE stream of `data`. */
export function deflateRaw(data: Uint8Array, opts: DeflateOptions = DEFAULT_OPTIONS): Uint8Array {
  const n = data.length;
  const found = findMatches(data, { depth: opts.depth, nice: opts.nice, skipDepth: opts.skipDepth, keep: opts.keep, noSkip: opts.noSkip });
  const m = hideInteriors(found, n, opts.nice, opts.freeTail);
  // The whole-stream passes may run with long-match interiors hidden (the classic skip): their prices converge
  // better, notably on photographic content, and the blocks then re-parse with every match available.
  const g = opts.globalSkip ? hideInteriors(copyMatches(m), n, opts.nice, 0) : m;
  const work = workFor(n);

  /** Whole-stream passes from a first price model, then rounds of block splitting and re-parsing. */
  const compressFrom = (first: Prices | null): Layout => {
    let lz = greedyParse(data, g, work);
    for (let p = 0; p < opts.passes; p++) {
      const prices = p === 0 && first !== null ? first : pricesOf(lz, 0, lz.count);
      const next = fresh(work);
      optimalParse(data, g, 0, n, prices, next, work.parse, opts.relaxCap, 8, opts.contCap);
      lz = compact(next);
    }
    let best = layoutOf(lz, [0, lz.count]);
    let current = best;
    for (let r = 0; r < opts.blockRounds; r++) {
      const split = layoutOf(current.lz, splitSymbols(current.lz, opts.maxBlocks, opts.gridPoints, opts.splitTries));
      if (split.bits < best.bits) best = split;
      current = reparseBlocks(data, m, split, opts.blockPasses, opts.relaxCap, opts.contCap, work);
      if (current.bits < best.bits) best = current;
    }
    return best;
  };

  // The price iteration settles in different basins depending on where it starts: from a greedy parse's statistics
  // (match-heavy) or from a literals-only model (literal-heavy, better on photographs). Each basin asked for is
  // followed to the end, and the cheapest result is written.
  let best: Layout | null = null;
  for (const basin of opts.basins) {
    const layout = compressFrom(basin === 'literal' ? literalPrices(data) : null);
    if (best === null || layout.bits < best.bits) best = layout;
  }

  const { lz: out, symCuts, byteCuts } = best as Layout;
  const w = new BitWriter(Math.max(1024, n >> 2));
  for (let b = 0; b + 1 < symCuts.length; b++) {
    const plan = planBlock(out, symCuts[b], symCuts[b + 1], byteCuts[b + 1] - byteCuts[b], true);
    writeBlock(w, plan, out, symCuts[b], symCuts[b + 1], data, byteCuts[b], byteCuts[b + 1], b + 2 === symCuts.length);
  }
  return w.bytes();
}

/** A zlib stream (RFC 1950) of `data`. */
export function zlibCompress(data: Uint8Array, opts: DeflateOptions = DEFAULT_OPTIONS): Uint8Array {
  const raw = deflateRaw(data, opts);
  const out = new Uint8Array(raw.length + 6);
  out[0] = 0x78;
  out[1] = 0xda;
  out.set(raw, 2);
  const a = adler32(data);
  out[raw.length + 2] = a >>> 24;
  out[raw.length + 3] = (a >>> 16) & 0xff;
  out[raw.length + 4] = (a >>> 8) & 0xff;
  out[raw.length + 5] = a & 0xff;
  return out;
}
