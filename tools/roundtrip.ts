// Development aid: compresses each given raw file with our deflate and checks it inflates back exactly.
// usage: node tools/roundtrip.ts <raw files...>   (OPTS='{...}' to override settings)
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { zlibCompress, DEFAULT_OPTIONS } from '../src/deflate/index.ts';
const opts = { ...DEFAULT_OPTIONS, ...JSON.parse(process.env.OPTS ?? '{}') };
for (const f of process.argv.slice(2)) {
  const raw = new Uint8Array(readFileSync(f));
  let ok = false;
  try {
    ok = Buffer.compare(inflateSync(zlibCompress(raw, opts)), raw) === 0;
  } catch {
    ok = false;
  }
  console.log(f.split(/[\/]/).pop(), ok ? 'ok' : 'BROKEN');
}
