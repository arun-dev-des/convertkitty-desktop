import { gunzipSync } from 'node:zlib';
import { copyFile, mkdir, open, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  ConvertError,
  DEFAULT_DOCUMENT_DPI,
  DOCUMENT_FAMILY_LABEL,
  type DocumentMagicFamily,
  DOCUMENT_MAGIC_BYTES,
  MAX_DOCUMENT_PAGES,
  maxPicturePages,
  pagesCapNote,
  pagesPartNote,
  SERVER_MAX_PIXELS,
  applicableSettings,
  csvDelimiter,
  decodeText,
  sanitizeSvg,
  MAX_ANIMATION_SECONDS,
  type SafeSvg,
  svgPixelSize,
  documentMagicMismatch,
  pdbProblem,
  documentPair,
  getDocumentFormat,
  getImageOutput,
  jobPngLevel,
  outputName,
  parsePageRanges,
  parseImageSettings,
  textToHtml,
  textToPage,
  type ConvertStats,
  type ImageSettings,
  REAL_FORMAT_BYTES,
  SWF_NO_VIDEO,
  swfProblem,
  sniffDocumentMagic,
  misnamedAs,
  misnamedMessage,
} from '@converter/shared';
import type { Engines } from './engines/index.ts';
import { PAGE_PARALLEL } from './engines/document/tools.ts';
import { CALIBRE_INPUTS, routeOf, type Route } from './engines/document/plan.ts';
import { CDR_OUT_OF_MEMORY, CDR_UNREADABLE, cdrProblem } from './engines/document/cdr.ts';
import { compareWitness, largestPreview, measureWitness } from './witness.ts';
import type { SideMeasure } from './measure.ts';
import { AI_NO_PDF_CONTENT, AI_POSTSCRIPT, CDR_BLANK, CDR_OFF_PAGE, CDR_PREVIEW_MIN_SIDE, KEYNOTE_BLANK, cdrPreviewNote, isAiNoPdfNotice } from './engines/document/blank.ts';
import { LARGE_TEXT_BYTES, writeTextBook } from './engines/document/text-book.ts';
import { PRESPLIT_MIN_SOURCE_BYTES, SINGLE_FLOW_EBOOKS, presplitBook } from './engines/document/mobi-book.ts';

/** E-books made into a PDF through an EPUB, because calibre's PDF writer hangs on them read directly (ERR-0171). */
export const VIA_EPUB_TO_PDF = ['lit'];
import { comicToPdf } from './comic.ts';
import { readSwfContent } from './swf.ts';
import { refuseEmptyResults } from './empty-result.ts';
import { zipDirectory } from './zip-directory.ts';
import { runPicture } from './image-pipeline.ts';
import { convert as convertArchive, type ConvertInput, type ConvertResult } from './pipeline.ts';

/**
 * The most the files a tool makes in a job may weigh before the job is stopped. 4 GB: a 3 h 22 min lecture as FLAC is about 1.1 GB, and the
 * DjVu reader's page files for a 1,358-page book passed 1 GB (both refused at 1 GB, 2026-11-18).
 */
const SCRATCH_MAX_BYTES = 4 * 1024 * 1024 * 1024;
/** How long a DOC result may take to open again (ERR-0085); a normal one opens in a few seconds. */
const DOC_REOPEN_MS = 60_000;
/** Said when the DOC LibreOffice wrote does not open again. */
export const DOC_UNREADABLE =
  'Saved as .doc, this document did not open again correctly, so it was not given back: the old Word 97 format can\'t hold some of its layout (such as text frames inside tables). Choose DOCX or RTF instead, which keep it. Nothing was charged.';
/** A PDF with fewer visible characters than this per page, on average, is scanned pages: an e-book of it is made of the pages as pictures. */
const SCAN_CHARS_PER_PAGE = 10;
/** Scanned pages are drawn for an e-book at this resolution: sharp on a tablet, about 0.2 MB a page as JPEG. */
const SCAN_BOOK_DPI = 150;
/** E-books that can hold pictures; a scanned PDF becomes one of these as pages of pictures. */
const SCAN_BOOK_TARGETS = ['epub', 'azw3', 'mobi', 'oeb'];
/**
 * Said when a Keynote presentation has tables: LibreOffice's Keynote reader (libetonyek) loses most of what is in them, the labels, many
 * numbers and pictures in cells (a 213-slide cost sheet came out as empty grids, 2026-11-17). Everything else on the slides comes through.
 */
export const KEYNOTE_TABLES =
  'This presentation has tables, and their contents (labels, numbers, pictures in cells) are mostly lost in conversion: the rest of each slide comes through. To keep the tables, export from Keynote itself (File → Export To → PowerPoint or PDF), or free on iCloud.com (Keynote → More → Download a Copy).';
/** Said when MuPDF drew a PDF that Poppler could not (pdfToPictures). */
export const MUPDF_FALLBACK_NOTE = 'This PDF is damaged in a way the usual reader can’t get past, so a second reader drew its pages. Please check that they look right.';
/** A page drawn at more pixels than this is drawn at a lower resolution (a poster-size PDF at 150 dpi is hundreds of megapixels). */
const MAX_PAGE_PIXELS = 40_000_000;
/** calibre took about 2.5 minutes for a PDF of 3,150 pages, and failed for lack of memory on one of 39,883 (2026-10-29). */
export const MAX_EBOOK_PDF_PAGES = 4_000;
/** The most an SVG may weigh after it is unpacked: Inkscape needs about 100 times that in memory (an 11 MB drawing took 2.2 GB, a 47 MB one was killed at 4 GB). */
const MAX_SVG_BYTES = 20 * 1024 * 1024;
/** The most rows one sheet holds (Excel and Calc alike). */
const MAX_SHEET_ROWS = 1_048_576;
/** Pictures inlined into one HTML file, in all. */
const MAX_INLINE_BYTES = 60 * 1024 * 1024;
/** Comic books: calibre keeps their pages as they are (see Calibre.convert). */
const COMIC_INPUTS = ['cbz', 'cbr', 'cbc'];

const IMAGE_TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', svg: 'image/svg+xml', webp: 'image/webp', bmp: 'image/bmp' };

/** An SVG (or the gzip of one) as text, made safe: see svg-safety.ts. */
async function readSafeSvg(file: string, from: string): Promise<SafeSvg> {
  let bytes = new Uint8Array(await readFile(file));
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    try {
      bytes = new Uint8Array(gunzipSync(bytes, { maxOutputLength: MAX_SVG_BYTES }));
    } catch {
      throw new ConvertError(from === 'svgz' ? 'CORRUPT' : 'SUSPICIOUS_RATIO', 'The compressed SVG is damaged or expands too far.');
    }
  }
  if (bytes.length > MAX_SVG_BYTES) throw new ConvertError('TOO_LARGE', `The drawing is too complex to draw: SVG files over ${MAX_SVG_BYTES / 1024 / 1024} MB (unpacked) are not converted.`);
  return sanitizeSvg(decodeText(bytes).text);
}

/**
 * A document conversion on the server. What the route is (engines/document/plan.ts) says which tools run, in which order; every
 * tool works inside the job's folder and shares the conversion's one deadline. A result of several files (a picture for each page)
 * is packed into a ZIP.
 */
export async function convertDocument(
  engines: Engines,
  job: ConvertInput,
  { timeoutMs = 120_000 }: { timeoutMs?: number },
  stats: ConvertStats,
): Promise<Omit<ConvertResult, 'stats'>> {
  const pair = documentPair(job.from, job.to);
  const input = getDocumentFormat(job.from);
  const plan = routeOf(job.from, job.to);
  if (!pair || !input || !plan) throw new ConvertError('UNSUPPORTED_CONVERSION');
  const doc = engines.document;
  if (!doc.can(job.from, job.to)) throw new ConvertError('UNSUPPORTED_FORMAT', `This server can't convert ${input.label} files to ${job.to.toUpperCase()}.`);
  const settings: ImageSettings = applicableSettings(parseImageSettings(job.settings), pair.settings);

  const head = await readHead(job.inputPath);
  if (head.length === 0) throw new ConvertError('EMPTY_FILE');
  const mismatch = documentMagicMismatch(input, head);
  if (mismatch) {
    // A file whose bytes say clearly what it is (an EPUB named .pdf, ERR-0066) is told so, with what to do.
    const real = misnamedAs(job.from, await readHead(job.inputPath, REAL_FORMAT_BYTES));
    throw new ConvertError('FORMAT_MISMATCH', real ? misnamedMessage(job.from, real, job.to) : mismatchMessage(job.from, input.label, mismatch));
  }
  // A .pdb holds one of many kinds of Palm content; calibre reads only some (ERR-0040).
  const pdb = job.from === 'pdb' ? pdbProblem(head) : undefined;
  if (pdb) throw new ConvertError('FORMAT_MISMATCH', pdb);
  const swf = job.from === 'swf' ? swfProblem(head) : undefined;
  if (swf) throw new ConvertError('FORMAT_MISMATCH', swf);
  // Pictures make libcdr and Inkscape need about nine times their size in memory (ERR-0041).
  const cdr = job.from === 'cdr' ? await cdrProblem(job.inputPath) : undefined;
  if (cdr) throw new ConvertError('TOO_LARGE', cdr);

  // One deadline for the whole conversion, as for archives: the steps share it.
  const deadline = Date.now() + timeoutMs;
  const left = () => {
    const ms = deadline - Date.now();
    if (ms <= 0) throw new ConvertError('TIMEOUT');
    return ms;
  };
  const scratch = path.join(job.jobDir, 'x');
  const made = path.join(job.jobDir, 'x2');
  const tmp = path.join(job.jobDir, 'tmp');
  await Promise.all([scratch, made, tmp].map((d) => mkdir(d, { recursive: true })));

  const started = Date.now();
  const tried = (id: string, ok: boolean, code?: string) => stats.enginesTried.push({ id, ok, ...(code ? { code } : {}) });
  const step = async <T>(id: string, fn: () => Promise<T>): Promise<T> => {
    try {
      const result = await fn();
      tried(id, true);
      return result;
    } catch (err) {
      tried(id, false, err instanceof ConvertError ? err.code : 'ENGINE_FAILED');
      throw err;
    }
  };
  const limits = () => ({ timeoutMs: left(), maxBytes: SCRATCH_MAX_BYTES });
  const finalName = outputName(job.inputName, job.from, job.to);
  /** Set when a route's usual engine was passed over (see BIG_AI_BYTES). */
  let engine: string | null = null;
  const stem = finalName.slice(0, finalName.length - (path.extname(finalName) || '').length) || 'document';
  const warnings: string[] = [];
  const ranges = settings.pages ? parsePageRanges(settings.pages) : null;
  /** The long side of an A4 page drawn at 96 dots per inch. */
  const A4_LONG_SIDE_PX = 1123;

  const office = doc.image.libreoffice;
  const profile = path.join(tmp, 'lo-profile');
  /** The CSV input, read as UTF-8 with the delimiter its lines use (Calc is told how to read it, so a semicolon file is not one column). */
  let csvInput: Promise<{ file: string; filter: string }> | null = null;
  const csvSource = () =>
    (csvInput ??= (async () => {
      const { text } = decodeText(new Uint8Array(await readFile(job.inputPath)));
      const file = path.join(scratch, 'input.csv');
      await writeFile(file, text);
      // A sheet holds 1,048,576 rows; Calc leaves out the rest without a word, so say so.
      let rows = 1;
      for (let at = text.indexOf('\n'); at !== -1; at = text.indexOf('\n', at + 1)) rows++;
      if (rows > MAX_SHEET_ROWS) warnings.push(`The file has about ${rows.toLocaleString('en-US')} lines, and a sheet holds ${MAX_SHEET_ROWS.toLocaleString('en-US')} rows, so the rest is left out.`);
      // Separator, text delimiter ("), UTF-8, first line, automatic column types, language, no quoting of all text, detect numbers and dates.
      return { file, filter: `Text - txt - csv (StarCalc):${csvDelimiter(text).charCodeAt(0)},34,76,1,,0,false,true` };
    })());
  /** LibreOffice: opens `file` and saves it as `to` into a folder of its own; returns the document made. */
  const libreoffice = async (file: string, to: OfficeTarget, dir: string): Promise<string> => {
    await mkdir(dir, { recursive: true });
    const family = file === job.inputPath ? familyOfFormat(job.from) : familyOf(file);
    const pdfOptions: Record<string, { type: string; value: string }> = {};
    if (to === 'pdf' && settings.pages) pdfOptions.PageRange = { type: 'string', value: settings.pages };
    if (to === 'pdf' && settings.pdfA) pdfOptions.SelectPdfVersion = { type: 'long', value: '2' };
    const pdfFilter = `${family}_pdf_Export`;
    const spec = to === 'pdf' ? (Object.keys(pdfOptions).length ? `pdf:${pdfFilter}:${JSON.stringify(pdfOptions)}` : `pdf:${pdfFilter}`) : to === 'html' && family === 'calc' ? 'html:HTML (StarCalc)' : OFFICE_FILTER[to];
    const csv = file === job.inputPath && job.from === 'csv' ? await csvSource() : null;
    return step('libreoffice', () => office.convertTo(csv?.file ?? file, dir, spec, to, { profileDir: profile, ...(csv ? { inFilter: csv.filter } : {}), ...limits() }));
  };

  /** The input as UTF-8 text in the scratch folder, with the text and whether it was UTF-8. */
  const readText = async (name: string) => {
    const { text, utf8 } = decodeText(new Uint8Array(await readFile(job.inputPath)));
    const file = path.join(scratch, name);
    await writeFile(file, text);
    return { file, text, utf8 };
  };

  /** The pages of a PDF as PNG pictures, and then the output the picture engine makes from them. */
  const pdfToPictures = async (pdf: string, pagesFromPdf: boolean) => {
    const popplerDir = path.join(scratch, 'pages');
    await mkdir(popplerDir, { recursive: true });
    // A PDF Poppler can't read at all may still be read by MuPDF, a second reader with its own repair (2026-11-13): then MuPDF draws it.
    const mupdf = doc.image.versions.mupdf ? doc.image.mupdf : null;
    let byMupdf = false;
    // MuPDF "repairs" almost anything into a page: a cut-off fragment becomes an empty one. It stands in only when what it reads shows
    // something; otherwise the PDF is as damaged as Poppler said.
    const mupdfShowsSomething = async () => {
      const ink = await mupdf!.inkedPages(pdf, path.join(scratch, 'mupdf-check'), { timeoutMs: left(), maxBytes: SCRATCH_MAX_BYTES }).catch(() => null);
      return !!ink && ink.pages > 0 && ink.inked > 0;
    };
    const info = await step('poppler', () => doc.poppler.info(pdf, tmp, limits())).catch(async (err: unknown) => {
      if (!(err instanceof ConvertError && err.code === 'CORRUPT') || !mupdf) throw err;
      const pages = await mupdf.pageCount(pdf, { timeoutMs: left(), home: tmp });
      if (!pages || !(await mupdfShowsSomething())) throw err;
      byMupdf = true;
      return { pages, widthPt: 612, heightPt: 792, encrypted: false };
    });
    // A page range applies to the PDF itself only when the input is a PDF; for the other documents LibreOffice already made the PDF from those pages.
    const wanted = pagesFromPdf ? ranges : null;
    // How many pages one conversion draws: 500 as JPG or WebP, 300 as PNG or TIFF (maxPicturePages).
    const most = maxPicturePages(job.to);
    // A scanned PDF (every page one picture) gives its pictures as they are, unless a resolution was asked for.
    const scans = pagesFromPdf && settings.dpi === undefined && !byMupdf ? await step('poppler', () => doc.poppler.scans(pdf, popplerDir, { ranges: wanted, pages: info.pages, most, home: tmp, ...limits() })) : null;
    let drawn: Array<{ page: number; path: string }>;
    if (scans) {
      const sizes = [...new Set(scans.map((p) => `${p.width} × ${p.height}`))];
      warnings.push(`The pages are scans, so their pictures are taken out as they were scanned${sizes.length === 1 ? ` (${sizes[0]} pixels)` : ''}.`);
      drawn = scans;
    } else {
      let dpi = settings.dpi ?? DEFAULT_DOCUMENT_DPI;
      const pixels = ((info.widthPt / 72) * dpi) * ((info.heightPt / 72) * dpi);
      if (pixels > MAX_PAGE_PIXELS) {
        dpi = Math.max(20, Math.floor(dpi * Math.sqrt(MAX_PAGE_PIXELS / pixels)));
        warnings.push(`The pages are very large, so they are drawn at ${dpi} dots per inch.`);
      }
      const withMupdf = async () => {
        const dir = path.join(scratch, 'mupdf-pages');
        await mkdir(dir, { recursive: true });
        const pages = await step('mupdf', () => mupdf!.draw(pdf, dir, { dpi, timeoutMs: left(), maxBytes: SCRATCH_MAX_BYTES }));
        warnings.push(MUPDF_FALLBACK_NOTE);
        return pages.slice(0, most).map((p, i) => ({ page: i + 1, path: p }));
      };
      // Pages asked for (a range) need Poppler, which can draw only them; the second reader draws the document from its start.
      drawn = byMupdf && !wanted
        ? await withMupdf()
        : await step('poppler', () => doc.poppler.draw(pdf, popplerDir, { dpi, ranges: wanted, pages: info.pages, most, ...limits() })).catch((err: unknown) => {
            if (!(err instanceof ConvertError && err.code === 'CORRUPT') || !mupdf || wanted) throw err;
            return mupdfShowsSomething().then((ok) => (ok ? withMupdf() : Promise.reject(err)));
          });
    }
    // LibreOffice made the PDF from the pages asked for (in page order); the pictures are numbered by the pages they are in the document.
    if (!pagesFromPdf && ranges) {
      const numbers = [...new Set(ranges.flatMap(([a, b]) => Array.from({ length: Math.min(b - a + 1, most) }, (_, i) => a + i)))].sort((x, y) => x - y);
      if (numbers.length >= drawn.length) drawn.forEach((p, i) => (p.page = numbers[i]!));
    }
    if (!ranges && info.pages > most) warnings.push(pagesCapNote(info.pages, most));
    // A part of a long document (one range, as "Convert pages 501–1,000" asks for): which part, so the page can offer the next one.
    else if (wanted?.length === 1 && drawn.length) {
      const first = drawn[0]!.page;
      const last = drawn[drawn.length - 1]!.page;
      if (info.pages > last || first > 1) warnings.push(pagesPartNote(info.pages, first, last));
    }
    stats.entries = drawn.length;
    // One limit on squeezing PNGs for the whole conversion, by all its pages' pixels (jobPngLevel): 300 pages each squeezed hard took
    // most of the 10-minute limit (2026-11-13).
    const pixels = (await Promise.all(drawn.map((p) => pngPixels(p.path)))).reduce((n, x) => n + x, 0);
    const request = { from: 'png', to: job.to, inputName: `${stem}.png`, settings, maxPixels: SERVER_MAX_PIXELS, perPage: true, pngLevelCap: jobPngLevel(pixels) };
    // A long document whose pages each become their own file is converted in a few groups at once, one process each (one core each);
    // a format that holds every page in one file (PDF, TIFF) needs them all in one process.
    const ownFiles = !getImageOutput(job.to)?.multi || job.to === 'gif' || job.to === 'webp';
    const groups = ownFiles && drawn.length >= 8 && PAGE_PARALLEL > 1 ? chunk(drawn, PAGE_PARALLEL) : null;
    const width = String(Math.max(...drawn.map((p) => p.page))).length;
    if (groups) {
      const outcomes = await step('imagemagick-wasm', () =>
        Promise.all(
          groups.map(async (pages, i) => {
            const home = path.join(tmp, `pages-${i}`);
            const out = path.join(scratch, `pages-${i}`);
            await mkdir(home, { recursive: true });
            await mkdir(out, { recursive: true });
            const outcome = await runPicture({ ...request, sources: pages.map((p) => ({ path: p.path, format: 'png' as const })), outDir: out }, home, job.jobDir, left());
            const names = outcome.files.map((f) => f.name).sort();
            if (names.length !== pages.length) throw new ConvertError('ENGINE_FAILED', `${pages.length} pages were drawn, but ${names.length} pictures were made of them.`);
            // The files are numbered by the page they are, not by their place in the group.
            for (const [j, name] of names.entries()) await rename(path.join(out, name), path.join(made, `${stem}-${String(pages[j]!.page).padStart(width, '0')}${path.extname(name)}`));
            return outcome;
          }),
        ),
      );
      warnings.push(...new Set(outcomes.flatMap((o) => o.warnings).filter((w) => !/each one is saved as its own/.test(w))));
      stats.packMs = Math.max(...outcomes.map((o) => o.encodeMs));
      return drawn;
    }
    const outcome = await step('imagemagick-wasm', () =>
      runPicture({ ...request, sources: drawn.map((p) => ({ path: p.path, format: 'png' as const })), outDir: made }, tmp, job.jobDir, left()),
    );
    warnings.push(...outcome.warnings.filter((w) => !/each one is saved as its own/.test(w)));
    stats.packMs = outcome.encodeMs;
    // The files are numbered by the page they are, not by their place in the list.
    const names = outcome.files.map((f) => f.name).sort();
    if (names.length > 1 && names.length === drawn.length) {
      const ext = path.extname(names[0]!);
      const temp = names.map((name) => path.join(made, name));
      for (const [i, from] of temp.entries()) await rename(from, path.join(made, `${stem}-${String(drawn[i]!.page).padStart(width, '0')}${ext}.part`));
      for (const name of await readdir(made)) if (name.endsWith('.part')) await rename(path.join(made, name), path.join(made, name.slice(0, -5)));
    }
    return drawn;
  };

  // Pages of a check PDF that show anything; when it can't be told (no MuPDF, a drawing that fails), the conversion goes on as before.
  const inkedPages = (pdf: string, dir: string): Promise<number> =>
    doc.image.versions.mupdf ? step('mupdf', () => doc.image.mupdf.inkedPages(pdf, dir, limits())).then((r) => (r.pages ? r.inked : 1), () => 1) : Promise.resolve(1);

  const { route } = plan;
  // HWP 5 (Hangul 2002 and later) is an OLE file, and LibreOffice reads only HWP 3: pyhwp makes an ODT of it, and LibreOffice takes
  // it from there (ERR-0046).
  let officeIn = job.inputPath;
  if (job.from === 'hwp' && isOle(head)) {
    officeIn = path.join(scratch, 'hwp5', `${stem}.odt`);
    await mkdir(path.dirname(officeIn), { recursive: true });
    await step('pyhwp', () => doc.py.hwp5ToOdt(job.inputPath, officeIn, { home: tmp, ...limits() }));
  }
  // A Keynote presentation libetonyek can't read opens as one empty slide: a PDF of it is drawn first, and a blank one is refused (blank.ts).
  if (job.from === 'key') {
    const check = await libreoffice(officeIn, 'pdf', path.join(scratch, 'key-check'));
    if ((await inkedPages(check, path.join(scratch, 'key-check', 'pages'))) === 0) throw new ConvertError('UNSUPPORTED_FORMAT', KEYNOTE_BLANK);
    if ((await zipDirectory(job.inputPath))?.some((e) => e.name.startsWith('Index/Tables/'))) warnings.push(KEYNOTE_TABLES);
  }
  // Presentations to EMF, EPS, HTML, Markdown and text: LibreOffice makes a PDF of the slides, and the PDF is converted as any PDF is.
  const pdfFirst = route.startsWith('lo-pdf-');
  // An Illustrator file of the PDF kind is a PDF with Illustrator's own data beside it: it goes the way a PDF does, every artboard, the
  // fonts and pictures as they are. Inkscape lost them (2026-11-19: a 12-month calendar to EPS came out as January only, in a substitute
  // font, its photo as red noise; a 674 MB file ran it out of 6 GB, ERR-0073).
  const aiAsPdf = route === 'vector' && job.from === 'ai' && !isPostScriptAi(head) && ['pdf', 'eps', 'svg', 'ps'].includes(job.to) && (job.to !== 'pdf' || doc.image.ghostscript.available);
  // An Illustrator file saved without PDF content shows only Adobe's notice saying so: it is refused with what to do, not converted into a
  // picture of the notice (ERR-0114). Reading the first page's text takes a few milliseconds; a file it can't read goes on as before.
  if (job.from === 'ai' && !isPostScriptAi(head) && (route === 'vector' || route === 'vector-raster') && doc.versions.poppler) {
    await mkdir(scratch, { recursive: true });
    const text = await (async () => doc.poppler.pageText(job.inputPath, 1, path.join(scratch, 'ai-notice.txt'), { home: tmp, ...limits() }))().catch(() => '');
    tried('ai-pdf-content', !isAiNoPdfNotice(text));
    if (isAiNoPdfNotice(text)) throw new ConvertError('UNSUPPORTED_FORMAT', AI_NO_PDF_CONTENT);
  }
  const pdfRoute: Route | 'pdf-pdf' = aiAsPdf ? (job.to === 'eps' || job.to === 'svg' ? 'pdf-pages' : job.to === 'ps' ? 'pdf-ps' : 'pdf-pdf') : pdfFirst ? (`pdf-${route.slice('lo-pdf-'.length)}` as Route) : route;
  const pdfIn = pdfFirst ? await libreoffice(officeIn, 'pdf', path.join(scratch, 'lo')) : job.inputPath;
  if (route === 'lo') {
    const file = await libreoffice(officeIn, job.to as OfficeTarget, path.join(scratch, 'lo'));
    if (job.to === 'html') await inlineImages(file);
    if (job.to === 'doc') {
      // LibreOffice can write a .doc it cannot open again: a Word file with text frames inside tables gave one that hung LibreOffice for
      // minutes on every try (ERR-0085). Each DOC is opened once more, briefly; one that doesn't open is not given out as a result.
      const check = path.join(scratch, 'doc-check');
      await mkdir(check, { recursive: true });
      const reopened = await office.convertTo(file, check, OFFICE_FILTER.odt, 'odt', { profileDir: profile, timeoutMs: Math.min(left(), DOC_REOPEN_MS), maxBytes: SCRATCH_MAX_BYTES }).then(() => true, () => false);
      tried('doc-reopen', reopened);
      if (!reopened) throw new ConvertError('ENGINE_FAILED', DOC_UNREADABLE);
    }
    await rename(file, path.join(made, finalName));
  } else if (route === 'lo-csv') {
    // Every sheet is its own CSV file, named after the input and the sheet; a workbook with one sheet is one file, else a ZIP.
    const dir = path.join(scratch, 'lo');
    await mkdir(dir, { recursive: true });
    await step('libreoffice', () => office.convertTo(job.inputPath, dir, CSV_EXPORT, 'csv', { profileDir: profile, ...limits() }));
    const sheets = (await readdir(dir)).filter((n) => n.endsWith('.csv')).sort();
    if (sheets.length === 0) throw new ConvertError('CORRUPT', 'The file could not be opened.');
    if (sheets.length === 1) {
      await rename(path.join(dir, sheets[0]!), path.join(made, finalName));
    } else {
      const base = path.basename(job.inputPath, path.extname(job.inputPath));
      for (const name of sheets) await rename(path.join(dir, name), path.join(made, `${stem}${name.startsWith(`${base}-`) ? name.slice(base.length) : `-${name}`}`));
      stats.entries = sheets.length;
      warnings.push(`The workbook has ${sheets.length} sheets; each one is saved as its own CSV file, together in a ZIP.`);
    }
  } else if (route === 'lo-raster') {
    const pdf = await libreoffice(officeIn, 'pdf', path.join(scratch, 'lo'));
    await pdfToPictures(pdf, false);
  } else if (route === 'lo-xps') {
    const pdf = await libreoffice(officeIn, 'pdf', path.join(scratch, 'lo'));
    await step('ghostscript', () => doc.image.ghostscript.toXps(pdf, path.join(made, finalName), limits()));
  } else if (route === 'lo-md') {
    let source = job.inputPath;
    let reader = job.from;
    if (job.from !== 'docx' && job.from !== 'odt') {
      source = await libreoffice(officeIn, 'docx', path.join(scratch, 'lo'));
      reader = 'docx';
    }
    await step('pandoc', () => doc.pandoc.convert(source, path.join(made, finalName), reader, 'md', { title: stem, home: tmp, ...limits() }));
    warnings.push('Pictures in the document are not included in the Markdown.');
  } else if (route === 'pandoc' || route === 'pandoc-lo') {
    const { source, reader } = await pandocSource(job.from, readText);
    if (route === 'pandoc') {
      await step('pandoc', () => doc.pandoc.convert(source, path.join(made, finalName), reader, job.to, { title: stem, home: tmp, ...limits() }));
    } else {
      const docx = path.join(scratch, `${stem}.docx`);
      await step('pandoc', () => doc.pandoc.convert(source, docx, reader, 'docx', { title: stem, home: tmp, ...limits() }));
      const file = await libreoffice(docx, 'doc', path.join(scratch, 'lo'));
      await rename(file, path.join(made, finalName));
    }
  } else if (route === 'text-copy') {
    const { text } = await readText('source.txt');
    await writeFile(path.join(made, finalName), text.replace(/\r\n?/g, '\n'));
  } else if (route === 'web-pdf' || route === 'web-raster') {
    const page = await webPage(job.from, stem, readText, async (source, reader) => {
      const html = path.join(scratch, 'from-markup.html');
      await step('pandoc', () => doc.pandoc.convert(source, html, reader, 'html', { title: stem, home: tmp, ...limits() }));
      return html;
    });
    // WeasyPrint reads the page from a folder of its own, which holds nothing else.
    const web = path.join(scratch, 'web');
    await mkdir(web, { recursive: true });
    const pageFile = path.join(web, 'page.html');
    await rename(page, pageFile);
    const pdf = path.join(scratch, 'page.pdf');
    await step('weasyprint', () => doc.weasyprint.toPdf(pageFile, pdf, { home: tmp, ...limits() }));
    if (route === 'web-pdf') await rename(pdf, path.join(made, finalName));
    else await pdfToPictures(pdf, false);
  } else if (route === 'latex') {
    const { file } = await readText('document.tex');
    const outDir = path.join(scratch, 'tex');
    await mkdir(outDir, { recursive: true });
    const pdf = await step('pdftex', () => doc.latex.toPdf(file, outDir, { home: tmp, ...limits() }));
    await rename(pdf, path.join(made, finalName));
  } else if (route === 'comic-pdf') {
    await comicToPdf({ engines, job, scratch, tmp, output: path.join(made, finalName), left, step, warnings, stats });
  } else if (route === 'calibre') {
    let source = job.inputPath;
    if (input.group === 'ebook') {
      // calibre tells the format by the file's extension, so an e-book is read under the extension of its format, whatever it was uploaded as.
      let from = job.inputPath;
      let ext = input.extensions[0]!;
      if (job.from === 'cbr') {
        // Debian's calibre cannot read RAR (it has no unrardll). The archive converter, which is hardened against bombs and bad paths, repacks
        // the comic book as a ZIP, and calibre reads that as a CBZ.
        const sub = path.join(scratch, 'cbr');
        await mkdir(path.join(sub, 'input'), { recursive: true });
        const rar = path.join(sub, 'input', 'comic.rar');
        await copyFile(job.inputPath, rar);
        const zipped = await step('rar-to-zip', () => convertArchive(engines, { jobDir: sub, inputPath: rar, inputName: 'comic.rar', from: 'rar', to: 'zip' }, { timeoutMs: left() }));
        from = zipped.outputPath;
        ext = '.cbz';
      }
      source = path.join(scratch, `source${ext}`);
      await copyFile(from, source);
      if (job.to === 'epub' && SINGLE_FLOW_EBOOKS.includes(job.from) && (await stat(source)).size >= PRESPLIT_MIN_SOURCE_BYTES) {
        // A Mobipocket book is one long page, and calibre's split of it for EPUB ran out the time limit (ERR-0101): it is unpacked, cut into
        // small pages here, and calibre makes the EPUB from those (mobi-book.ts).
        const unpacked = path.join(scratch, 'unpacked.oeb');
        await step('calibre', () => doc.calibre.convert(source, unpacked, { home: tmp, ...limits() }));
        const opf = (await readdir(unpacked)).find((n) => n.endsWith('.opf'));
        const split = opf ? await presplitBook(path.join(unpacked, opf)).catch(() => null) : null;
        if (split) source = split;
      }
    } else if (!CALIBRE_INPUTS.includes(job.from)) source = await libreoffice(job.inputPath, 'docx', path.join(scratch, 'lo'));
    else if (job.from === 'txt' || job.from === 'html') {
      // calibre guesses the encoding of text; it is given UTF-8.
      const { file, text } = await readText(`${stem}.${job.from}`);
      source = file;
      // A long text goes as small pages: calibre's split of one huge page would run out the time limit (ERR-0055).
      if (job.from === 'txt' && Buffer.byteLength(text) > LARGE_TEXT_BYTES) source = await writeTextBook(text, path.join(scratch, 'book'), stem);
    }
    if (job.from === 'pdf') {
      // calibre reads the whole PDF into memory before it writes anything: a PDF of tens of thousands of pages runs out of memory
      // after minutes. Say so at once instead.
      const { pages } = await step('poppler', () => doc.poppler.info(job.inputPath, tmp, limits()));
      if (pages > MAX_EBOOK_PDF_PAGES) {
        throw new ConvertError('TOO_LARGE', `This PDF has ${pages.toLocaleString('en-US')} pages, and an e-book can be made from a PDF of up to ${MAX_EBOOK_PDF_PAGES.toLocaleString('en-US')} pages here. Split the PDF into smaller parts and convert each one.`);
      }
    }
    let comic = COMIC_INPUTS.includes(job.from);
    let scanned = false;
    if (job.from === 'pdf' && SCAN_BOOK_TARGETS.includes(job.to)) {
      // A scanned book has no text to flow, only pages: they are drawn by Poppler and made into a book of pictures, as a comic is. calibre takes
      // the pictures out of a PDF as they are stored, and black-and-white scans stored as stencil masks came out inverted, white text on
      // black, on every page (2026-11-19).
      const { pages } = await doc.poppler.info(job.inputPath, tmp, limits());
      const textFile = path.join(scratch, 'scan-check.txt');
      await step('poppler', () => doc.poppler.text(job.inputPath, textFile, { home: tmp, ...limits() }));
      const chars = (await readFile(textFile, 'utf8')).replace(/\s+/g, '').length;
      if (chars < pages * SCAN_CHARS_PER_PAGE) {
        const dir = path.join(scratch, 'scan-pages');
        await mkdir(dir, { recursive: true });
        const drawn = await step('poppler', () => doc.poppler.draw(job.inputPath, dir, { dpi: SCAN_BOOK_DPI, ranges: null, pages, jpeg: true, ...limits() }));
        const width = Math.max(4, String(drawn.length).length);
        const names: string[] = [];
        for (const [i, d] of drawn.entries()) {
          const name = `${String(i + 1).padStart(width, '0')}.jpg`;
          await rename(d.path, path.join(dir, name));
          names.push(name);
        }
        source = path.join(scratch, `${stem}.cbz`);
        await step('7z', () => engines.sevenzip.pack(dir, names, source, 'zip', path.join(tmp, 'unused-scan.tar'), { jobDir: job.jobDir, timeoutMs: left(), maxBytes: SCRATCH_MAX_BYTES }));
        comic = true;
        scanned = true;
      }
    }
    if (job.to === 'pdf' && VIA_EPUB_TO_PDF.includes(job.from) && !comic) {
      // calibre's PDF writer hung on a LIT book read straight from LIT (no PDF after 25 minutes), while the same book made into an EPUB
      // first became a PDF in 34 seconds (ERR-0171): the PDF is made from an EPUB.
      const epub = path.join(scratch, 'via.epub');
      await step('calibre', () => doc.calibre.convert(source, epub, { home: tmp, ...limits() }));
      source = epub;
    }
    if (job.to === 'oeb') {
      const folder = path.join(made, `${stem}.oeb`);
      await step('calibre', () => doc.calibre.convert(source, folder, { home: tmp, comic, ...limits() }));
    } else {
      await step('calibre', () => doc.calibre.convert(source, path.join(made, finalName), { home: tmp, comic, ...limits() }));
      if (['epub', 'azw3', 'mobi'].includes(job.to)) await doc.calibre.fixMetadata(path.join(made, finalName), stem, { home: tmp, timeoutMs: left() });
    }
    if (scanned) warnings.push('This PDF is scanned pages without text, so each page of the e-book is a picture of the page: the text can\'t be resized, searched or read aloud.');
    else if (job.from === 'pdf') warnings.push('PDF pages have no structure, so the e-book may break lines and paragraphs where the PDF did.');
  } else if (pdfRoute === 'pdf-pdf') {
    // Ghostscript rewrites the PDF part of an Illustrator file: every artboard, Illustrator's own data left out (aiAsPdf).
    await step('ghostscript', () => doc.image.ghostscript.toPdf(job.inputPath, path.join(made, finalName), { eps: false, ...limits() }));
    engine = engines.image.gs ?? 'ghostscript';
  } else if ((route === 'vector' && !aiAsPdf) || route === 'vector-raster') {
    let source = job.inputPath;
    let page = input.extensions[0]!;
    let svgSize: { width: number; height: number } | null = null;
    if (job.from === 'svg' || job.from === 'svgz') {
      // The drawing is made safe first: nothing in it may point at a file of the server (see svg-safety.ts).
      const safe = await readSafeSvg(job.inputPath, job.from);
      source = path.join(scratch, 'source.svg');
      page = '.svg';
      await writeFile(source, safe.text);
      if (safe.removed.length) warnings.push(`For safety these were left out of the drawing: ${safe.removed.join(', ')}.`);
      svgSize = svgPixelSize(safe.text);
    } else if (job.from === 'ai' && isPostScriptAi(head)) {
      // An Illustrator file that is PostScript, not PDF (Illustrator 8 and older, or saved without PDF compatibility): Inkscape reads only
      // the PDF kind, so Ghostscript draws it as a PDF first. Without Adobe's procedures inside, Ghostscript draws nothing (ERR-0067).
      if (!doc.image.ghostscript.available) throw new ConvertError('UNSUPPORTED_FORMAT', AI_POSTSCRIPT);
      source = path.join(scratch, 'source.pdf');
      page = '.pdf';
      await step('ghostscript', () => doc.image.ghostscript.rewrite(job.inputPath, source, { device: 'pdfwrite', eps: true, ...limits() })).catch((err: unknown) => {
        if (err instanceof ConvertError && err.code === 'CORRUPT') throw new ConvertError('UNSUPPORTED_FORMAT', AI_POSTSCRIPT);
        throw err;
      });
      if ((await inkedPages(source, path.join(scratch, 'ai-check'))) === 0) throw new ConvertError('UNSUPPORTED_FORMAT', AI_POSTSCRIPT);
    } else {
      source = path.join(scratch, `source${page}`);
      await copyFile(job.inputPath, source);
    }
    // A CorelDRAW file Inkscape can't read at all gets told what to try in CorelDRAW (ERR-0056); other drawings keep Inkscape's reason.
    const inkscape = <T>(fn: () => Promise<T>): Promise<T> =>
      step('inkscape', fn).catch((err: unknown) => {
        if (job.from === 'cdr' && err instanceof ConvertError && err.code === 'CORRUPT') throw new ConvertError('CORRUPT', CDR_UNREADABLE);
        if (job.from === 'cdr' && err instanceof ConvertError && err.code === 'OUT_OF_MEMORY') throw new ConvertError('OUT_OF_MEMORY', CDR_OUT_OF_MEMORY);
        throw err;
      });
    // A CorelDRAW drawing whose colours libcdr loses comes out blank: a PDF of it is drawn first, and a blank one is refused (blank.ts).
    // A page that is empty because the artwork lies beside it, on CorelDRAW's desktop, is not refused: the artwork itself is drawn
    // (ERR-0060: CorelDRAW's own page thumbnail of such a file is empty too).
    let area: 'page' | 'drawing' = 'page';
    let cdrPreview: Awaited<ReturnType<typeof largestPreview>> = null;
    let cdrLost = false;
    /** Whether the first page of a CorelDRAW check PDF has far less ink or colour than the file's own preview (witness.ts). */
    const cdrLostFills = async (pdf: string): Promise<boolean> => {
      if (!doc.image.versions.mupdf) return false;
      const witness = await measureWitness(engines, job.inputPath, 'cdr', path.join(scratch, 'cdr-witness'));
      if (!witness) return false;
      const sheets = await step('mupdf', () => doc.image.mupdf.measurePages(pdf, path.join(scratch, 'cdr-check-measure'), { ...limits(), lastPage: 1 })).catch(() => []);
      const first = sheets[0];
      if (!first) return false;
      const found = compareWitness(witness, { sheets: [{ w: first.widthPt, h: first.heightPt, ink: first.ink, colour: first.colour }] } as SideMeasure, null, 'cdr');
      return found.some((f) => f.code === 'witness-faint' || f.code === 'witness-colour');
    };
    if (job.from === 'cdr') {
      const check = path.join(scratch, 'cdr-check.pdf');
      await inkscape(() => doc.image.inkscape.render(source, check, 'pdf', { home: tmp, ...limits() }));
      if ((await inkedPages(check, path.join(scratch, 'cdr-check'))) === 0) {
        const whole = path.join(scratch, 'cdr-check-drawing.pdf');
        await inkscape(() => doc.image.inkscape.render(source, whole, 'pdf', { area: 'drawing', home: tmp, ...limits() }));
        if ((await inkedPages(whole, path.join(scratch, 'cdr-check-drawing'))) === 0) {
          // Nothing libcdr can draw. For a picture result, the largest preview CorelDRAW saved in the file stands in, when it is big
          // enough to be of use (400 pixels or more), with a note saying exactly what it is; otherwise the refusal says what to do.
          const preview = route === 'vector-raster' ? await largestPreview(job.inputPath, 'cdr', path.join(scratch, 'cdr-preview'), CDR_PREVIEW_MIN_SIDE) : null;
          if (!preview) throw new ConvertError('UNSUPPORTED_FORMAT', CDR_BLANK);
          cdrPreview = preview;
        } else {
          area = 'drawing';
          warnings.push(CDR_OFF_PAGE);
        }
      } else if (route === 'vector-raster' && (await cdrLostFills(check))) {
        // libcdr drew the shapes but dropped fills, placed pictures or colours the file's own preview shows (ERR-0120): for a picture
        // result that preview is the truer picture, when it is big enough. A PDF or SVG keeps the shapes and text, and is told (witness.ts).
        cdrPreview = await largestPreview(job.inputPath, 'cdr', path.join(scratch, 'cdr-preview'), CDR_PREVIEW_MIN_SIDE);
        if (cdrPreview) cdrLost = true;
      }
    }
    if (cdrPreview) {
      const outcome = await step('imagemagick-wasm', () =>
        runPicture({ from: cdrPreview!.png ? 'png' : 'bmp', to: job.to, inputName: `${stem}.png`, settings, maxPixels: SERVER_MAX_PIXELS, sources: [{ path: cdrPreview!.file }], outDir: made }, tmp, job.jobDir, left()),
      );
      warnings.push(cdrPreviewNote(cdrPreview.width, cdrPreview.height, cdrLost ? 'lost' : 'blank'), ...outcome.warnings);
      stats.packMs = outcome.encodeMs;
    } else if (route === 'vector') {
      const out = path.join(made, finalName);
      await inkscape(() => doc.image.inkscape.render(source, out, job.to as 'svg', { area, home: tmp, ...limits() })).catch(async (err: unknown) => {
        // Inkscape's PDF import crashed on an Illustrator file that Poppler, MuPDF and Ghostscript all read (ERR-0165): MuPDF draws the
        // page as an SVG, and Inkscape makes the result from that instead. Only after a failure, and only for PDF-based drawings.
        const pdfBased = job.from === 'ai' || job.from === 'pdf';
        if (!pdfBased || !(err instanceof ConvertError) || !['ENGINE_FAILED', 'CORRUPT'].includes(err.code) || !doc.image.versions.mupdf) throw err;
        const dir = path.join(scratch, 'mupdf-svg');
        await mkdir(dir, { recursive: true });
        const pages = await step('mupdf', () => doc.image.mupdf.convert(source, dir, 'svg', { timeoutMs: left(), maxBytes: SCRATCH_MAX_BYTES })).catch(() => [] as string[]);
        if (!pages[0]) throw err;
        if (job.to === 'svg') return rename(pages[0], out);
        await inkscape(() => doc.image.inkscape.render(pages[0]!, out, job.to as 'svg', { home: tmp, ...limits() }));
      });
    } else {
      // A drawing has no size in pixels: it is drawn at 96 dots per inch (or the dpi asked for), lowered when that would be a huge picture.
      let dpi = Math.min(settings.dpi ?? 96, 600);
      const size = svgSize ?? (await inkscape(() => doc.image.inkscape.size(source, { home: tmp, timeoutMs: left() })));
      // Artwork taken from beside an empty CorelDRAW page is often a small logo: it is drawn as large as the page would have been
      // (its long side as long as an A4 page's at 96 dpi), unless a resolution was asked for (ERR-0060: 103 × 35 pixels otherwise).
      if (area === 'drawing' && settings.dpi === undefined && size) {
        const longest = Math.max(size.width, size.height);
        if (longest < A4_LONG_SIDE_PX) dpi = Math.min(600, Math.round((96 * A4_LONG_SIDE_PX) / longest));
      }
      if (size) {
        const pixels = size.width * size.height * (dpi / 96) ** 2;
        if (pixels > MAX_PAGE_PIXELS) {
          // Down to as little as a tenth of a dot per inch: a drawing of 100,000 pixels on a side is drawn at 0.2 to fit in 40 million pixels.
          dpi = Math.max(0.1, Math.floor(dpi * Math.sqrt(MAX_PAGE_PIXELS / pixels) * 100) / 100);
          warnings.push(`The drawing is very large, so it is drawn at ${dpi} dots per inch.`);
        }
      }
      const png = path.join(scratch, 'drawing.png');
      await inkscape(() => doc.image.inkscape.render(source, png, 'png', { dpi, area, home: tmp, ...limits() }));
      const outcome = await step('imagemagick-wasm', () =>
        runPicture({ from: 'png', to: job.to, inputName: `${stem}.png`, settings, maxPixels: SERVER_MAX_PIXELS, sources: [{ path: png }], outDir: made }, tmp, job.jobDir, left()),
      );
      warnings.push(...outcome.warnings);
      stats.packMs = outcome.encodeMs;
    }
    if (job.from === 'vsd') warnings.push('Only the first page of the Visio file is converted.');
  } else if (route === 'font') {
    let source: string;
    if (job.from === 'svg') {
      // FontForge reads SVG fonts with an XML parser of its own, so the file is made safe first, as for Inkscape.
      const safe = await readSafeSvg(job.inputPath, 'svg');
      if (!/<font[\s>]/i.test(safe.text) || !/<glyph[\s>]/i.test(safe.text)) {
        throw new ConvertError('CORRUPT', 'This SVG is a drawing, not an SVG font (a file with <font> and <glyph> parts). Only SVG fonts can be converted to a font.');
      }
      source = path.join(scratch, 'source.svg');
      await writeFile(source, safe.text);
      // FontForge's own SVG fonts begin with a document type, so a file that came from a font converter is not worth a warning for that.
      const notable = safe.removed.filter((what) => what !== 'a document type declaration');
      if (notable.length) warnings.push(`For safety these were left out of the file: ${notable.join(', ')}.`);
    } else {
      // FontForge is told the format by the file's extension, so a font is read under the extension of its format, whatever it was uploaded as.
      source = path.join(scratch, `source${input.extensions[0]}`);
      await copyFile(job.inputPath, source);
    }
    await step('fontforge', () => doc.fontforge.convert(source, path.join(made, finalName), { home: tmp, ...limits() }));
    if (job.to === 'svg') warnings.push('The SVG is an SVG font (the letters as shapes in a <font>), not a drawing of text.');
  } else if (route === 'video') {
    const ffmpeg = doc.image.ffmpeg;
    // A real Flash file whose animation is drawn by Flash (no video stream inside) is not damaged: it is said what it is (ERR-0064).
    const swfNoVideo = (err: unknown) => {
      if (job.from === 'swf' && err instanceof ConvertError && err.code === 'CORRUPT') throw new ConvertError('UNSUPPORTED_FORMAT', SWF_NO_VIDEO);
      throw err;
    };
    // A Flash animation drawn from shapes has no video: said before ffmpeg, which may report a stream it then
    // cannot read (ERR-0173). A file whose tags can't be read (LZMA, damage) is left to ffmpeg as before.
    const swfHas = job.from === 'swf' ? await readSwfContent(job.inputPath).catch(() => null) : null;
    if (swfHas && !swfHas.video) throw new ConvertError('UNSUPPORTED_FORMAT', SWF_NO_VIDEO);
    const info = await step('ffprobe', () => ffmpeg.probe(job.inputPath, job.from, { home: tmp })).catch(swfNoVideo);
    if (info && !info.video) throw new ConvertError(job.from === 'swf' ? 'UNSUPPORTED_FORMAT' : 'CORRUPT', job.from === 'swf' ? SWF_NO_VIDEO : 'The file has no video in it (it may be audio only).');
    // What the server can do in the time it has is worked out first, so a long video is refused at once instead of after minutes of work and a timeout.
    // The rates are for two threads. When the machine is busy (other conversions running) a job gets less than that, so the time is scaled by the load.
    const threads = Math.max(1, Math.min(2, os.availableParallelism() - os.loadavg()[0]!));
    const copy = !!info && ffmpeg.canCopy(job.to, info);
    const base = info && !copy ? ffmpeg.estimateSeconds(job.to, info) : null;
    const estimate = base === null ? null : base * (2 / threads);
    const budget = (timeoutMs / 1000) * 0.8;
    if (info && estimate !== null && estimate > budget) {
      const minutes = (s: number) => (s >= 120 ? `${Math.round(s / 60)} minutes` : `${Math.round(s)} seconds`);
      const fits = Math.floor(((info.seconds ?? 0) * budget) / estimate);
      throw new ConvertError('TOO_LARGE', `This video is ${minutes(info.seconds ?? 0)} long and would take about ${minutes(estimate)} to convert to ${job.to.toUpperCase()}, more than the server allows (${minutes(timeoutMs / 1000)}). Videos of up to about ${minutes(fits)} like this one can be converted; cut it shorter or choose a smaller size first.`);
    }
    if (info && (info.width > 1920 || info.height > 1920)) warnings.push('The video is larger than 1080p, so it is made at most 1920 pixels wide.');
    if (job.to === 'gif' || job.to === 'webp') {
      if ((info?.seconds ?? 0) > MAX_ANIMATION_SECONDS) warnings.push(`Only the first ${MAX_ANIMATION_SECONDS} seconds are made into the ${job.to.toUpperCase()}, at 10 pictures a second and at most 480 pixels wide.`);
    } else if (info && !info.audio) warnings.push('The video has no sound.');
    await step('ffmpeg', () => ffmpeg.convertVideo(job.inputPath, job.from, path.join(made, finalName), job.to, { ...limits(), hasAudio: info?.audio ?? true, copy })).catch(swfNoVideo);
  } else if (route === 'audio') {
    await step('ffmpeg', () => doc.image.ffmpeg.transcode(job.inputPath, path.join(made, finalName), job.to, { ...limits(), from: job.from }));
  } else if (route === 'djvu') {
    await step('djvulibre', () => doc.djvu.toPdf(job.inputPath, path.join(made, finalName), { home: tmp, ...limits() }));
  } else if (route === 'pdf-raster') {
    await pdfToPictures(job.inputPath, true);
  } else if (pdfRoute === 'pdf-text') {
    await step('poppler', () => doc.poppler.text(pdfIn, path.join(made, finalName), { home: tmp, ...limits() }));
  } else if (pdfRoute === 'pdf-html') {
    const dir = path.join(scratch, 'html');
    await mkdir(dir, { recursive: true });
    const html = await step('poppler', () => doc.poppler.html(pdfIn, dir, limits()));
    await inlineImages(html);
    await rename(html, path.join(made, finalName));
  } else if (pdfRoute === 'pdf-ps') {
    await step('poppler', () => doc.poppler.ps(job.inputPath, path.join(made, finalName), { home: tmp, ...limits() }));
  } else if (pdfRoute === 'pdf-pages') {
    const info = await step('poppler', () => doc.poppler.info(pdfIn, tmp, limits()));
    const count = Math.min(info.pages, MAX_DOCUMENT_PAGES);
    if (info.pages > count) warnings.push(pagesCapNote(info.pages, MAX_DOCUMENT_PAGES));
    const format = job.to as 'eps' | 'svg';
    const width = String(count).length;
    for (let page = 1; page <= count; page++) {
      const name = count === 1 ? finalName : `${stem}-${String(page).padStart(width, '0')}.${format}`;
      await step('poppler', () => doc.poppler.page(pdfIn, path.join(made, name), format, page, { home: tmp, ...limits() }));
    }
    stats.entries = count;
    if (count > 1) warnings.push(`The document has ${count} pages; each one is saved as its own ${job.to.toUpperCase()}, together in a ZIP.`);
  } else if (pdfRoute === 'pdf-vector') {
    const clean = path.join(scratch, 'clean.pdf');
    await step('ghostscript', () => doc.image.ghostscript.rewrite(pdfIn, clean, { device: 'pdfwrite', eps: false, ...limits() }));
    const out = path.join(made, finalName);
    await step('inkscape', () => doc.image.inkscape.convert(clean, out, job.to as 'emf' | 'wmf', { textToPath: false, home: tmp, timeoutMs: left() })).catch(async (err: unknown) => {
      // Inkscape's PDF reader can crash on a PDF that other readers take (ERR-0106: 'Failed in PrintWmf::begin', an empty WMF). MuPDF draws the
      // first page as SVG, and Inkscape makes the EMF or WMF from that instead, without its PDF reader.
      if (!(err instanceof ConvertError) || err.code !== 'ENGINE_FAILED' || !doc.image.versions.mupdf) throw err;
      const dir = path.join(scratch, 'mupdf-svg');
      await mkdir(dir, { recursive: true });
      const pages = await step('mupdf', () => doc.image.mupdf.convert(clean, dir, 'svg', { timeoutMs: left(), maxBytes: SCRATCH_MAX_BYTES })).catch(() => [] as string[]);
      if (!pages[0]) throw err;
      await step('inkscape', () => doc.image.inkscape.convert(pages[0]!, out, job.to as 'emf' | 'wmf', { textToPath: false, home: tmp, timeoutMs: left() })).catch(() => {
        throw err;
      });
    });
    warnings.push('Only the first page is converted.');
  } else if (route === 'pdf-dxf') {
    const clean = path.join(scratch, 'clean.ps');
    await step('ghostscript', () => doc.image.ghostscript.rewrite(job.inputPath, clean, { device: 'ps2write', eps: false, ...limits() }));
    await step('pstoedit', () => doc.image.pstoedit.convert(clean, path.join(made, finalName), { home: tmp, timeoutMs: left() }));
    warnings.push('DXF holds lines and curves, not pictures: bitmaps in the PDF may be left out, and only the first page is converted.');
  } else if (route === 'pdf-docx') {
    const info = await step('poppler', () => doc.poppler.info(job.inputPath, tmp, limits()));
    const made_ = await step('pdf2docx', () => doc.py.pdfToDocx(job.inputPath, path.join(made, finalName), { home: tmp, pages: info.pages, ...limits() }));
    if (made_.tablesLeftOut) warnings.push(TABLES_LEFT_OUT);
  } else if (route === 'pdf-office') {
    const docx = path.join(scratch, `${stem}.docx`);
    const info = await step('poppler', () => doc.poppler.info(job.inputPath, tmp, limits()));
    const made_ = await step('pdf2docx', () => doc.py.pdfToDocx(job.inputPath, docx, { home: tmp, pages: info.pages, ...limits() }));
    if (made_.tablesLeftOut) warnings.push(TABLES_LEFT_OUT);
    const file = await libreoffice(docx, job.to as 'doc' | 'rtf', path.join(scratch, 'lo'));
    await rename(file, path.join(made, finalName));
  } else if (pdfRoute === 'pdf-md') {
    await step('pymupdf4llm', () => doc.py.pdfToMarkdown(pdfIn, path.join(made, finalName), { home: tmp, ...limits() }));
  } else if (route === 'pdf-xlsx' || route === 'pdf-xls') {
    const xlsx = route === 'pdf-xlsx' ? path.join(made, finalName) : path.join(scratch, `${stem}.xlsx`);
    const tables = await step('pymupdf', () => doc.py.pdfToXlsx(job.inputPath, xlsx, { home: tmp, ...limits() }));
    if (tables === 0) warnings.push('No tables were found in the PDF, so its text is saved instead, a line to a row.');
    if (route === 'pdf-xls') {
      const file = await libreoffice(xlsx, 'xls', path.join(scratch, 'lo'));
      await rename(file, path.join(made, finalName));
    }
  } else if (route === 'pdf-pptx' || route === 'pdf-ppt') {
    const info = await step('poppler', () => doc.poppler.info(job.inputPath, tmp, limits()));
    const dir = path.join(scratch, 'slides');
    await mkdir(dir, { recursive: true });
    // As JPEG, as PowerPoint itself stores pictures: about 14 times quicker to draw than PNG (tools.ts draw) and a smaller file.
    const drawn = await step('poppler', () => doc.poppler.draw(job.inputPath, dir, { dpi: 110, ranges: null, pages: info.pages, jpeg: true, ...limits() }));
    if (info.pages > MAX_DOCUMENT_PAGES) warnings.push(pagesCapNote(info.pages, MAX_DOCUMENT_PAGES, 'become slides'));
    const pptx = route === 'pdf-pptx' ? path.join(made, finalName) : path.join(scratch, `${stem}.pptx`);
    await step('python-pptx', () => doc.py.picturesToPptx(drawn.map((p) => p.path), pptx, { home: tmp, ...limits() }));
    stats.entries = drawn.length;
    if (route === 'pdf-ppt') {
      const file = await libreoffice(pptx, 'ppt', path.join(scratch, 'lo'));
      await rename(file, path.join(made, finalName));
    }
    warnings.push('Each page becomes a slide with the page as a picture, so the text on the slides is not editable.');
  } else {
    throw new ConvertError('UNSUPPORTED_CONVERSION');
  }

  stats.unpackedBytes = (await stat(job.inputPath)).size;
  stats.entries = stats.entries || 1;
  stats.extractMs = Date.now() - started - stats.packMs;

  const outDir = path.join(job.jobDir, 'out');
  await mkdir(outDir, { recursive: true });
  const names = (await readdir(made)).sort();
  if (names.length === 0) throw new ConvertError('ENGINE_FAILED');
  await refuseEmptyResults(made, names, job.to);
  if (aiAsPdf && !engine) engine = engines.document.versions.poppler ?? 'poppler';
  const label = engine ?? engineLabel(engines, route);
  if (names.length === 1 && !(await stat(path.join(made, names[0]!))).isDirectory()) {
    const only = names[0]!;
    const outputPath = path.join(outDir, only);
    await rename(path.join(made, only), outputPath);
    return { outputPath, outputName: only, engine: label, warnings };
  }
  if (job.asFolder) return { outputPath: made, outputName: stem, engine: label, warnings };
  // A picture or file for each page, or an e-book that is a folder: they come back together in a ZIP.
  const zipName = job.to === 'oeb' ? finalName : outputName(job.inputName, job.from, 'zip');
  const zipPath = path.join(outDir, zipName);
  const packing = Date.now();
  await engines.sevenzip.pack(made, names, zipPath, 'zip', path.join(tmp, 'unused.tar'), { jobDir: job.jobDir, timeoutMs: left(), maxBytes: SCRATCH_MAX_BYTES });
  stats.packMs += Date.now() - packing;
  return { outputPath: zipPath, outputName: zipName, engine: label, warnings };
}

const TABLES_LEFT_OUT = 'This PDF has pages so complex that finding their tables would take too long, so the text of the tables is in ordinary paragraphs.';

/** The LibreOffice modules: Writer for documents, Calc for spreadsheets, Impress for presentations. */
type OfficeFamily = 'writer' | 'calc' | 'impress';
type OfficeTarget = 'doc' | 'docx' | 'odt' | 'rtf' | 'html' | 'txt' | 'pdf' | 'xls' | 'xlsx' | 'ods' | 'ppt' | 'pptx' | 'odp';

/** Which module opens a format. */
function familyOfFormat(id: string): OfficeFamily {
  const group = getDocumentFormat(id)?.group;
  return group === 'spreadsheet' ? 'calc' : group === 'presentation' ? 'impress' : 'writer';
}
/** Which module opens a file made by an earlier step, by its name. */
const familyOf = (name: string): OfficeFamily => familyOfFormat(path.extname(name).slice(1));
/** An OLE compound file (HWP 5, and old Office files) starts with this signature. */
const isOle = (head: Uint8Array) => [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1].every((b, i) => head[i] === b);

/** LibreOffice's export filters for the formats it writes besides PDF. */
const OFFICE_FILTER: Record<Exclude<OfficeTarget, 'pdf'>, string> = {
  doc: 'doc:MS Word 97',
  docx: 'docx:MS Word 2007 XML',
  odt: 'odt:writer8',
  rtf: 'rtf:Rich Text Format',
  html: 'html:HTML (StarWriter)',
  txt: 'txt:Text (encoded):UTF8',
  xls: 'xls:MS Excel 97',
  xlsx: 'xlsx:Calc MS Excel 2007 XML',
  ods: 'ods:calc8',
  ppt: 'ppt:MS PowerPoint 97',
  pptx: 'pptx:Impress MS PowerPoint 2007 XML',
  odp: 'odp:impress8',
};

/** Calc saves every sheet as <name>-<sheet>.csv when the last token is -1: separator, text delimiter, UTF-8, first line, columns, language, quotes, shown values, formulas, spaces, sheets. */
const CSV_EXPORT = 'csv:Text - txt - csv (StarCalc):44,34,76,1,,0,false,true,false,false,false,-1';

/** What pandoc reads for a markup or text input: plain text is shown to it as paragraphs of HTML, so nothing in it is taken for Markdown. */
async function pandocSource(from: string, readText: (name: string) => Promise<{ file: string; text: string; utf8: boolean }>): Promise<{ source: string; reader: string }> {
  const { file, text } = await readText(`source.${from === 'txt' ? 'html' : from}`);
  if (from === 'txt') {
    await writeFile(file, textToHtml(text, 'document'));
    return { source: file, reader: 'html' };
  }
  return { source: file, reader: from };
}

/** The page WeasyPrint prints: the HTML itself, HTML made from Markdown or reStructuredText, or plain text laid out as it is. */
async function webPage(
  from: string,
  stem: string,
  readText: (name: string) => Promise<{ file: string; text: string; utf8: boolean }>,
  viaPandoc: (source: string, reader: string) => Promise<string>,
): Promise<string> {
  if (from === 'txt') {
    const { file, text } = await readText('page-source.html');
    await writeFile(file, textToPage(text, stem));
    return file;
  }
  const { file, text, utf8 } = await readText(`source.${from}`);
  if (from === 'html') {
    // The text was converted to UTF-8: a page that names another encoding must not undo that.
    if (!utf8 || /<meta[^>]+charset/i.test(text)) await writeFile(file, `<meta charset="utf-8">\n${text.replace(/<meta[^>]*charset[^>]*>/gi, '')}`);
    return file;
  }
  return viaPandoc(file, from);
}

/** Puts the pictures an HTML file uses into the file itself (data: URLs), and removes them from the folder, so the result is one file. */
async function inlineImages(htmlPath: string): Promise<void> {
  const dir = path.dirname(htmlPath);
  let html = await readFile(htmlPath, 'utf8');
  let total = 0;
  const used = new Set<string>();
  const replacements: Array<[string, string]> = [];
  for (const m of html.matchAll(/(<img\b[^>]*?\bsrc\s*=\s*)(["'])([^"']+)\2/gi)) {
    const name = decodeURIComponent(m[3]!);
    if (name.includes('/') || name.includes('\\') || name.startsWith('.')) continue;
    const type = IMAGE_TYPES[path.extname(name).slice(1).toLowerCase()];
    if (!type) continue;
    try {
      const data = await readFile(path.join(dir, name));
      total += data.length;
      if (total > MAX_INLINE_BYTES) break;
      replacements.push([m[0], `${m[1]}${m[2]}data:${type};base64,${data.toString('base64')}${m[2]}`]);
      used.add(name);
    } catch {
      // not a file we made: leave the reference as it is
    }
  }
  for (const [from, to] of replacements) html = html.split(from).join(to);
  await writeFile(htmlPath, html);
  for (const name of used) await rm(path.join(dir, name), { force: true });
}

function engineLabel(engines: Engines, route: Route): string {
  const d = engines.document;
  const v = d.versions;
  const lo = engines.image.versions.libreoffice;
  const magick = engines.image.magick ?? 'imagemagick';
  const labels: Record<Route, Array<string | null>> = {
    lo: [lo],
    'lo-raster': [lo, v.poppler, magick],
    'lo-xps': [lo, engines.image.gs],
    'lo-md': [lo, v.pandoc],
    pandoc: [v.pandoc],
    'text-copy': ['text'],
    'pandoc-lo': [v.pandoc, lo],
    'web-pdf': [v.pandoc, v.weasyprint],
    'web-raster': [v.pandoc, v.weasyprint, v.poppler, magick],
    latex: [v.latex],
    calibre: [v.calibre],
    'comic-pdf': [engines.image.versions.mupdf],
    djvu: [v.djvu],
    'pdf-raster': [v.poppler, magick],
    'pdf-text': [v.poppler],
    'pdf-html': [v.poppler],
    'pdf-ps': [v.poppler],
    'pdf-pages': [v.poppler],
    'pdf-vector': [engines.image.gs, engines.image.versions.inkscape],
    'pdf-dxf': [engines.image.gs, engines.image.versions.pstoedit],
    'pdf-docx': ['pdf2docx'],
    'pdf-office': ['pdf2docx', lo],
    'pdf-md': ['pymupdf4llm'],
    'pdf-xlsx': ['pymupdf'],
    'pdf-xls': ['pymupdf', lo],
    'pdf-pptx': [v.poppler, 'python-pptx'],
    'pdf-ppt': [v.poppler, 'python-pptx', lo],
    'lo-csv': [lo],
    'lo-pdf-vector': [lo, engines.image.gs, engines.image.versions.inkscape],
    'lo-pdf-pages': [lo, v.poppler],
    'lo-pdf-html': [lo, v.poppler],
    'lo-pdf-md': [lo, 'pymupdf4llm'],
    'lo-pdf-text': [lo, v.poppler],
    audio: [engines.image.versions.ffmpeg],
    video: [engines.image.versions.ffmpeg],
    font: [v.fontforge],
    vector: [engines.image.versions.inkscape],
    'vector-raster': [engines.image.versions.inkscape, engines.image.magick],
  };
  return [...new Set(labels[route].filter((x): x is string => !!x))].join(' + ') || 'documents';
}

async function readHead(file: string, bytes = DOCUMENT_MAGIC_BYTES): Promise<Uint8Array> {
  const fh = await open(file, 'r');
  try {
    const buf = Buffer.alloc(bytes);
    const { bytesRead } = await fh.read(buf, 0, buf.length, 0);
    return buf.subarray(0, bytesRead);
  } finally {
    await fh.close();
  }
}

/**
 * Why a file is refused, and what to do instead. Two cases come up often enough to explain: a file from a Video CD (CDI_IMAG.RTF is a
 * CD-i "real-time file", not Rich Text; the films are the .DAT files), and a .DAT file that is some program's data, not a Video CD track.
 */
export function mismatchMessage(from: string, label: string, found: DocumentMagicFamily | 'text'): string {
  if (found === 'cdxa' && from !== 'dat') {
    return `This isn't ${label === 'RTF' ? 'a document' : `${an(label)} file`}: it is a track from a Video CD or CD-i disc (CDI_IMAG.RTF, for one, is the disc's player program, with nothing in it to convert). The film on a Video CD is in its MPEGAV folder, AVSEQ01.DAT: convert that file to MP4 here.`;
  }
  if (from === 'dat') {
    return 'Only .DAT files from a Video CD can be converted here (AVSEQ01.DAT and the like, in the disc\'s MPEGAV folder). This .DAT file is something else: many programs keep their own data under that name. A winmail.dat or ATT00001.dat from an e-mail holds the mail\'s attachments: drop it on convertkitty.com/dat-converter and they come out, in your browser.';
  }
  return `This file looks like ${DOCUMENT_FAMILY_LABEL[found]} data, not ${label}.`;
}

/** An Illustrator file saved as PostScript (with or without a DOS EPS header), not as PDF. */
export function isPostScriptAi(head: Uint8Array): boolean {
  if (sniffDocumentMagic(head) === 'pdf') return false;
  const dosEps = head[0] === 0xc5 && head[1] === 0xd0 && head[2] === 0xd3 && head[3] === 0xc6;
  return dosEps || (head[0] === 0x25 && head[1] === 0x21); // "%!"
}

const an = (word: string) => (/^[AEFHILMNORSX][A-Z0-9]*$|^[aeiou]/.test(word) ? `an ${word}` : `a ${word}`);

/** A list cut into at most `parts` runs of about the same length, in order. */
export function chunk<T>(items: T[], parts: number): T[][] {
  const size = Math.ceil(items.length / Math.max(1, Math.min(parts, items.length)));
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** A PNG's width × height from its header (0 when it is no PNG), without reading the picture. */
export async function pngPixels(file: string): Promise<number> {
  const handle = await open(file, 'r');
  try {
    const head = Buffer.alloc(24);
    await handle.read(head, 0, 24, 0);
    if (head.readUInt32BE(12) !== 0x49484452) return 0; // IHDR
    return head.readUInt32BE(16) * head.readUInt32BE(20);
  } finally {
    await handle.close();
  }
}

