// The whole recompression of one image: every lossless form, a few filter plans for each, a fast screen of those
// candidates by zlib, then our own deflate on the most promising one(s); the smallest file wins.

import { deflateSync } from 'node:zlib';
import { formsOf, chunkOverhead, type Form } from './forms.ts';
import { applyFilters, bruteFilters, exactUpFilters, fixedFilters, stitchPlans, type Layout } from './filtering.ts';
import { zlibCompress, DEFAULT_OPTIONS, type DeflateOptions } from './deflate/index.ts';
import { ihdr, writePng, type Chunk } from './png/chunks.ts';
import { type Image } from './png/decode.ts';

/** A form with a filter plan applied; `exact` ones are cheap enough to go through our deflate whatever zlib says. */
export type Candidate = { form: Form; plan: string; raw: Uint8Array; screened: number; exact: boolean };

export type SqueezeOptions = {
  deflate: DeflateOptions;
  /** How many screened candidates go through our own deflate. */
  finalists: number;
  /**
   * A finalist whose zlib weight exceeds this many bytes is heavy photographic content, the slowest kind of image:
   * `heavyDeflate` lightens its compression so that a set full of them still ends well inside the time limit.
   */
  heavyScreened: number;
  heavyDeflate: Partial<DeflateOptions>;
  /** Candidates of at most this many bytes (palette and grey data) compress fast: they get `smallDeflate` on top. */
  smallBytes: number;
  smallDeflate: Partial<DeflateOptions>;
  /** Larger (RGB, RGBA) candidates get `largeDeflate` on top. */
  largeDeflate: Partial<DeflateOptions>;
  log?: (line: string) => void;
};

export const DEFAULT_SQUEEZE: SqueezeOptions = {
  deflate: DEFAULT_OPTIONS,
  finalists: 1,
  heavyScreened: 350_000,
  heavyDeflate: { passes: 2, blockRounds: 2, blockPasses: 1 },
  smallBytes: 1_100_000,
  smallDeflate: { passes: 4, blockRounds: 3, blockPasses: 2 },
  largeDeflate: { passes: 3, blockRounds: 2, blockPasses: 2 },
};

// Level 6 ranks the candidates as well as level 9 did on every test set, in a third of the time (EXPERIMENTS.md).
const SCREEN_LEVEL = 6;

/** zlib's bytes for a filtered candidate: a fast stand-in for what our own deflate will make of it. */
function weigh(raw: Uint8Array): number {
  return deflateSync(raw, { level: SCREEN_LEVEL, memLevel: 9 }).length;
}

/**
 * The candidates for one form, each weighed by zlib. Palette indices are left unfiltered (filtering them rarely
 * pays). Channel forms try no filter, the per-row brute force, and a brute force over pairs of rows that looks one
 * pair ahead and leans towards unfiltered rows, which keep matching each other (EXPERIMENTS.md, 17-19).
 */
function candidatesFor(form: Form, img: Layout): Candidate[] {
  const extra = chunkOverhead(form);
  const make = (plan: string, types: Uint8Array, exact = false): Candidate => {
    const raw = applyFilters(img, types);
    return { form, plan, raw, screened: weigh(raw) + extra, exact };
  };
  const noneTypes = fixedFilters(img.height, 0);
  if (form.colourType === 3) {
    // Palette data compresses fast: both plans go through our deflate. Rows that repeat the row above become runs
    // of zeros under Up, which often (not always) beats copying them.
    const out = [make('none', noneTypes, true)];
    const up = exactUpFilters(img);
    if (up.some((t) => t !== 0)) out.push(make('exact-up', up, true));
    return out;
  }
  const none = make('none', noneTypes);
  // Average is worth trying on grey data only; colour rows practically never choose it.
  const average = form.colourType === 0 || form.colourType === 4;
  const bruteTypes = bruteFilters(img, { average });
  const brute = make('brute', bruteTypes);
  const plans = [noneTypes, bruteTypes];
  const out = [none, brute];
  // Where unfiltered rows are far worse than filtered ones (photographic content), leaning towards them never won on
  // the test sets, and these are the slowest images: skip that plan there.
  if (none.screened <= 2 * brute.screened) {
    const bandTypes = bruteFilters(img, { lookahead: 2, commit: 2, zeroBias: 0.3, average });
    plans.push(bandTypes);
    out.push(make('bands', bandTypes));
  }
  // Each band of rows from whichever plan serves it best.
  out.push(make('stitched', stitchPlans(img, plans)));
  return out;
}

/** All candidates, the smallest by zlib first. */
export function screen(image: Image): Candidate[] {
  const out: Candidate[] = [];
  for (const form of formsOf(image.rgba)) {
    // Unfiltered palette data compresses the same whatever the palette's order: one order is enough.
    if (form.name === 'palette/luma') continue;
    out.push(...candidatesFor(form, { samples: form.samples, width: image.width, height: image.height, bpp: form.bpp }));
  }
  return out.sort((a, b) => a.screened - b.screened);
}

export function pngOf(width: number, height: number, form: Form, idat: Uint8Array): Uint8Array {
  const chunks: Chunk[] = [{ type: 'IHDR', data: ihdr(width, height, form.colourType) }];
  if (form.plte) chunks.push({ type: 'PLTE', data: form.plte });
  if (form.trns) chunks.push({ type: 'tRNS', data: form.trns });
  chunks.push({ type: 'IDAT', data: idat });
  chunks.push({ type: 'IEND', data: new Uint8Array(0) });
  return writePng(chunks);
}

/** The smallest PNG we can make of the image. */
export function squeeze(image: Image, opts: SqueezeOptions = DEFAULT_SQUEEZE): Uint8Array {
  // Only the finalists' data is kept through the expensive stage: the best by zlib, and the cheap exact ones that
  // zlib cannot tell apart from it (within 1%).
  const ranked = screen(image);
  const finalists = ranked.filter((c, k) => k < Math.max(1, opts.finalists) || (c.exact && c.screened <= ranked[0].screened * 1.01));
  const settingsOf = (c: Candidate): DeflateOptions => {
    const size = c.raw.length <= opts.smallBytes ? opts.smallDeflate : opts.largeDeflate;
    // Grey data settles better from a greedy parse's prices; palettes, RGB and RGBA from the literal-heavy start.
    const grey = c.form.colourType === 0 || c.form.colourType === 4;
    const basins: DeflateOptions['basins'] = grey ? ['greedy'] : ['literal'];
    return { ...opts.deflate, basins, ...size, ...(c.screened > opts.heavyScreened ? opts.heavyDeflate : {}) };
  };
  const compress = (c: Candidate, settings: DeflateOptions): Uint8Array => {
    const file = pngOf(image.width, image.height, c.form, zlibCompress(c.raw, settings));
    opts.log?.(`${c.form.name}/${c.plan} [${settings.basins.join('+')}]: screened ${c.screened}, file ${file.length}`);
    return file;
  };
  // Every finalist from the first price basin; the further basins only for the winner.
  let best: Uint8Array | null = null;
  let winner: Candidate | null = null;
  for (const c of finalists) {
    const settings = settingsOf(c);
    const file = compress(c, { ...settings, basins: settings.basins.slice(0, 1) });
    if (best === null || file.length < best.length) {
      best = file;
      winner = c;
    }
  }
  const won = winner as Candidate;
  const settings = settingsOf(won);
  for (const basin of settings.basins.slice(1)) {
    const file = compress(won, { ...settings, basins: [basin] });
    if (file.length < (best as Uint8Array).length) best = file;
  }
  return best as Uint8Array;
}
