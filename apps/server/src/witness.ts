import { mkdir, open, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Engines } from './engines/index.ts';
import { bareEnv, fingerprintDistance } from './engines/image/tools.ts';
import { run } from './exec.ts';
import type { Finding } from './compare.ts';
import { pictureSize, type SideMeasure } from './measure.ts';
import { CDR_LOST_FILLS } from './engines/document/blank.ts';

/**
 * The file's own picture of itself, as a witness (docs/REVIEW.md, layer 3). Many formats carry a preview made by the program that
 * saved them: OpenDocument a thumbnail of the first page, Office files often one, Keynote, Pages and Numbers a preview, CorelDRAW X4
 * and later a page preview, EPS a TIFF. That picture shows what the file really looks like, made without the library that converted
 * it; when it has ink or colour and our result's first page has none, the library lost something (CorelDRAW drawings without their
 * colours or pictures, Keynote slides read as empty), and that shows even when we cannot draw the original ourselves.
 * The preview may be old (saved before a last edit), so a very different look is only recorded; ink or colour lost is told.
 */

export interface WitnessMeasure {
  /** Where the preview came from inside the file ("Thumbnails/thumbnail.png", "EPS TIFF preview"). */
  source: string;
  ink: number;
  colour: number;
  fp: string | null;
}

/** Inside a ZIP-based file: where its own preview is, best first (a page's preview before a smaller thumbnail). */
const ZIP_PREVIEWS: Array<[RegExp, string[]]> = [
  [/^(odt|ott|ods|ots|odp|otp|odg|otg|fodt|sxw|sxc|sxi|sxd)$/, ['Thumbnails/thumbnail.png']],
  [/^(docx|docm|dotx|dotm|xlsx|xlsm|xltx|pptx|pptm|ppsx|potx|vsdx)$/, ['docProps/thumbnail.jpeg', 'docProps/thumbnail.jpg', 'docProps/thumbnail.png']],
  [/^(key|pages|numbers)$/, ['preview.jpg', 'QuickLook/Thumbnail.jpg', 'preview-web.jpg', 'QuickLook/Preview.jpg']],
  [/^cdr$/, ['previews/page1.png', 'metadata/thumbnails/page1.bmp', 'previews/thumbnail.png', 'metadata/thumbnails/thumbnail.bmp']],
];
/** A preview bigger than this is not a preview. */
const MAX_PREVIEW_BYTES = 16 * 1024 * 1024;

/** An EPS with a binary (DOS) header carries a TIFF preview: where it is. */
export function epsTiffPreview(head: Buffer): { offset: number; length: number } | null {
  if (head.length < 30 || head.readUInt32LE(0) !== 0xc6d3d0c5) return null;
  const offset = head.readUInt32LE(20);
  const length = head.readUInt32LE(24);
  return offset > 0 && length > 0 && length <= MAX_PREVIEW_BYTES ? { offset, length } : null;
}

/** Takes the file's own preview out into `work`: its path and where it came from, or null when the file has none. */
export async function extractPreview(file: string, format: string, work: string, timeoutMs = 20_000): Promise<{ file: string; source: string } | null> {
  const ext = format.toLowerCase();
  await mkdir(work, { recursive: true });
  if (ext === 'eps' || ext === 'epsf' || ext === 'epsi') {
    const fh = await open(file, 'r');
    try {
      const head = Buffer.alloc(30);
      await fh.read(head, 0, 30, 0);
      const at = epsTiffPreview(head);
      if (!at) return null;
      const tiff = Buffer.alloc(at.length);
      const { bytesRead } = await fh.read(tiff, 0, at.length, at.offset);
      if (bytesRead !== at.length) return null;
      const out = path.join(work, 'witness.tif');
      await writeFile(out, tiff);
      return { file: out, source: 'EPS TIFF preview' };
    } finally {
      await fh.close();
    }
  }
  const candidates = ZIP_PREVIEWS.find(([re]) => re.test(ext))?.[1];
  if (!candidates) return null;
  const env = bareEnv(work);
  const { code, output } = await run('bsdtar', ['-tvf', file], { timeoutMs, env }).catch(() => ({ code: 1, output: [] as string[] }));
  if (code !== 0) return null;
  // "-rw-r--r--  0 0 0  1234 Nov  9 12:00 Thumbnails/thumbnail.png": the size, and the name at the end.
  const listed = new Map<string, number>();
  for (const line of output) {
    const m = /^\S+\s+\d+\s+\S+\s+\S+\s+(\d+)\s+\S+\s+\d+\s+\S+\s+(.+)$/.exec(line.trim());
    if (m) listed.set(m[2]!, Number(m[1]));
  }
  const entry = candidates.find((c) => listed.has(c) && listed.get(c)! > 0 && listed.get(c)! <= MAX_PREVIEW_BYTES);
  if (!entry) return null;
  const dir = path.join(work, 'witness');
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  await run('bsdtar', ['-xf', file, '-C', dir, entry], { timeoutMs, env, watch: { dir, maxBytes: MAX_PREVIEW_BYTES * 2 } }).catch(() => undefined);
  const out = path.join(dir, entry);
  // Only a plain file inside the folder (an entry name can't climb out: it was matched against fixed names).
  const st = await stat(out).catch(() => null);
  return st?.isFile() && st.size > 0 ? { file: out, source: entry } : null;
}

/**
 * The largest preview picture a file carries, when its long side is at least `minSide` pixels: a fallback when the file's reader draws
 * nothing (CorelDRAW, 2026-11-13). In the public CorelDRAW test set (275 files with previews), the per-page previews are all under 400
 * pixels, while the document thumbnail (previews/thumbnail.png, metadata/thumbnails/thumbnail.bmp) is 400 or more in 72.
 */
export async function largestPreview(file: string, format: string, work: string, minSide: number, timeoutMs = 20_000): Promise<{ file: string; source: string; width: number; height: number; png: boolean } | null> {
  const candidates = ZIP_PREVIEWS.find(([re]) => re.test(format.toLowerCase()))?.[1];
  if (!candidates) return null;
  let best: { file: string; source: string; width: number; height: number; png: boolean } | null = null;
  for (const entry of candidates) {
    const dir = path.join(work, `preview-${candidates.indexOf(entry)}`);
    await rm(dir, { recursive: true, force: true });
    await mkdir(dir, { recursive: true });
    await run('bsdtar', ['-xf', file, '-C', dir, entry], { timeoutMs, env: bareEnv(work), watch: { dir, maxBytes: MAX_PREVIEW_BYTES * 2 } }).catch(() => undefined);
    const out = path.join(dir, entry);
    const st = await stat(out).catch(() => null);
    if (!st?.isFile() || st.size === 0 || st.size > MAX_PREVIEW_BYTES) continue;
    const head = new Uint8Array((await readFile(out)).subarray(0, 64));
    const size = pictureSize(head);
    if (!size || (best && Math.max(size.width, size.height) <= Math.max(best.width, best.height))) continue;
    best = { file: out, source: entry, ...size, png: head[0] === 0x89 };
  }
  return best && Math.max(best.width, best.height) >= minSide ? best : null;
}

/** The witness measured: ink and colour of the picture, and its fingerprint. Null when there is none, or it can't be drawn. */
export async function measureWitness(engines: Engines, file: string, format: string, work: string): Promise<WitnessMeasure | null> {
  const mupdf = engines.image?.versions?.mupdf ? engines.image.mupdf : null;
  if (!mupdf) return null;
  try {
    const found = await extractPreview(file, format, work);
    if (!found) return null;
    const sheets = await mupdf.measurePages(found.file, path.join(work, 'witness-pages'), { timeoutMs: 20_000, maxBytes: 64 * 1024 * 1024, lastPage: 1 }).catch(() => []);
    const first = sheets[0];
    if (!first) return null;
    const fp = await mupdf.fingerprint(found.file, work, { timeoutMs: 20_000 }).catch(() => null);
    return { source: found.source, ink: Math.round(first.ink * 1000) / 1000, colour: Math.round(first.colour * 1000) / 1000, fp };
  } catch {
    return null;
  } finally {
    await rm(path.join(work, 'witness'), { recursive: true, force: true }).catch(() => undefined);
    await rm(path.join(work, 'witness-pages'), { recursive: true, force: true }).catch(() => undefined);
    await rm(path.join(work, 'witness.tif'), { force: true }).catch(() => undefined);
  }
}

/**
 * The result's first page against the file's own preview. `resultFp` is the result's fingerprint (its first page). Nothing is said
 * when the preview is blank (a CorelDRAW page whose artwork lies beside it, an empty first slide): only what it shows can be missed.
 */
export function compareWitness(w: WitnessMeasure | null, output: SideMeasure | null, resultFp: string | null, format = ''): Finding[] {
  const first = output?.sheets?.[0];
  // A CorelDRAW drawing is told what was lost and what to do in CorelDRAW (ERR-0120), once for both kinds of loss.
  const cdr = format.toLowerCase() === 'cdr';
  if (!w || !first) return [];
  const out: Finding[] = [];
  if (w.ink > 0.01 && first.ink === 0) {
    out.push({
      code: 'witness-blank',
      level: 'warn',
      note: 'The first page of the result is empty, but the file’s own preview shows something there. Please tell us with “Result looks wrong?”.',
      detail: `own preview (${w.source}) ink ${Math.round(w.ink * 100)}%, result's first page empty`,
    });
    return out;
  }
  // Most of the page's ink missing: a fill or a picture the library dropped (a CorelDRAW 16 text box kept its text, lost its fill:
  // 41% ink in the preview, 1% in the result). Text-only pages differ by little (thumbnails are darker by anti-aliasing), so only a
  // well-inked preview and a result with less than a fifth of its ink count.
  if (w.ink > 0.08 && first.ink < w.ink * 0.2) {
    out.push({
      code: 'witness-faint',
      level: 'warn',
      note: cdr ? CDR_LOST_FILLS : 'The result shows much less than the file’s own preview: parts may be missing. Please tell us with “Result looks wrong?”.',
      detail: `own preview (${w.source}) ink ${Math.round(w.ink * 100)}%, result ${Math.round(first.ink * 1000) / 10}%`,
    });
  }
  const colour = first.colour ?? 0;
  if (w.colour > 0.05 && first.ink > 0 && colour < w.colour * 0.1) {
    out.push({
      code: 'witness-colour',
      level: 'warn',
      note: cdr ? CDR_LOST_FILLS : 'The result has lost the colours the file’s own preview shows. Please tell us with “Result looks wrong?” if it should be in colour.',
      detail: `own preview (${w.source}) colour ${Math.round(w.colour * 100)}%, result ${Math.round(colour * 100)}%`,
    });
  }
  if (w.fp && resultFp && fingerprintDistance(w.fp, resultFp) > 28) {
    out.push({ code: 'witness-differs', level: 'flag', detail: `looks different from the file's own preview (${w.source}): ${fingerprintDistance(w.fp, resultFp)} of 64 bits` });
  }
  return out;
}

/** The result's first page fingerprint (null when it can't be drawn). */
export async function resultFingerprint(engines: Engines, outputPath: string, work: string): Promise<string | null> {
  const mupdf = engines.image?.versions?.mupdf ? engines.image.mupdf : null;
  if (!mupdf) return null;
  await mkdir(work, { recursive: true }).catch(() => undefined);
  return mupdf.fingerprint(outputPath, work, { timeoutMs: 20_000 }).catch(() => null);
}

