# png-squeeze

[![make.fun · png-squeeze-01-run-20261127](https://make.fun/badge/png-squeeze-01-run-20261127.svg)](https://make.fun/bounty/png-squeeze-01-run-20261127?utm_source=github&utm_medium=readme&utm_campaign=png-squeeze-01-run-20261127)
[![rank](https://make.fun/badge/png-squeeze-01-run-20261127/Bat600k/png-squeeze/rank.svg)](https://make.fun/bounty/png-squeeze-01-run-20261127/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=png-squeeze-01-run-20261127)
[![reward](https://make.fun/badge/png-squeeze-01-run-20261127/Bat600k/png-squeeze/reward.svg)](https://make.fun/bounty/png-squeeze-01-run-20261127?utm_source=github&utm_medium=readme&utm_campaign=png-squeeze-01-run-20261127)

A lossless PNG recompressor for screenshots, written from scratch in TypeScript for Node 22 with no dependencies
beyond Node's built-in modules. It is an entry in make.fun's "Squeeze screenshots into the smallest PNG" bounty:
each 1280×720 RGBA screenshot arrives as a stored (uncompressed) PNG and has to be written back, pixel for pixel,
in as few bytes as possible, eight images inside one 60-second, single-CPU budget.

## How it works

1. **Forms** (`src/forms.ts`). The image is analysed once: a palette (colour type 3) when it holds at most 256
   colours, grey (type 0) or grey+alpha (type 4) when every pixel is grey, RGB (type 2) or RGBA (type 6) otherwise,
   and a tRNS colour key instead of an alpha channel when a single fully transparent value allows it. Transparent
   pixels keep their colour, so the result is exact in all four channels.
2. **Filters** (`src/filtering.ts`). Palette indices are left unfiltered, or Up where a row repeats the one above
   (both are compressed when zlib cannot tell them apart). Channel data gets four plans: no filter, a per-row brute
   force (each of the five PNG filters compressed by zlib after the 32 KiB already chosen), a brute force over pairs
   of rows that looks one pair ahead and leans towards unfiltered rows, and a stitched plan that takes each band of
   16 rows from whichever of those compresses it smallest. zlib weighs the plans quickly and the lightest goes on.
3. **Deflate** (`src/deflate/`), our own encoder:
   - binary-tree match finder (`matcher.ts`) with deep searches at every position, inside long matches too, a
     hashed table of 3-byte strings for short matches, and O(1) insertion for runs and repeating pixel patterns;
   - optimal parsing (`parse.ts`): a shortest path over every position under bit prices learnt from the previous
     pass; a match that merely continues the previous position's is tried only where it can beat it (at seams
     and length-code boundaries), the same result as trying every length at a fraction of the cost;
   - the whole-stream passes run with long-match interiors hidden (their prices converge better) and start from a
     literals-only model (or a greedy parse's statistics for grey images): where the price iteration starts decides
     which optimum it settles in;
   - block splitting (`split.ts`) on the symbol stream, accepted only when the exact cost of the two blocks beats
     the one; every block is then re-parsed under its own prices with every match available;
   - exact block coding (`block.ts`): length-limited Huffman codes by package-merge, the cheapest run-length coding
     of the tree header, and the cheapest of dynamic, fixed or stored blocks.
4. **Container** (`src/png/`): CRC-32, Adler-32, the chunk writer and a decoder used to read the input and, in the
   tools, to prove each answer decodes back to the same pixels.

Everything is computed from the pixels alone, with no clock and no randomness, so two runs write the same bytes.
Effort is set by the data, not the clock: the heaviest photographic images get a lighter deflate so that a whole
set stays well inside the time limit, and `src/gc.ts` collects zlib's finished streams every few hundred trials
so memory stays near 200 MB.

## Run it

```sh
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

`/input/<id>/image.png` is read and `/output/<id>/image.png` written when the variables are not set.

## Development tools

`tools/` holds the scripts used while building it (not run by `main.ts`): `evaluate.ts` scores a whole set with the
contest's formula and checks every answer pixel by pixel, `deflate-bench.ts` and `dump-raw.ts` compare deflate
settings on saved candidates, and the `try-*`/`variants.ts` scripts are the experiments logged in
[EXPERIMENTS.md](EXPERIMENTS.md).

## License

MIT, see [LICENSE](LICENSE).
