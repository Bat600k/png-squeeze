// The lossless ways an RGBA image can be laid out as PNG samples ("forms"): a palette when it holds at most 256
// colours, grey or grey+alpha when every pixel is grey, RGB or RGBA otherwise, and a tRNS colour key in place of an
// alpha channel when exactly one fully transparent value appears and no opaque pixel shares it.

export type Form = {
  name: string;
  colourType: number;
  /** Bytes per pixel in the sample buffer. */
  bpp: number;
  /** height rows of width * bpp samples, unfiltered. */
  samples: Uint8Array;
  plte: Uint8Array | null;
  trns: Uint8Array | null;
};

export type Analysis = {
  opaque: boolean;
  grey: boolean;
  /** Distinct RGBA colours (as little-endian words) with their counts, or null when there are more than 256. */
  colours: Map<number, number> | null;
};

function wordsOf(rgba: Uint8Array): Uint32Array {
  const aligned = rgba.byteOffset % 4 === 0 ? rgba : rgba.slice();
  return new Uint32Array(aligned.buffer, aligned.byteOffset, aligned.length >>> 2);
}

export function analyse(rgba: Uint8Array): Analysis {
  const words = wordsOf(rgba);
  let opaque = true;
  let grey = true;
  let colours: Map<number, number> | null = new Map();
  for (let i = 0, d = 0; i < words.length; i++, d += 4) {
    if (rgba[d + 3] !== 255) opaque = false;
    if (rgba[d] !== rgba[d + 1] || rgba[d] !== rgba[d + 2]) grey = false;
    if (colours !== null) {
      const w = words[i];
      const k = colours.get(w);
      if (k !== undefined) colours.set(w, k + 1);
      else if (colours.size === 256) colours = null;
      else colours.set(w, 1);
    }
  }
  return { opaque, grey, colours };
}

/** The single fully transparent value that can stand in for the alpha channel via tRNS, or -1 when there is none. */
function colourKey(rgba: Uint8Array, grey: boolean): number {
  const valueAt = (d: number) => (grey ? rgba[d] : (rgba[d] << 16) | (rgba[d + 1] << 8) | rgba[d + 2]);
  let key = -1;
  for (let d = 0; d < rgba.length; d += 4) {
    const a = rgba[d + 3];
    if (a === 255) continue;
    if (a !== 0) return -1;
    const v = valueAt(d);
    if (key === -1) key = v;
    else if (key !== v) return -1;
  }
  if (key === -1) return -1;
  for (let d = 0; d < rgba.length; d += 4) {
    if (rgba[d + 3] === 255 && valueAt(d) === key) return -1;
  }
  return key;
}

function channelSamples(rgba: Uint8Array, colourType: number): Uint8Array {
  if (colourType === 6) return rgba;
  const n = rgba.length >>> 2;
  const ch = colourType === 0 ? 1 : colourType === 4 ? 2 : 3;
  const out = new Uint8Array(n * ch);
  for (let i = 0, d = 0, s = 0; i < n; i++, d += 4, s += ch) {
    out[s] = rgba[d];
    if (colourType === 4) out[s + 1] = rgba[d + 3];
    else if (colourType === 2) {
      out[s + 1] = rgba[d + 1];
      out[s + 2] = rgba[d + 2];
    }
  }
  return out;
}

type Entry = { word: number; r: number; g: number; b: number; a: number; count: number };

function entriesOf(colours: Map<number, number>): Entry[] {
  const out: Entry[] = [];
  for (const [word, count] of colours) {
    out.push({ word, r: word & 0xff, g: (word >>> 8) & 0xff, b: (word >>> 16) & 0xff, a: word >>> 24, count });
  }
  return out;
}

/**
 * A palette form whose entries follow `order` (a permutation of the colours). Transparent entries are moved to the
 * front so the tRNS chunk stays short.
 */
export function paletteForm(rgba: Uint8Array, colours: Map<number, number>, rank: (e: Entry) => number, name: string): Form {
  const entries = entriesOf(colours).sort((x, y) => {
    const tx = x.a === 255 ? 1 : 0;
    const ty = y.a === 255 ? 1 : 0;
    return tx - ty || rank(x) - rank(y) || x.word - y.word;
  });
  const index = new Map<number, number>();
  const plte = new Uint8Array(entries.length * 3);
  let transparent = 0;
  entries.forEach((e, i) => {
    index.set(e.word, i);
    plte[i * 3] = e.r;
    plte[i * 3 + 1] = e.g;
    plte[i * 3 + 2] = e.b;
    if (e.a !== 255) transparent = i + 1;
  });
  const trns = transparent === 0 ? null : Uint8Array.from(entries.slice(0, transparent), (e) => e.a);
  const words = wordsOf(rgba);
  const samples = new Uint8Array(words.length);
  for (let i = 0; i < words.length; i++) samples[i] = index.get(words[i]) as number;
  return { name, colourType: 3, bpp: 1, samples, plte, trns };
}

/** Every form worth trying for the image, the cheapest-looking first. */
export function formsOf(rgba: Uint8Array): Form[] {
  const { opaque, grey, colours } = analyse(rgba);
  const forms: Form[] = [];
  if (colours !== null && !grey) {
    // Unfiltered palette data compresses the same whatever the order; order matters only once filters are used.
    forms.push(paletteForm(rgba, colours, (e) => -e.count, 'palette/count'));
    forms.push(paletteForm(rgba, colours, (e) => 299 * e.r + 587 * e.g + 114 * e.b, 'palette/luma'));
    // A palette holds a non-grey image in a third of RGB's bytes or less: the channel forms are not worth trying.
    return forms;
  }
  const key = opaque ? -1 : colourKey(rgba, grey);
  let colourType: number;
  let trns: Uint8Array | null = null;
  if (grey) {
    colourType = opaque || key >= 0 ? 0 : 4;
    if (key >= 0) trns = Uint8Array.of(0, key);
  } else {
    colourType = opaque || key >= 0 ? 2 : 6;
    if (key >= 0) trns = Uint8Array.of(0, key >>> 16, 0, (key >>> 8) & 0xff, 0, key & 0xff);
  }
  const bpp = colourType === 0 ? 1 : colourType === 4 ? 2 : colourType === 2 ? 3 : 4;
  forms.push({ name: `ct${colourType}${trns ? '+key' : ''}`, colourType, bpp, samples: channelSamples(rgba, colourType), plte: null, trns });
  if (grey && colours !== null && colourType === 4) {
    // Grey with partial alpha but few colours: a palette avoids the second channel.
    forms.push(paletteForm(rgba, colours, (e) => e.r * 256 + e.a, 'palette/grey'));
  }
  return forms;
}

/** Bytes the form's PLTE and tRNS chunks add to the file. */
export function chunkOverhead(form: Form): number {
  return (form.plte ? 12 + form.plte.length : 0) + (form.trns ? 12 + form.trns.length : 0);
}
