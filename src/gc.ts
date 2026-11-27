// Explicit garbage collection, to keep memory flat through thousands of small zlib calls.
//
// Node's zlib keeps each finished stream's native buffers (its copy of the preset dictionary among them) until the
// stream object is garbage collected, and the brute-force filter search makes thousands of such streams while hardly
// touching the JavaScript heap, so V8 sees no reason to collect: memory climbs by hundreds of megabytes over a set.
// Collecting every few hundred streams keeps it flat. V8's collector is reached by turning on its expose-gc flag at
// run time; should that ever be unavailable, collection is simply skipped. It changes no output, only memory use.

import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';

let collector: (() => void) | null = null;
try {
  setFlagsFromString('--expose-gc');
  const gc: unknown = runInNewContext('gc');
  if (typeof gc === 'function') collector = gc as () => void;
} catch {
  collector = null;
}

/** Runs a full garbage collection when the collector is available. */
export function collectGarbage(): void {
  collector?.();
}

let streams = 0;

/** Counts one finished zlib stream and collects after every `every` of them. */
export function streamDone(every = 256): void {
  if (++streams % every === 0) collectGarbage();
}
