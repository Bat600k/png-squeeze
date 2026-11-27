// Helpers shared by the development tools (not used by main.ts): loading a test set and scoring a file size the way
// the contest's checker does.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { decodePng, type Image } from '../src/png/decode.ts';

export type Instance = { id: string; theme: string; scale: number; floor: number; target: number; image: Image; input: Uint8Array };

/** A set directory holds input/<id>/image.png and reference/manifest.json (the kit's practice/ or a drawn set). */
export function loadSet(dir: string, only?: string[]): Instance[] {
  const manifest = JSON.parse(readFileSync(join(dir, 'reference', 'manifest.json'), 'utf8'));
  const out: Instance[] = [];
  for (const inst of manifest.instances) {
    if (only && only.length > 0 && !only.includes(inst.id)) continue;
    const input = new Uint8Array(readFileSync(join(dir, 'input', inst.id, 'image.png')));
    const k = inst.key;
    out.push({ id: inst.id, theme: k.theme, scale: k.scale_bytes, floor: k.floor_bytes, target: k.target_bytes, image: decodePng(input), input });
  }
  return out;
}

/** Points the checker gives an exact answer of `bytes` bytes. */
export function points(inst: Instance, bytes: number): number {
  const share = (inst.floor - bytes) / (inst.floor - inst.target);
  return 1000 * Math.min(1, Math.max(0, share));
}

export function sameImage(a: Image, b: Image): boolean {
  if (a.width !== b.width || a.height !== b.height || a.rgba.length !== b.rgba.length) return false;
  for (let i = 0; i < a.rgba.length; i++) if (a.rgba[i] !== b.rgba[i]) return false;
  return true;
}
