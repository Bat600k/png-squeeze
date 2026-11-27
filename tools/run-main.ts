// Development aid: runs main.ts in this process (input and output folders from MAKEFUN_INPUT_DIR and
// MAKEFUN_OUTPUT_DIR) and reports its wall time and peak memory.
const start = performance.now();
await import('../main.ts');
console.log(`main.ts: ${((performance.now() - start) / 1000).toFixed(1)} s, peak RSS ${(process.resourceUsage().maxRSS / 1024).toFixed(0)} MB`);
