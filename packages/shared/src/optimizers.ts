/**
 * oxipng recompresses a PNG without changing a pixel: 1% to 14% smaller on photos (the browser's and ImageMagick's own encoders are quick
 * rather than thorough). It is a small WebAssembly module (160 KB); the page's worker and the server's process each load it their own
 * way and hand it over compiled.
 */
import type { Optimizers } from './image-core.ts';

/** A compiled WebAssembly module (this package has no DOM or Node types to name it by). */
export type CompiledWasm = object;

/** How hard oxipng tries for a picture of this many pixels: it takes a few seconds per megapixel at level 2 and a second at level 1. */
export function pngLevel(pixels: number): number {
  return pixels <= 2_000_000 ? 2 : pixels <= 12_000_000 ? 1 : 0;
}

/**
 * The most a whole job may ask of oxipng, by all its pictures' pixels together: the pages of a long PDF are each small enough for level 2,
 * but 300 of them at level 2 took about 8 minutes of a 10-minute limit (2026-11-13: 1.67 s a page at 150 dpi). Level 2 costs about 1.1 s
 * and level 1 about 0.5 s per megapixel, so a job keeps to roughly 45 seconds of squeezing; past that its PNGs stay as written.
 */
export function jobPngLevel(totalPixels: number): number {
  return totalPixels <= 40_000_000 ? 2 : totalPixels <= 90_000_000 ? 1 : 0;
}

export async function createOptimizers(modules: { oxipng?: CompiledWasm }): Promise<Optimizers> {
  const out: Optimizers = {};
  if (modules.oxipng) {
    const oxipng = await import('@jsquash/oxipng/codec/pkg/squoosh_oxipng.js');
    oxipng.initSync(modules.oxipng as never);
    out.png = (png, level) => oxipng.optimise(png, level, false, true);
  }
  return out;
}
