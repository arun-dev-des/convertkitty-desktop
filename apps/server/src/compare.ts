import { MAX_DOCUMENT_PAGES, QUALITY_NOTES, maxPicturePages, type ImageSettings, type QualityCode } from '@converter/shared';
import type { JobMeasures, SideMeasure } from './measure.ts';

/**
 * The original and the result compared (docs/REVIEW.md, layer 2). A conversion can end "successfully" and still lose what the
 * original had: pages, ink, colour, size, text, entries, length. The measurements of both sides (measure.ts) make that visible
 * without anyone opening a file. Each difference is a finding with a level:
 *   - warn: the visitor is told, in plain words, with the result ("3 of the 12 pages came out empty"), and it is flagged;
 *   - flag: only recorded (analytics `quality`, the Kept files review), because it may be right.
 * Refusing is left to quality.ts (a result that is blank while the original is not); nothing here fails a conversion.
 */

export interface Finding {
  code: QualityCode;
  level: 'warn' | 'flag';
  /** What the visitor is told (warn only). */
  note?: string;
  /** What the dashboard shows. */
  detail: string;
}

/** Output formats that hold the pages of a document, so the page count should survive. */
const PAGE_HOLDERS = new Set(['pdf', 'xps', 'cbz', 'djvu', 'pptx', 'ppt', 'odp']);
/** Picture formats: a picture's size should survive unless a size was asked for. */
const PICTURES = new Set(['png', 'jpg', 'jpeg', 'jfif', 'gif', 'bmp', 'tif', 'tiff', 'webp', 'avif', 'heic', 'heif', 'ico', 'icns', 'tga', 'pnm', 'ppm', 'pgm', 'pbm', 'jxl', 'jp2', 'psd']);
/** Formats whose only content is text, so characters in and out can be compared. */
const TEXTS = new Set(['txt', 'md', 'csv', 'tsv', 'html', 'htm', 'xml', 'json', 'srt', 'vtt', 'tex', 'rst']);
/** Reflowable sources: the pages are laid out fresh by the conversion, so page-by-page ink is not comparable (ERR-0121). */
const REFLOWABLE = new Set(['epub', 'lit', 'prc', 'mobi', 'azw', 'azw3', 'fb2']);
const ARCHIVES = new Set(['zip', '7z', 'rar', 'tar', 'gz', 'tgz', 'bz2', 'xz', 'cab', 'iso', 'cbz', 'cbr', 'cb7', 'jar', 'apk']);

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const colourful = (s: SideMeasure) => (s.sheets?.length ? s.sheets.reduce((a, p) => a + (p.colour ?? 0), 0) / s.sheets.length : null);
const inked = (s: SideMeasure) => (s.sheets?.length ? s.sheets.reduce((a, p) => a + p.ink, 0) / s.sheets.length : null);

export function compareSides(
  m: JobMeasures,
  ctx: { from: string; to: string; settings?: ImageSettings; linksRemoved?: number; outputName?: string },
): Finding[] {
  const i = m.input;
  const o = m.output;
  if (!i || !o) return [];
  const out: Finding[] = [];
  const to = ctx.to.toLowerCase();
  const s = ctx.settings ?? {};
  const pagesAsked = typeof s.pages === 'string' && s.pages.trim() !== '';
  const reflows = REFLOWABLE.has(ctx.from.toLowerCase()) || REFLOWABLE.has(i.ext);
  const outIsZip = ctx.outputName?.toLowerCase().endsWith('.zip') ?? o.ext === 'zip';

  // ---- pages: a document's pages should all be there (unless some were asked for)
  if (!pagesAsked && i.pages !== undefined && i.pages > 1) {
    const got = PAGE_HOLDERS.has(to) || to === 'epub' ? o.pages : outIsZip && PICTURES.has(to) ? o.entries : undefined;
    if (got !== undefined && got < i.pages) {
      if ((got === MAX_DOCUMENT_PAGES || got === maxPicturePages(to)) && i.pages > got) {
        // The page cap (document-pipeline.ts says so with the result and tells how to get the rest): recorded, not said twice.
        out.push({ code: 'pages-missing', level: 'flag', detail: `${i.pages} pages, the first ${got} converted (the cap)` });
      } else if (to !== 'epub') {
        out.push({ code: 'pages-missing', level: 'warn', note: `The original has ${plural(i.pages, 'page')}, the result ${plural(got, 'page')}. If pages are missing, please tell us with “Result looks wrong?”.`, detail: `${i.pages} pages in, ${got} out` });
      }
    }
  }

  // ---- blank pages: a page that showed something and came out empty
  if (!reflows && i.sheets?.length && o.sheets?.length && (PAGE_HOLDERS.has(to) || PICTURES.has(to))) {
    const n = Math.min(i.sheets.length, o.sheets.length);
    let lost = 0;
    for (let k = 0; k < n; k++) if (i.sheets[k]!.ink > 0.002 && o.sheets[k]!.ink === 0) lost++;
    if (lost > 0 && lost < n) {
      out.push({ code: 'blank-pages', level: 'warn', note: `${lost} of the first ${n} pages came out empty although the original shows something there. Please tell us with “Result looks wrong?” if the result is missing parts.`, detail: `${lost} of the first ${n} pages blank, inked in the original` });
    } else if (lost > 0 && lost === n && n > 1) {
      out.push({ code: 'blank-pages', level: 'flag', detail: `all of the first ${n} pages blank, inked in the original` });
    }
  }

  // ---- colour: a colour original should not come out grey (unless the output can only be grey)
  const ci = colourful(i);
  const co = colourful(o);
  if (ci !== null && co !== null && !['pbm', 'pgm', 'xbm'].includes(to) && ci > 0.05 && co < ci * 0.1) {
    out.push({ code: 'colour-lost', level: 'warn', note: 'The result has lost the original’s colours (it is grey or black and white). Please tell us with “Result looks wrong?” if it should be in colour.', detail: `colour ${Math.round(ci * 100)}% in, ${Math.round(co * 100)}% out` });
  }

  // ---- size: a picture should keep its pixels unless a size or a size target was asked for
  const sizeAsked = s.width !== undefined || s.height !== undefined || s.targetBytes !== undefined || s.dpi !== undefined;
  if (!sizeAsked && i.pixels && o.pixels && PICTURES.has(to)) {
    const ratio = (o.pixels.width * o.pixels.height) / Math.max(1, i.pixels.width * i.pixels.height);
    if (ratio < 0.25) {
      out.push({ code: 'shrunk', level: 'warn', note: `The picture came out smaller than the original: ${o.pixels.width} × ${o.pixels.height} pixels instead of ${i.pixels.width} × ${i.pixels.height}. Set the size in Options if you need it larger.`, detail: `${i.pixels.width}×${i.pixels.height} in, ${o.pixels.width}×${o.pixels.height} out` });
    }
  }

  // ---- text: text in, text out
  if (TEXTS.has(i.ext) && TEXTS.has(o.ext) && i.chars !== undefined && o.chars !== undefined && i.chars > 200 && o.chars < i.chars * 0.5) {
    out.push({ code: 'text-short', level: 'warn', note: `The result holds much less text than the original (${o.chars.toLocaleString('en-US')} characters instead of ${i.chars.toLocaleString('en-US')}). Please tell us with “Result looks wrong?” if text is missing.`, detail: `${i.chars} characters in, ${o.chars} out` });
  }

  // ---- entries: an archive's files should all be there, except links and special files that were removed on purpose
  if (ARCHIVES.has(i.ext) && ARCHIVES.has(o.ext) && i.entries !== undefined && o.entries !== undefined) {
    const missing = i.entries - o.entries - (ctx.linksRemoved ?? 0);
    if (missing > 0 && i.entries > 1 && missing / i.entries > 0.05) {
      out.push({ code: 'entries-missing', level: 'warn', note: `The original holds ${plural(i.entries, 'file')}, the result ${plural(o.entries, 'file')}. Please tell us with “Result looks wrong?” if files are missing.`, detail: `${i.entries} entries in, ${o.entries} out` });
    }
  }

  // ---- length: sound and video keep their length
  if (i.seconds !== undefined && o.seconds !== undefined && Math.abs(o.seconds - i.seconds) > Math.max(1, i.seconds * 0.05)) {
    out.push({ code: 'length-differs', level: 'warn', note: `The result is ${o.seconds} seconds long, the original ${i.seconds}. Please tell us with “Result looks wrong?” if the end is missing.`, detail: `${i.seconds} s in, ${o.seconds} s out` });
  }

  // ---- ink: a page-for-page result with far less on its pages (text lost, pictures dropped); recorded for review
  const ii = inked(i);
  const io = inked(o);
  if (!reflows && ii !== null && io !== null && (PAGE_HOLDERS.has(to) || PICTURES.has(to)) && ii > 0.02 && io < ii * 0.3 && !out.some((f) => f.code === 'blank-pages' || f.code === 'colour-lost')) {
    out.push({ code: 'faint', level: 'flag', detail: `ink ${Math.round(ii * 1000) / 10}% in, ${Math.round(io * 1000) / 10}% out` });
  }

  // ---- a tiny result from a big original, when nothing above explains it and the result could not be measured otherwise (a page or
  // a picture that was measured speaks for itself: a mostly white page makes a tiny PNG)
  const measured = !!(o.sheets?.length || o.pixels || o.pages !== undefined || o.entries !== undefined || o.chars !== undefined || o.seconds !== undefined);
  if (!out.length && !measured && i.bytes > 200 * 1024 && o.bytes < i.bytes * 0.01 && !TEXTS.has(o.ext) && !(TEXTS.has(i.ext) === false && PICTURES.has(i.ext) && ['jpg', 'jpeg', 'webp', 'avif', 'heic'].includes(o.ext))) {
    out.push({ code: 'tiny', level: 'flag', detail: `${Math.round(i.bytes / 1024)} KB in, ${Math.round(o.bytes / 1024)} KB out` });
  }

  return out;
}

/** The notes the visitor sees for these findings (warn level only), in the order found. */
export const findingNotes = (findings: Finding[]): string[] => [...new Set(findings.filter((f) => f.level === 'warn').map((f) => f.note ?? QUALITY_NOTES[f.code]))];
