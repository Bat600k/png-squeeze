# Experiment log

Scores are mean checker points per image (0 to 1,000) on the kit's practice set unless noted; the contest score is
1,000 times that mean. Size ratios are answer bytes over the scale compressor's bytes (lower is better).

| # | Change | Practice mean | Notes |
| --- | --- | --- | --- |
| 0 | Kit house baseline fixed-paeth (RGBA, Paeth, zlib 9) | 420.4 | grade-local, 420,399 |
| 1 | Best of forms x {none, paeth, minsum, entropy} with Node zlib level 9 | 694.4 | palette for flat, RGB/grey/RGBA otherwise |
| 2 | Own deflate v1: hash chains (48 deep), optimal parse, row-grid block split DP | 714.4 | beats zlib on filtered photos, loses on flat UI |
| 3 | Hash chains 4096 deep | (i001 0.858 vs 0.911) | depth matters a lot, but 3 to 5 s an image |
| 4 | Binary-tree matcher, skipped positions not inserted | 664.0 | later rows lose their candidates |
| 5 | Binary-tree matcher, skipped positions inserted (O(1) for runs and periodic patterns) | 732.2 | |
| 6 | Single block (no split) instead of the grid DP split | better on i001/i007 | the grid split's estimates were hurting |
| 7 | Recursive split on the symbol stream, exact block costs, keep only improvements; depth 512, 3 passes | 769.3 | |
| 8 | Full pipeline: forms x {none, paeth, minsum, entropy, brute zlib-9, brute + zero bias}, zlib screen, own deflate | 777.4 | 31.5 s for 8 images, too slow |
| 9 | Fix: the O(1) run/pattern insertion never fired (condition could not hold at the 258 cap) | 777.4 | same bytes, matcher 40% faster |
| 10 | Palettes skip the channel forms; plans trimmed to none/entropy/brute/brute-z (brute-z only when none is close) | 777.4 | 21.4 s |
| 11 | Brute force with one look-ahead row plus zero bias (b9zL1); plans none/brute/b9zL1 | 782.3 | set A 779.4, set B 788.2; 24 s |
| 12 | Brute force at zlib level 7 instead of 9 (same quality on average, 2-3x faster, no pathological grey case) | 777.6 | set A 779.4, set B 786.9; 16 s. Practice loses 5 to two zlib mis-rankings |
| 13 | Deflate settings (24-image bench of saved candidates, base 781.33): passes 5 +0.8, block rounds 3 +1.0, block passes 3 +1.1, depth 256/1024 +-0.1, skip-insert depth 64/16 -11.6/-21.2 | | extra passes cost 15-40% time |
| 14 | Prices from Huffman code lengths instead of entropy | 779.20 (bench) | worse; the unseen-symbol floor makes no difference |
| 15 | Viterbi over brute-force trial sizes with a filter-switch penalty | mixed | never better than b7zL1; dropped |
| 16 | Evened counts as a second Huffman tree candidate per block (cheaper header) | 781.50 (bench) | +0.17, free |
| 17 | 14 filter plans x 17 non-palette images (practice, sets A, B), each through zlib and our deflate (`tools/variants.ts`) | | oracle over all plans 774.9 vs 770.2 for none/brute/b7zL1 picked by zlib |
| 18 | Band brute force: one filter for each pair of rows, chosen with the next pair in view, zero bias (band2zL1) | 772.7 (17 images) | replaces b7zL1 (770.2), and faster; adding band4z gives 773.2 for +0.3 s an image, not taken |
| 19 | Plans none/brute/bands on the full pipeline | 783.8 | sets A-E 778.6 / 787.3 / 779.0 / 781.9 / 768.1 |
| 20 | Screening by zlib level 6 instead of 9 | 783.5 | same picks within noise, 40% less time (26 s -> 16 s on practice) |
| 21 | Memory: peak 350-430 MB on Windows. Ring buffer for parse costs, 1-byte match lengths, at most 4 matches kept per position (-0.3 on the bench) | | no real change: the cause was elsewhere |
| 22 | Found it: Node's zlib frees each stream's native buffers (its dictionary copy) only at garbage collection; thousands of brute-force trials leave hundreds of MB. Explicit GC every 256 trials (`src/gc.ts`) | same bytes | peak 186-250 MB on every set |
| 23 | zlib memLevel 8 for trials, 2 KiB output chunks | same bytes | smaller zlib state, less garbage |
| 24 | Skip the band plan when unfiltered is more than twice the brute force by zlib (photographic images, the slowest) | 772.8 vs 772.7 (17 images) | no loss, about 0.6 s saved on heavy images |
| 25 | Heavy finalists (zlib weight over 350 kB, about 3 of 56 test images) get 2 passes and 1 block pass | -3 on those images | caps the worst case: a set of the 8 heaviest test images takes 24-26 s here |
| 26 | Kit grade-local, process driver, two executions | **783,122** | reproduced byte for byte; repository 99 kB |

Timing on this machine (i7-12700H laptop, speed varies by up to 60% with heat): typical sets 15-23 s, the worst
test set 24-30 s. The kit's own scale compressor, which its notes put at "about 2 s a set" on their machine, takes
1.5 s here, so the grader may be about 1.3 times slower.

Average over all seven test sets (practice and A-F): 779.5.
