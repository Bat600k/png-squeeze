// Length-limited Huffman code lengths (plain Huffman, with package-merge when that is too deep), and canonical codes.

/**
 * Optimal code lengths (each at most `maxBits`) for `freq`. Symbols with frequency 0 get length 0. With a single used
 * symbol it gets length 1. An ordinary Huffman code is built first (two queues over the sorted weights, linear after
 * the sort); only when it is deeper than `maxBits`, which is rare, does package-merge find the limited one.
 */
export function codeLengths(freq: ArrayLike<number>, maxBits: number): Uint8Array {
  const n = freq.length;
  const syms: number[] = [];
  for (let i = 0; i < n; i++) if (freq[i] > 0) syms.push(i);
  const m = syms.length;
  if (m <= 2) {
    const lengths = new Uint8Array(n);
    for (const s of syms) lengths[s] = 1;
    return lengths;
  }
  syms.sort((a, b) => freq[a] - freq[b] || a - b);
  // Nodes 0..m-1 are the leaves in weight order; merged nodes follow. parent[] links each node to its merge.
  const weight = new Float64Array(2 * m);
  const parent = new Int32Array(2 * m);
  for (let i = 0; i < m; i++) weight[i] = freq[syms[i]];
  let leaf = 0;
  let inner = m;
  let next = m;
  const take = () => (leaf < m && (inner >= next || weight[leaf] <= weight[inner]) ? leaf++ : inner++);
  while (next < 2 * m - 1) {
    const a = take();
    const b = take();
    weight[next] = weight[a] + weight[b];
    parent[a] = next;
    parent[b] = next;
    next++;
  }
  // Depths from the root (the last node) down.
  const depth = new Uint8Array(2 * m);
  let deepest = 0;
  for (let v = 2 * m - 3; v >= 0; v--) {
    depth[v] = depth[parent[v]] + 1;
    if (v < m && depth[v] > deepest) deepest = depth[v];
  }
  if (deepest <= maxBits) {
    const lengths = new Uint8Array(n);
    for (let i = 0; i < m; i++) lengths[syms[i]] = depth[i];
    return lengths;
  }
  return packageMerge(freq, maxBits);
}

/** Length-limited code lengths by package-merge (used when the plain Huffman code is too deep). */
function packageMerge(freq: ArrayLike<number>, maxBits: number): Uint8Array {
  const n = freq.length;
  const lengths = new Uint8Array(n);
  const syms: number[] = [];
  for (let i = 0; i < n; i++) if (freq[i] > 0) syms.push(i);
  const m = syms.length;
  if (m === 0) return lengths;
  if (m <= 2) {
    for (const s of syms) lengths[s] = 1;
    return lengths;
  }
  syms.sort((a, b) => freq[a] - freq[b] || a - b);

  // Node storage: weight, and either a leaf (left = -1, right = symbol) or a package of two nodes.
  const cap = 2 * m * maxBits + m;
  const weight = new Float64Array(cap);
  const left = new Int32Array(cap);
  const right = new Int32Array(cap);
  let nodes = 0;
  const leaves = new Int32Array(m);
  for (let i = 0; i < m; i++) {
    weight[nodes] = freq[syms[i]];
    left[nodes] = -1;
    right[nodes] = syms[i];
    leaves[i] = nodes++;
  }

  let list: Int32Array = leaves;
  for (let level = 1; level < maxBits; level++) {
    const packs = list.length >> 1;
    const merged = new Int32Array(m + packs);
    let li = 0;
    let pi = 0;
    let k = 0;
    const packIds = new Int32Array(packs);
    for (let p = 0; p < packs; p++) {
      const a = list[2 * p];
      const b = list[2 * p + 1];
      weight[nodes] = weight[a] + weight[b];
      left[nodes] = a;
      right[nodes] = b;
      packIds[p] = nodes++;
    }
    while (li < m || pi < packs) {
      if (pi >= packs || (li < m && weight[leaves[li]] <= weight[packIds[pi]])) merged[k++] = leaves[li++];
      else merged[k++] = packIds[pi++];
    }
    list = merged;
  }

  // The first 2m - 2 items of the last list; every time a leaf is reached its code gets one bit longer.
  const stack: number[] = [];
  for (let i = 0; i < 2 * m - 2; i++) stack.push(list[i]);
  while (stack.length > 0) {
    const node = stack.pop() as number;
    if (left[node] === -1) lengths[right[node]]++;
    else {
      stack.push(left[node]);
      stack.push(right[node]);
    }
  }
  return lengths;
}

/** Canonical Huffman codes (RFC 1951 section 3.2.2) for the given lengths. */
export function canonicalCodes(lengths: Uint8Array): Uint16Array {
  let maxLen = 0;
  for (let i = 0; i < lengths.length; i++) if (lengths[i] > maxLen) maxLen = lengths[i];
  const blCount = new Uint16Array(maxLen + 1);
  for (let i = 0; i < lengths.length; i++) if (lengths[i] > 0) blCount[lengths[i]]++;
  const next = new Uint16Array(maxLen + 2);
  let code = 0;
  for (let bits = 1; bits <= maxLen; bits++) {
    code = (code + blCount[bits - 1]) << 1;
    next[bits] = code;
  }
  const codes = new Uint16Array(lengths.length);
  for (let i = 0; i < lengths.length; i++) {
    const len = lengths[i];
    if (len > 0) codes[i] = next[len]++;
  }
  return codes;
}
