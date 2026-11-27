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


## Second round (after the first submission ranked about 106th of 4,468 on the practice board)

| # | Change | Result | Notes |
| --- | --- | --- | --- |
| 27 | Exact-Up: rows identical to the row above written with Up (zeros) | flat images -0.3% to -2.4% on 5 of 7, worse on 2 | palette images now compress both plans when zlib cannot tell them apart |
| 28 | **Search every position, also inside long matches** (no skipping) | small images 789.8 -> 800.3, 3x slower | the parse can choose where to cut runs of 258-byte matches |
| 29 | The O(1) run/pattern shortcut in record mode too | same bytes | not the bottleneck: the parse was (256 lengths tried a byte in long repeats) |
| 30 | Continuation-aware parse: a match that continues the previous position's tries only its first 16 lengths and its full length | 800.0, as fast as before | 24-image bench 781.2 -> 789.7 |
| 31 | ...but photographic i006 got worse (0.862 -> 0.874): price iteration drifts with every interior match | | |
| 32 | Interior hiding variants (keep the last K positions of each long match) | K = 16/64 lose the flat gain | the gain needs the deep interiors |
| 33 | Per-block choice between hidden and full interiors | no change | the full matches win every block from the same prices |
| 34 | **Whole-stream passes on hidden interiors, block re-parses on all matches** | 789.3 (bench), i006 0.842 | best of both, and faster |
| 35 | Stitched plan: per 16-row band, the plan (none/brute/bands) that compresses smallest after the stitched data | practice i002 0.775 -> 0.755 | cheap (50-100 ms); zlib favours it a little |
| 36 | Fixed filter plans added to stitching; finer bands | mixed | not taken |
| 37 | Block splitter: finer grid, more tries, bottom-up merge | +0.0 to +0.2 | not taken |
| 38 | Row-distance candidates (a row and two rows up offered at every position) | +0.27 for +30% time | not taken |
| 39 | First prices from the fixed Huffman code | 788.0 vs 789.3 | worse |
| 40 | **First prices from a literals-only model** (literal-heavy basin) | 792.6 vs 792.0 | alpha images -1.3% to -1.7%; grey images worse |
| 41 | Both basins followed to the end, cheaper kept | +1.4 on small images for 1.7x time | basin chosen by colour type instead: greedy for grey, literal otherwise |
| 42 | More passes and block rounds; small images get more | +1.3 to +2.7 | trimmed to fit the time budget |
| 43 | Smaller brute-force dictionary or lower zlib level for trials | 0.3% to 1% worse | kept 32 KiB, level 7 |
| 44 | Repeated rows weigh only None and Up; zero rows weigh nothing | same choices | fewer zlib calls on alpha images |
| 45 | Kit grade-local, process driver, two executions | **795,842** | reproduced byte for byte |

Averages over the seven test sets: 779.5 for the first submission, 795.8 now (practice 795.8, A 792.1, B 799.5,
C 784.9, D 799.4, E 789.3, F 809.7). Timing on this laptop, which slows by up to 60% when hot: the new version
takes about 1.2 times the first submission's time on typical sets (23-28 s here) and 1.3 times on the set of the 8
heaviest test images (35 s here, against the kit's scale compressor at 1.7 s for "about 2 s"); memory about 240 MB.

## Third round

| # | Change | Result | Notes |
| --- | --- | --- | --- |
| 46 | Extreme deflate effort (11x time) on the practice candidates | 794.9 -> 799.0 | effort explains about 4 of the 11 points to the leader |
| 47 | Per-row filters by the region's own entropy in the photo rows of i003 | no change | the filters were already right there |
| 48 | Which extreme setting pays: contCap 64 +2.5, block rounds 5 +1.2, block passes 4 +0.8, two basins +0.7, passes 10 +0.5, depth/keep +0.3 | | the continuation shortcut was costing the most |
| 49 | Full relaxation at seams (positions reached by a long match) | 797.5, 2.5x time | seams are too frequent |
| 50 | **Exact continuation pruning**: a continuing match can only beat the previous position where cost[i] < cost[i-1] or at length-code boundaries whose price rise exceeds the difference; only those lengths are tried | 798.35 = full relaxation, at 1.17x the time of the shortcut | bug found on the way: a block's last two bytes produced a length-2 match (now guarded) |
| 51 | Plain two-queue Huffman, package-merge only when deeper than 15 bits | same bytes | 1.2 s less on the heaviest set |
| 52 | Average left out of colour brute force (almost never chosen there) | -0.03 | fewer zlib calls |
| 53 | Screening at zlib level 4 | set B 801.8 -> 696.8 | mis-ranks badly; level 6 kept |
| 54 | Kit grade-local, two executions | **799,008** | reproduced byte for byte |

Seven-set average 798.2 (practice 799.0, A 793.7, B 801.8, C 786.9, D 801.3, E 791.4, F 813.2). About 1.28 times the
first submission's time on both the practice set and the heaviest set (33 s here).
