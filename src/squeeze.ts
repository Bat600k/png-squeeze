// The whole recompression of one image: every lossless form, a few filter plans for each, a fast screen of those
// candidates by zlib, then our own deflate on the most promising one(s); the smallest file wins.

import { deflateSync } from 'node:zlib';
import { formsOf, chunkOverhead, type Form } from './forms.ts';
import { applyFilters, bruteFilters, entropyFilters, fixedFilters, type Layout } from './filtering.ts';
import { zlibCompress, DEFAULT_OPTIONS, type DeflateOptions } from './deflate/index.ts';
import { ihdr, writePng, type Chunk } from './png/chunks.ts';
import { type Image } from './png/decode.ts';

export type Candidate = { form: Form; plan: string; raw: Uint8Array; screened: number };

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
  log?: (line: string) => void;
};

export const DEFAULT_SQUEEZE: SqueezeOptions = {
  deflate: DEFAULT_OPTIONS,
  finalists: 1,
  heavyScreened: 350_000,
  heavyDeflate: { passes: 2, blockPasses: 1 },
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
  const make = (plan: string, types: Uint8Array): Candidate => {
    const raw = applyFilters(img, types);
    return { form, plan, raw, screened: weigh(raw) + extra };
  };
  const none = make('none', fixedFilters(img.height, 0));
  if (form.colourType === 3) return [none];
  const brute = make('brute', bruteFilters(img));
  // Where unfiltered rows are far worse than filtered ones (photographic content), leaning towards them never won on
  // the test sets, and these are the slowest images: skip that plan there.
  if (none.screened > 2 * brute.screened) return [none, brute];
  return [none, brute, make('bands', bruteFilters(img, { lookahead: 2, commit: 2, zeroBias: 0.3 }))];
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
  // Only the finalists' data is kept through the expensive stage.
  const finalists = screen(image).slice(0, Math.max(1, opts.finalists));
  let best: Uint8Array | null = null;
  for (const c of finalists) {
    const settings = c.screened > opts.heavyScreened ? { ...opts.deflate, ...opts.heavyDeflate } : opts.deflate;
    const file = pngOf(image.width, image.height, c.form, zlibCompress(c.raw, settings));
    opts.log?.(`${c.form.name}/${c.plan}: screened ${c.screened}, file ${file.length}`);
    if (best === null || file.length < best.length) best = file;
  }
  return best as Uint8Array;
}
