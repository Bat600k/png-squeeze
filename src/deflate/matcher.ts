// Match finding for the optimal parser, by binary trees.
//
// Positions that share a hash of their next four bytes form one binary search tree, ordered by the strings that start
// there and kept as a heap by position: each new position becomes the root and the older ones hang below it, so a
// walk from the root meets candidates nearest first. Inserting a position walks the tree once, splitting it into the
// strings below and above the new one, and every candidate met along the way that matches longer than any before is
// reported. So each position gets a list of matches of strictly increasing length, each at the nearest distance seen
// for its length, and any length up to a listed one can be coded at that listed distance.
//
// Length-3 matches come from a separate hash table of the most recent position of each three-byte string.
//
// A match at least `nice` long ends the walk (the new node takes over the old node's subtrees), and the positions
// it covers are neither searched nor inserted: long runs and repeated rows cost one walk instead of hundreds.

import { MAX_MATCH, MIN_MATCH, WINDOW } from './tables.ts';

export type MatchOptions = {
  /** Most tree nodes visited at a position. */
  depth: number;
  /** A match this long or longer is taken as good enough. */
  nice: number;
  /** Most tree nodes visited when inserting a position inside a long match. */
  skipDepth?: number;
  /** Search every position, even inside a long match (slower; for experiments). */
  noSkip?: boolean;
  /** Most matches kept per position: the shortest and the longest ones (bounds the result's memory). */
  keep?: number;
};

export type Matches = {
  /** Matches for position i are entries offset[i] .. offset[i + 1] - 1 of len/dist. */
  offset: Uint32Array;
  /** Each match's length less MIN_MATCH (so 0..255). */
  len: Uint8Array;
  dist: Uint16Array;
};


const HASH3_BITS = 16;
const HASH4_BITS = 20;
const head3 = new Int32Array(1 << HASH3_BITS);
const head4 = new Int32Array(1 << HASH4_BITS);

// Buffers kept from call to call and grown only when an input needs more, so a run over many images allocates its
// big arrays once instead of once an image. A call's results are views into them, valid until the next call.
let childBuf = new Int32Array(0);
let offsetBuf = new Uint32Array(0);
let lenBuf = new Uint8Array(0);
let distBuf = new Uint16Array(0);

/** Finds the matches of every position of data[0, n). */
export function findMatches(data: Uint8Array, opts: MatchOptions): Matches {
  const n = data.length;
  const h3 = head3;
  const h4 = head4;
  h3.fill(-1);
  h4.fill(-1);
  if (childBuf.length < 2 * n) childBuf = new Int32Array(2 * n);
  if (offsetBuf.length < n + 1) offsetBuf = new Uint32Array(n + 1);
  if (lenBuf.length < Math.max(1024, n)) {
    lenBuf = new Uint8Array(Math.max(1024, n));
    distBuf = new Uint16Array(lenBuf.length);
  }
  // Children of node p: lesser at 2p, greater at 2p + 1. Every node's slots are written when it is inserted, so what
  // an earlier call left in the buffer is never read.
  const child = childBuf;
  const offset = offsetBuf;
  // Room for the matches, grown by half when it runs out.
  let cap = lenBuf.length;
  let mlen = lenBuf;
  let mdist = distBuf;
  let count = 0;
  const nice = Math.min(opts.nice, MAX_MATCH);
  const maxDepth = opts.depth;
  const skipDepth = Math.min(opts.depth, opts.skipDepth ?? opts.depth);
  const keep = Math.max(2, opts.keep ?? 1000);

  const push = (len: number, dist: number) => {
    if (count === cap) {
      cap = Math.ceil(cap * 1.5);
      const nl = new Uint8Array(cap);
      nl.set(mlen);
      mlen = nl;
      const nd = new Uint16Array(cap);
      nd.set(mdist);
      mdist = nd;
      lenBuf = mlen;
      distBuf = mdist;
    }
    mlen[count] = len - MIN_MATCH;
    mdist[count] = dist;
    count++;
  };

  // The node the previous insertion replaced and how far it matched: position i - 1 replaced r, so i and r + 1 agree on
  // at least lastLen - 1 bytes, which lets a long run or a repeating pattern be inserted without comparing again.
  let lastPos = -2;
  let lastNode = -1;
  let lastLen = 0;

  /**
   * Inserts position i at the root of its tree. When `record` is set, every match longer than any before is reported;
   * a match `stopAt` long ends the walk. Returns the longest match met.
   */
  const insert = (i: number, stopAt: number, record: boolean): number => {
    const maxLen = Math.min(MAX_MATCH, n - i);
    const limit = i - WINDOW;
    let best = MIN_MATCH - 1;
    const k3 = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
    const slot3 = Math.imul(k3, 0x9e3779b1) >>> (32 - HASH3_BITS);
    if (record) {
      // The latest position hashed alike, when its next three bytes are the same and the fourth is not.
      const c3 = h3[slot3];
      if (c3 >= 0 && c3 >= limit && data[c3] === data[i] && data[c3 + 1] === data[i + 1] && data[c3 + 2] === data[i + 2] && data[c3 + 3] !== data[i + 3]) {
        push(3, i - c3);
        best = 3;
      }
    }
    h3[slot3] = i;
    const k4 = Math.imul(k3 ^ (data[i + 3] << 24), 0x9e3779b1) >>> (32 - HASH4_BITS);
    let node = h4[k4];
    h4[k4] = i;
    if (lastPos === i - 1 && node === lastNode + 1 && lastLen >= stopAt) {
      // The root is the successor of the node just replaced: it matches i on at least lastLen - 1 bytes. A walk would
      // stop at this first node too, so this records exactly what the walk would, without comparing again.
      let len = lastLen - 1;
      while (len < maxLen && data[node + len] === data[i + len]) len++;
      if (len >= stopAt || len === maxLen) {
        if (record && len > best) push(len, i - node);
        child[2 * i] = child[2 * node];
        child[2 * i + 1] = child[2 * node + 1];
        lastPos = i;
        lastNode = node;
        lastLen = len;
        return len;
      }
    }
    let lessSlot = 2 * i; // where the next node lesser than i's string hangs
    let greaterSlot = 2 * i + 1;
    let lessLen = 0;
    let greaterLen = 0;
    let depth = record ? maxDepth : skipDepth;
    let longest = 0;
    while (true) {
      if (node < 0 || node < limit || depth-- === 0) {
        child[lessSlot] = -1;
        child[greaterSlot] = -1;
        return longest;
      }
      let len = lessLen < greaterLen ? lessLen : greaterLen;
      if (data[node + len] === data[i + len]) {
        len++;
        while (len < maxLen && data[node + len] === data[i + len]) len++;
        if (record && len > best) {
          push(len, i - node);
          best = len;
        }
        if (len > longest) longest = len;
        if (len >= stopAt || len === maxLen) {
          // Equal strings for our purposes: i replaces node in the tree.
          child[lessSlot] = child[2 * node];
          child[greaterSlot] = child[2 * node + 1];
          if (lessSlot === 2 * i && greaterSlot === 2 * i + 1) {
            lastPos = i;
            lastNode = node;
            lastLen = len;
          }
          return longest;
        }
      }
      if (data[node + len] < data[i + len]) {
        child[lessSlot] = node;
        lessSlot = 2 * node + 1;
        lessLen = len;
        node = child[lessSlot];
      } else {
        child[greaterSlot] = node;
        greaterSlot = 2 * node;
        greaterLen = len;
        node = child[greaterSlot];
      }
    }
  };

  let i = 0;
  while (i < n) {
    offset[i] = count;
    if (i + 4 > n) {
      i++;
      continue;
    }
    const longest = insert(i, nice, true);
    const got = count - offset[i];
    if (got > keep) {
      // Keep the shortest match (the nearest) and the longest ones.
      const from = count - (keep - 1);
      mlen.copyWithin(offset[i] + 1, from, count);
      mdist.copyWithin(offset[i] + 1, from, count);
      count = offset[i] + keep;
    }
    if (longest >= nice && !opts.noSkip) {
      // Positions inside a long match are not searched; they are still inserted so later rows find them as
      // candidates (a run or a repeating pattern takes the shortcut at the top of insert).
      const stop = Math.min(n, i + longest);
      for (let j = i + 1; j < stop; j++) {
        offset[j] = count;
        if (j + 4 <= n) insert(j, nice, false);
      }
      i = stop;
    } else i++;
  }
  offset[n] = count;
  return { offset, len: mlen.subarray(0, count), dist: mdist.subarray(0, count) };
}

/**
 * Drops the matches of positions deep inside long matches, in place. Walking forward, a position whose longest match
 * reaches `nice` hides the positions after it up to `free` bytes before that match ends; the last `free` positions
 * keep their matches (and start no hiding of their own), so the parse can still choose where to cut. With `free` 0
 * this is the classic skip; with `free` of MAX_MATCH or more nothing is dropped. Searching every position but hiding
 * most of the long-match interiors avoids price iterations drifting on photographic content, while keeping the cut
 * choices that pay on flat content.
 */
export function hideInteriors(m: Matches, n: number, nice: number, free: number): Matches {
  if (free >= MAX_MATCH) return m;
  const { offset, len, dist } = m;
  let write = 0;
  let hideUntil = 0;
  let freeUntil = 0;
  for (let p = 0; p < n; p++) {
    const s = offset[p];
    const e = offset[p + 1];
    offset[p] = write;
    if (p < hideUntil) continue;
    for (let k = s; k < e; k++) {
      len[write] = len[k];
      dist[write] = dist[k];
      write++;
    }
    if (p >= freeUntil && e > s && len[e - 1] + MIN_MATCH >= nice) {
      const L = len[e - 1] + MIN_MATCH;
      hideUntil = p + L - free;
      freeUntil = p + L;
    }
  }
  offset[n] = write;
  return { offset, len: len.subarray(0, write), dist: dist.subarray(0, write) };
}
