// The five PNG row filters (0 None, 1 Sub, 2 Up, 3 Average, 4 Paeth) and their inverses.
// `bpp` is bytes per complete pixel; `prev` is the previous row's raw samples, or null on the first row.

/** The Paeth predictor of PNG's specification (section 9.4). */
export function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = p > a ? p - a : a - p;
  const pb = p > b ? p - b : b - p;
  const pc = p > c ? p - c : c - p;
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

/** Writes row `cur` filtered by `type` into `out` (same length as `cur`). */
export function filterRow(type: number, cur: Uint8Array, prev: Uint8Array | null, bpp: number, out: Uint8Array): void {
  const n = cur.length;
  switch (type) {
    case 0:
      out.set(cur);
      return;
    case 1:
      for (let i = 0; i < bpp; i++) out[i] = cur[i];
      for (let i = bpp; i < n; i++) out[i] = cur[i] - cur[i - bpp];
      return;
    case 2:
      if (prev === null) out.set(cur);
      else for (let i = 0; i < n; i++) out[i] = cur[i] - prev[i];
      return;
    case 3:
      if (prev === null) {
        for (let i = 0; i < bpp; i++) out[i] = cur[i];
        for (let i = bpp; i < n; i++) out[i] = cur[i] - (cur[i - bpp] >>> 1);
      } else {
        for (let i = 0; i < bpp; i++) out[i] = cur[i] - (prev[i] >>> 1);
        for (let i = bpp; i < n; i++) out[i] = cur[i] - ((cur[i - bpp] + prev[i]) >>> 1);
      }
      return;
    case 4:
      if (prev === null) {
        // With no row above, Paeth reduces to Sub.
        for (let i = 0; i < bpp; i++) out[i] = cur[i];
        for (let i = bpp; i < n; i++) out[i] = cur[i] - cur[i - bpp];
      } else {
        for (let i = 0; i < bpp; i++) out[i] = cur[i] - prev[i];
        for (let i = bpp; i < n; i++) out[i] = cur[i] - paeth(cur[i - bpp], prev[i], prev[i - bpp]);
      }
      return;
    default:
      throw new Error(`unknown filter type ${type}`);
  }
}

/** Undoes filter `type` in place on `row`, given the previous reconstructed row (or null). */
export function unfilterRow(type: number, row: Uint8Array, prev: Uint8Array | null, bpp: number): void {
  const n = row.length;
  switch (type) {
    case 0:
      return;
    case 1:
      for (let i = bpp; i < n; i++) row[i] = row[i] + row[i - bpp];
      return;
    case 2:
      if (prev !== null) for (let i = 0; i < n; i++) row[i] = row[i] + prev[i];
      return;
    case 3:
      if (prev === null) {
        for (let i = bpp; i < n; i++) row[i] = row[i] + (row[i - bpp] >>> 1);
      } else {
        for (let i = 0; i < bpp; i++) row[i] = row[i] + (prev[i] >>> 1);
        for (let i = bpp; i < n; i++) row[i] = row[i] + ((row[i - bpp] + prev[i]) >>> 1);
      }
      return;
    case 4:
      if (prev === null) {
        for (let i = bpp; i < n; i++) row[i] = row[i] + row[i - bpp];
      } else {
        for (let i = 0; i < bpp; i++) row[i] = row[i] + prev[i];
        for (let i = bpp; i < n; i++) row[i] = row[i] + paeth(row[i - bpp], prev[i], prev[i - bpp]);
      }
      return;
    default:
      throw new Error(`unknown filter type ${type}`);
  }
}
