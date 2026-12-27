import { mkdir, open, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Engines } from './engines/index.ts';
import { bareEnv } from './engines/image/tools.ts';
import { run } from './exec.ts';

/**
 * Measurements of a conversion's original and result, for the dashboard's Kept files review (docs/REVIEW.md). Every website
 * conversion that runs on the server gets them, written next to its files as measures.json. They are numbers only (pages, page and
 * picture sizes, how much of each page is ink, entries, duration, characters) so that a person can see that a result is wrong
 * (a blank page, pages missing, a picture shrunk) without opening a visitor's file: the privacy policy allows opening a file only
 * when the conversion failed or the visitor reported a problem. The server takes them automatically, as part of converting,
 * like the blank-result check (quality.ts). Nothing here may fail a conversion: what can't be measured is left out.
 */

export const MEASURES_FILE = 'measures.json';

export interface SideMeasure {
  bytes: number;
  /** The file's extension. */
  ext: string;
  /** Documents MuPDF can draw: how many pages. */
  pages?: number;
  /** The page count is unknown (an e-book has none until it is laid out) and there are more than the pages measured. */
  morePages?: boolean;
  /** The first pages (at most MAX_PAGES): size in points, share of the page that is ink, share that is in colour (0 to 1). */
  sheets?: Array<{ w: number; h: number; ink: number; colour?: number }>;
  /** Pictures: their size in pixels, from the file's header. */
  pixels?: { width: number; height: number };
  /** Archives (and ZIPs of pages): how many entries. */
  entries?: number;
  /** Sound and video: seconds. */
  seconds?: number;
  /** Text: characters and lines. */
  chars?: number;
  lines?: number;
}

export interface JobMeasures {
  at: number;
  input: SideMeasure | null;
  output: SideMeasure | null;
  /** The notes the visitor was shown with the result, with anything in quotes (an entry's name) left out. */
  notes: string[];
  /** The automatic checks' flags (quality.ts). */
  quality: string[];
  /** What comparing the two sides found (compare.ts, witness.ts), for the review: level and a line for the dashboard. */
  findings?: Array<{ code: string; level: 'warn' | 'flag'; detail: string }>;
  /** The file's own preview, when it has one (witness.ts): where it came from, its ink and colour. */
  witness?: { source: string; ink: number; colour: number };
}

/** Pictures: measured for ink (is it blank?), described by their pixels, not as pages. */
const PICTURES = new Set(['png', 'jpg', 'jpeg', 'jfif', 'gif', 'bmp', 'tif', 'tiff', 'pnm', 'pbm', 'pgm', 'ppm', 'webp']);
const DRAWABLE = new Set(['pdf', 'xps', 'epub', 'cbz', 'fb2', 'svg', 'png', 'jpg', 'jpeg', 'jfif', 'gif', 'bmp', 'tif', 'tiff', 'pnm', 'pbm', 'pgm', 'ppm', 'webp']);
const ARCHIVES = new Set(['zip', '7z', 'rar', 'tar', 'gz', 'tgz', 'bz2', 'xz', 'cab', 'iso', 'cbz', 'cbr', 'cb7', 'jar', 'apk']);
const MEDIA = new Set(['mp4', 'webm', 'mov', 'mkv', 'avi', 'gif', 'mp3', 'wav', 'ogg', 'oga', 'flac', 'm4a', 'aac', 'opus', 'wma', 'wmv', '3gp', 'mpg', 'mpeg', 'ts', 'm4v']);
const TEXT = new Set(['txt', 'md', 'csv', 'tsv', 'html', 'htm', 'xml', 'json', 'srt', 'vtt', 'tex', 'rst']);
/** Presentations: their slide count is written in the file (PowerPoint's docProps/app.xml, OpenDocument's meta.xml). */
const PRESENTATIONS = new Set(['pptx', 'ppsx', 'potx', 'pptm', 'odp', 'otp']);

/**
 * The slides a presentation shows, from the counts its program wrote: PowerPoint's Slides less HiddenSlides (hidden slides are not
 * exported to PDF), OpenDocument's page-count. Word processors write a page count too, but it is their own layout's: LibreOffice's
 * differs, so documents are not counted this way. Null when the file doesn't say.
 */
export function slidesFromProperties(xml: string, ext: string): number | null {
  if (ext === 'odp' || ext === 'otp') {
    const m = /meta:page-count="(\d+)"/.exec(xml);
    return m ? Number(m[1]) : null;
  }
  const slides = /<(?:\w+:)?Slides>(\d+)</.exec(xml);
  if (!slides) return null;
  const hidden = Number(/<(?:\w+:)?HiddenSlides>(\d+)</.exec(xml)?.[1] ?? 0);
  const shown = Number(slides[1]) - hidden;
  return shown > 0 ? shown : null;
}

/** Pages measured at most, and the largest file measured. */
const MAX_PAGES = 20;
const MAX_BYTES = 300 * 1024 * 1024;

/** A picture's size from the first bytes of PNG, JPEG, GIF, BMP, WebP, or HEIC and AVIF (their 'ispe' box); null for anything else. */
export function pictureSize(head: Uint8Array): { width: number; height: number } | null {
  const b = Buffer.from(head.buffer, head.byteOffset, head.byteLength);
  if (b.length >= 24 && b.readUInt32BE(0) === 0x89504e47) return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  if (b.length >= 10 && b.toString('latin1', 0, 3) === 'GIF') return { width: b.readUInt16LE(6), height: b.readUInt16LE(8) };
  if (b.length >= 26 && b.toString('latin1', 0, 2) === 'BM') return { width: Math.abs(b.readInt32LE(18)), height: Math.abs(b.readInt32LE(22)) };
  if (b.length >= 30 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') {
    const kind = b.toString('latin1', 12, 16);
    if (kind === 'VP8 ') return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
    if (kind === 'VP8L') {
      const bits = b.readUInt32LE(21);
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
    if (kind === 'VP8X') return { width: (b.readUIntLE(24, 3) & 0xffffff) + 1, height: (b.readUIntLE(27, 3) & 0xffffff) + 1 };
  }
  // HEIC and AVIF: an ISO media file whose image properties hold an 'ispe' box (size, 'ispe', version and flags, width, height).
  // The largest one is the picture itself; smaller ones are its thumbnails.
  if (b.length >= 12 && b.toString('latin1', 4, 8) === 'ftyp') {
    let best: { width: number; height: number } | null = null;
    for (let i = b.indexOf('ispe', 0, 'latin1'); i >= 4 && i + 16 <= b.length; i = b.indexOf('ispe', i + 4, 'latin1')) {
      const width = b.readUInt32BE(i + 8);
      const height = b.readUInt32BE(i + 12);
      if (width > 0 && height > 0 && (!best || width * height > best.width * best.height)) best = { width, height };
    }
    return best;
  }
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) return null;
      const marker = b[i + 1]!;
      const len = b.readUInt16BE(i + 2);
      // Start-of-frame markers (not DHT 0xC4, JPG 0xC8, DAC 0xCC) carry the size.
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return { width: b.readUInt16BE(i + 7), height: b.readUInt16BE(i + 5) };
      i += 2 + len;
    }
  }
  return null;
}

/** What a result note says without names: quoted parts (an entry's name) are left out. */
export const scrubNote = (note: string) => note.replace(/"[^"]*"/g, '"…"').replace(/“[^”]*”/g, '“…”').slice(0, 300);

async function readHead(file: string, bytes: number): Promise<Uint8Array> {
  const fh = await open(file, 'r');
  try {
    const buf = Buffer.alloc(bytes);
    const { bytesRead } = await fh.read(buf, 0, bytes, 0);
    return buf.subarray(0, bytesRead);
  } finally {
    await fh.close();
  }
}

/** Measures one file; whatever can't be measured is left out. */
export async function measureFile(engines: Engines, file: string, ext: string, work: string, timeoutMs = 30_000): Promise<SideMeasure> {
  const st = await stat(file);
  const m: SideMeasure = { bytes: st.size, ext };
  if (st.size === 0 || st.size > MAX_BYTES) return m;
  await mkdir(work, { recursive: true });
  const env = bareEnv(work);
  const pixels = pictureSize(await readHead(file, 64 * 1024).catch(() => new Uint8Array()));
  if (pixels) m.pixels = pixels;
  const mupdf = engines.image?.versions?.mupdf ? engines.image.mupdf : null;
  const gs = engines.image?.ghostscript?.available ? engines.image.ghostscript : null;
  if (mupdf && (DRAWABLE.has(ext) || (ext === 'eps' && gs))) {
    const dir = path.join(work, 'measure');
    try {
      // An EPS is drawn by Ghostscript into a scratch PDF (cropped to its bounding box, as the conversion does), then measured as a PDF.
      let target = file;
      if (ext === 'eps') {
        target = path.join(work, 'eps-measure.pdf');
        await gs!.toPdf(file, target, { eps: true, timeoutMs, maxBytes: 64 * 1024 * 1024 }).catch(() => undefined);
        if (!(await stat(target).then((s) => s.size > 0, () => false))) return m;
      }
      const count = PICTURES.has(ext) ? null : await mupdf.pageCount(target, { timeoutMs, home: work }).catch(() => null);
      const sheets = await mupdf.measurePages(target, dir, { timeoutMs, maxBytes: 64 * 1024 * 1024, lastPage: MAX_PAGES }).catch(() => []);
      if (sheets.length) m.sheets = sheets.map((s) => ({ w: Math.round(s.widthPt), h: Math.round(s.heightPt), ink: Math.round(s.ink * 1000) / 1000, colour: Math.round(s.colour * 1000) / 1000 }));
      if (!PICTURES.has(ext)) {
        if (count) m.pages = count;
        else if (sheets.length >= MAX_PAGES) m.morePages = true; // an e-book: its pages exist only once laid out
        else if (sheets.length) m.pages = sheets.length;
      }
    } finally {
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
      if (ext === 'eps') await rm(path.join(work, 'eps-measure.pdf'), { force: true }).catch(() => undefined);
    }
  }
  // Before 2026-11-13 presentations had no page count, so "pages missing" could never be told for PPTX → PDF and the like.
  if (PRESENTATIONS.has(ext)) {
    const part = ext === 'odp' || ext === 'otp' ? 'meta.xml' : 'docProps/app.xml';
    const { output } = await run('bsdtar', ['-xOf', file, part], { timeoutMs, env }).catch(() => ({ output: [] as string[] }));
    const slides = slidesFromProperties(output.join('\n').slice(0, 256 * 1024), ext);
    if (slides) m.pages = slides;
  }
  if (ARCHIVES.has(ext)) {
    const { code, output } = await run('bsdtar', ['-tf', file], { timeoutMs, env }).catch(() => ({ code: 1, output: [] as string[] }));
    const names = output.filter((l) => l.trim() && !/^bsdtar:/.test(l));
    if (code === 0 || names.length) m.entries = names.length;
  }
  if (MEDIA.has(ext) && engines.image?.versions?.ffmpeg) {
    const { output } = await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { timeoutMs, env }).catch(() => ({ output: [] as string[] }));
    const seconds = Number(output.find((l) => /^[\d.]+$/.test(l.trim())));
    if (Number.isFinite(seconds) && seconds > 0) m.seconds = Math.round(seconds * 10) / 10;
  }
  if (TEXT.has(ext) && st.size <= 20 * 1024 * 1024) {
    const text = await readFile(file, 'utf8').catch(() => '');
    m.chars = text.length;
    m.lines = text ? text.split('\n').length : 0;
  }
  return m;
}

/**
 * Measures a finished conversion: the original and the result, so the two can be compared (compare.ts). Never throws: what can't
 * be measured is null, and the conversion goes on without it.
 */
export async function measureJob(engines: Engines, job: { jobDir: string; inputPath: string; from: string }, result: { outputPath: string; outputName: string }, now: () => number = Date.now): Promise<JobMeasures> {
  const work = path.join(job.jobDir, 'measure-work');
  try {
    const outExt = path.extname(result.outputName).slice(1).toLowerCase();
    const side = (file: string, ext: string) => measureFile(engines, file, ext, work).catch(() => null);
    return { at: now(), input: await side(job.inputPath, job.from), output: await side(result.outputPath, outExt), notes: [], quality: [] };
  } catch {
    return { at: now(), input: null, output: null, notes: [], quality: [] };
  } finally {
    await rm(work, { recursive: true, force: true }).catch(() => undefined);
  }
}

/** Writes measures.json into the job folder, with the notes the visitor saw (names left out), the flags and the findings. Never throws. */
export async function writeMeasures(jobDir: string, measures: JobMeasures, extra: { warnings: string[]; quality: string[]; findings?: JobMeasures['findings']; witness?: JobMeasures['witness'] }): Promise<void> {
  try {
    await writeFile(path.join(jobDir, MEASURES_FILE), JSON.stringify({ ...measures, notes: extra.warnings.map(scrubNote), quality: extra.quality, ...(extra.findings?.length ? { findings: extra.findings } : {}), ...(extra.witness ? { witness: extra.witness } : {}) }));
  } catch {
    // a measurement is a nicety: a full disk or a vanished folder must not touch the conversion
  }
}

/** The result against the original as numbers (ConvertStats.ratios): ink and colour kept, pages on each side; what can't be told is left out. */
export function ratiosOf(m: JobMeasures): { ink?: number; colour?: number; pagesIn?: number; pagesOut?: number } {
  const out: { ink?: number; colour?: number; pagesIn?: number; pagesOut?: number } = {};
  const avg = (s: SideMeasure | null, k: 'ink' | 'colour') => (s?.sheets?.length ? s.sheets.reduce((a, p) => a + (p[k] ?? 0), 0) / s.sheets.length : null);
  const ii = avg(m.input, 'ink');
  const io = avg(m.output, 'ink');
  if (ii !== null && io !== null && ii > 0.002) out.ink = Math.round((io / ii) * 1000) / 1000;
  const ci = avg(m.input, 'colour');
  const co = avg(m.output, 'colour');
  if (ci !== null && co !== null && ci > 0.01) out.colour = Math.round((co / ci) * 1000) / 1000;
  if (m.input?.pages !== undefined) out.pagesIn = m.input.pages;
  if (m.output?.pages !== undefined) out.pagesOut = m.output.pages;
  return out;
}

/** One line about a side, for an error record: "pdf 3 pages (2 blank), ink 12%, 210×297 mm, 1.2 MB". */
export function describeSide(m: SideMeasure | null): string {
  if (!m) return '?';
  const parts: string[] = [m.ext];
  if (m.pages !== undefined) parts.push(`${m.pages} page${m.pages === 1 ? '' : 's'}`);
  if (m.morePages) parts.push(`more than ${m.sheets?.length ?? 0} pages`);
  if (m.sheets?.length) {
    const blank = m.sheets.filter((s) => s.ink === 0).length;
    if (blank) parts.push(m.pixels ? 'blank' : `${blank} of the first ${m.sheets.length} blank`);
    parts.push(`ink ${Math.round((m.sheets.reduce((a, s) => a + s.ink, 0) / m.sheets.length) * 100)}%`);
    if (!m.pixels) parts.push(`${Math.round(m.sheets[0]!.w / 2.835)}×${Math.round(m.sheets[0]!.h / 2.835)} mm`);
  }
  if (m.pixels) parts.push(`${m.pixels.width}×${m.pixels.height} px`);
  if (m.entries !== undefined) parts.push(`${m.entries} entries`);
  if (m.seconds !== undefined) parts.push(`${m.seconds} s`);
  if (m.chars !== undefined) parts.push(`${m.chars} characters`);
  parts.push(`${Math.round(m.bytes / 1024)} KB`);
  return parts.join(', ');
}

export const describeMeasures = (m: JobMeasures | null): string | null =>
  m ? `in: ${describeSide(m.input)} → out: ${describeSide(m.output)}${m.quality.length ? ` [${m.quality.join(', ')}]` : ''}` : null;
