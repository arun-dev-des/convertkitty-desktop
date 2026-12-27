import { rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { QUALITY_NOTES, type QualityCode } from '@converter/shared';
import type { Engines } from './engines/index.ts';

/**
 * A look at a result after the conversion said it succeeded (packages/shared/src/quality.ts says why). MuPDF draws the result's first
 * pages small and in grey; a result where nothing shows is compared with the original the same way:
 *   - the original shows something, the result nothing: refused (EMPTY_RESULT), so the visitor isn't handed a blank file and isn't charged;
 *   - the original is blank too: nothing to say;
 *   - the original can't be drawn by MuPDF (a Word or CorelDRAW file...): the result is handed over with a note, and counted as suspect.
 * It must never break a conversion: anything that goes wrong here means "no opinion".
 */

/** What MuPDF draws: PDF, XPS, EPUB, CBZ, SVG and the common pictures. */
const DRAWABLE = new Set(['pdf', 'xps', 'epub', 'cbz', 'svg', 'png', 'jpg', 'jpeg', 'jfif', 'gif', 'bmp', 'tif', 'tiff']);
/** Pages looked at: a document whose first twenty pages are all blank is not worth a slower check. */
const PAGES = 20;
/** Results larger than this are not looked at (the check would cost more than it is worth). */
const MAX_BYTES = 300 * 1024 * 1024;

export interface ResultCheck {
  /** The result is certainly wrong: refuse it with this code. */
  refuse?: 'EMPTY_RESULT';
  quality: QualityCode[];
  warnings: string[];
}

const NONE: ResultCheck = { quality: [], warnings: [] };

export async function checkResult(engines: Engines, job: { jobDir: string; inputPath: string; from: string }, output: { outputPath: string; outputName: string }): Promise<ResultCheck> {
  const ext = path.extname(output.outputName).slice(1).toLowerCase();
  // CorelDRAW and Keynote are checked while they are converted (document-pipeline.ts, blank.ts).
  if (!engines.image?.versions?.mupdf || !DRAWABLE.has(ext) || job.from === 'cdr' || job.from === 'key') return NONE;
  const dir = path.join(job.jobDir, 'quality-check');
  const inked = (file: string, sub: string) =>
    engines.image.mupdf.inkedPages(file, path.join(dir, sub), { timeoutMs: 30_000, maxBytes: 64 * 1024 * 1024, lastPage: PAGES }).catch(() => null);
  try {
    if ((await stat(output.outputPath)).size > MAX_BYTES) return NONE;
    const result = await inked(output.outputPath, 'result');
    if (!result || result.pages === 0 || result.inked > 0) return NONE;
    if (DRAWABLE.has(job.from)) {
      const original = await inked(job.inputPath, 'original');
      if (original && original.pages > 0) return original.inked > 0 ? { refuse: 'EMPTY_RESULT', quality: [], warnings: [] } : NONE;
    }
    return { quality: ['blank'], warnings: [QUALITY_NOTES.blank] };
  } catch {
    return NONE;
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}
