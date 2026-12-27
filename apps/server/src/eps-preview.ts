import { mkdir, open, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { epsBoundingBox, epsPreviewDpi, isDosEps, wrapDosEps } from '@converter/shared';
import type { Ghostscript } from './engines/image/ghostscript.ts';

/** EPS results larger than this are handed over without a preview (reading and rewriting them whole is not worth it). */
const MAX_EPS_BYTES = 150 * 1024 * 1024;
/** A preview never takes longer than this, nor more than the conversion has left. */
const MAX_PREVIEW_MS = 30_000;

/**
 * Gives an EPS result a TIFF preview, as a DOS EPS (ERR-0062: most apps show an EPS only through its preview, and draw a grey box with
 * "Creator: cairo …" otherwise). EPS from Inkscape, Poppler and Ghostscript arrive without one; pictures already have it (image-core.ts).
 * The PostScript is not changed. Anything that goes wrong leaves the plain EPS as it was: the preview is a help, not the result.
 */
export async function addEpsPreview(gs: Ghostscript, epsPath: string, workDir: string, timeLeftMs: number): Promise<boolean> {
  if (!gs.available || timeLeftMs < 2_000) return false;
  const work = path.join(workDir, 'eps-preview');
  try {
    const size = (await stat(epsPath)).size;
    if (size === 0 || size > MAX_EPS_BYTES) return false;
    const head = await readStart(epsPath, 64 * 1024);
    if (isDosEps(head)) return false;
    const box = epsBoundingBox(Buffer.from(head).toString('latin1'));
    await mkdir(work, { recursive: true });
    const tiff = path.join(work, 'preview.tif');
    const drawn = await gs.epsPreview(epsPath, tiff, { dpi: box ? epsPreviewDpi(box.width, box.height) : 72, timeoutMs: Math.min(MAX_PREVIEW_MS, timeLeftMs - 1_000), maxBytes: 64 * 1024 * 1024 });
    if (!drawn) return false;
    const wrapped = wrapDosEps(new Uint8Array(await readFile(epsPath)), new Uint8Array(await readFile(tiff)));
    const next = path.join(work, 'wrapped.eps');
    await writeFile(next, wrapped);
    await rename(next, epsPath);
    return true;
  } catch {
    return false;
  } finally {
    await rm(work, { recursive: true, force: true }).catch(() => undefined);
  }
}

async function readStart(file: string, bytes: number): Promise<Uint8Array> {
  const fh = await open(file, 'r');
  try {
    const buf = Buffer.alloc(bytes);
    const { bytesRead } = await fh.read(buf, 0, bytes, 0);
    return new Uint8Array(buf.subarray(0, bytesRead));
  } finally {
    await fh.close();
  }
}
