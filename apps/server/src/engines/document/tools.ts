import { readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ConvertError, MAX_DOCUMENT_PAGES } from '@converter/shared';
import { run, which } from '../../exec.ts';
import { bareEnv, files, firstLine } from '../image/tools.ts';

/**
 * The command line tools the document converter uses besides LibreOffice: pandoc (text and markup), poppler (PDF pages, text,
 * HTML, PostScript, SVG), DjVuLibre, WeasyPrint (HTML to PDF), pdfTeX, calibre (e-books) and a few Python programs (PDF to Word,
 * Markdown, Excel and PowerPoint). Each runs as a process of its own, with a time limit and a watched folder, in a bare environment
 * (a home folder inside the job, no tokens), and in the worker container, which has no network. None of them is given a path
 * outside the job.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const PY = process.env.CONVERTER_PY_DIR ?? path.join(here, 'py');
const STRIP_IMAGES = process.env.CONVERTER_PY_DIR ? path.join(process.env.CONVERTER_PY_DIR, 'strip-images.lua') : path.join(here, 'strip-images.lua');

interface Limits {
  timeoutMs: number;
  maxBytes: number;
}

const tail = (lines: string[], n = 2) => lines.slice(-n).join(' ').replace(/\s+/g, ' ').slice(0, 200);

/** A tool step that must leave a file: its absence is the failure, with what the tool said. */
async function mustMake(file: string, what: string, code: number, lines: string[], failure: 'CORRUPT' | 'ENGINE_FAILED' = 'ENGINE_FAILED'): Promise<void> {
  const size = await stat(file).then((s) => s.size, () => 0);
  if (size === 0) throw new ConvertError(failure, `${what}${code !== 0 && lines.length ? `: ${tail(lines)}` : '.'}`);
}

// ---- pandoc: text and markup ------------------------------------------------------------------------------------------------

/** What pandoc reads and writes, by our format ids. */
const PANDOC_READ: Record<string, string> = { html: 'html', md: 'markdown-smart', rst: 'rst', tex: 'latex', docx: 'docx', odt: 'odt', rtf: 'rtf' };
const PANDOC_WRITE: Record<string, string[]> = {
  docx: ['-t', 'docx'],
  odt: ['-t', 'odt'],
  rtf: ['-t', 'rtf', '-s'],
  html: ['-t', 'html5', '-s'],
  md: ['-t', 'gfm', '--wrap=none'],
  rst: ['-t', 'rst'],
  tex: ['-t', 'latex', '-s'],
  txt: ['-t', 'plain', '--wrap=none'],
};
export const pandocReads = (id: string) => id in PANDOC_READ;
export const pandocWrites = (id: string) => id in PANDOC_WRITE;

export class Pandoc {
  private bin: string | null = null;

  async detect(): Promise<string | null> {
    this.bin = process.env.PANDOC_PATH || (await which('pandoc'));
    if (!this.bin) return null;
    const line = await firstLine(this.bin, ['--version'], /^pandoc/i);
    if (!line) return (this.bin = null);
    return `pandoc ${/(\d+\.\d+(?:\.\d+)*)/.exec(line)?.[1] ?? ''}`.trim();
  }

  /**
   * Converts one file. `--sandbox` makes pandoc read nothing but the file it is given (no includes, no pictures, no network). Debian's
   * pandoc can't write DOCX or ODT in a sandbox (it reads its own template files at that point), so those are made in two steps: the reader
   * runs sandboxed and writes the document's structure as JSON, and a second run writes the file from that, with a filter that replaces
   * every picture by its description, so the writer has nothing to fetch.
   */
  async convert(input: string, output: string, from: string, to: string, opts: { title: string; home: string } & Limits): Promise<void> {
    const reader = PANDOC_READ[from];
    const writer = PANDOC_WRITE[to];
    if (!reader || !writer) throw new ConvertError('UNSUPPORTED_CONVERSION');
    const dir = path.dirname(output);
    const common = { cwd: dir, timeoutMs: opts.timeoutMs, watch: { dir, maxBytes: opts.maxBytes }, env: bareEnv(opts.home) };
    if (to === 'docx' || to === 'odt') {
      const ast = path.join(opts.home, `${path.basename(output)}.json`);
      const first = await run(this.bin!, ['--sandbox', '-f', reader, '-t', 'json', '-o', ast, input], common);
      await mustMake(ast, 'pandoc could not read the file', first.code, first.output, 'CORRUPT');
      const { code, output: lines } = await run(this.bin!, ['-f', 'json', ...writer, `--lua-filter=${STRIP_IMAGES}`, '-o', output, ast], { ...common, timeoutMs: opts.timeoutMs });
      await mustMake(output, 'pandoc could not write the file', code, lines);
      return;
    }
    const args = ['--sandbox', '-f', reader, ...writer, '--metadata', `pagetitle=${opts.title}`, '-o', output, input];
    const { code, output: lines } = await run(this.bin!, args, common);
    await mustMake(output, 'pandoc could not convert the file', code, lines, 'CORRUPT');
  }
}

// ---- poppler: PDF ------------------------------------------------------------------------------------------------------------

/** The pages to work on: the ranges asked for (every page when none), at most `most` pages in all (MAX_DOCUMENT_PAGES), in the order given. */
function pageRanges(asked: Array<[number, number]> | null, pages: number, most = MAX_DOCUMENT_PAGES): Array<[number, number]> {
  let budget = most;
  const ranges: Array<[number, number]> = [];
  for (const [a, b] of asked ?? [[1, pages]]) {
    const last = Math.min(b, pages, a + budget - 1);
    if (a > last) continue;
    ranges.push([a, last]);
    budget -= last - a + 1;
    if (budget <= 0) break;
  }
  if (ranges.length === 0) throw new ConvertError('EMPTY_ARCHIVE', `The document has ${pages} page${pages === 1 ? '' : 's'}, so none of the pages you asked for exist.`);
  return ranges;
}

/** Whole minutes, rounded up, for messages. */
const minutes = (ms: number) => {
  const m = Math.max(1, Math.ceil(ms / 60_000));
  return `${m} minute${m === 1 ? '' : 's'}`;
};

/**
 * How many pdftoppm (or picture) processes one long document uses at once: each draws on one core, and the worker has a few
 * (WORKER_CPUS). PAGE_PARALLEL=1 draws as before, one page after another.
 */
export const PAGE_PARALLEL = Math.max(1, Math.min(Number(process.env.PAGE_PARALLEL) || 3, availableParallelism()));

/**
 * Page ranges cut into at most `parts` groups of about the same number of pages, each group a list of ranges in page order; a group
 * is drawn by one process, the groups at once.
 */
export function splitRanges(ranges: Array<[number, number]>, parts: number): Array<Array<[number, number]>> {
  const pages = ranges.flatMap(([a, b]) => Array.from({ length: b - a + 1 }, (_, i) => a + i));
  if (pages.length === 0) return [];
  const size = Math.ceil(pages.length / Math.max(1, Math.min(parts, pages.length)));
  const groups: Array<Array<[number, number]>> = [];
  for (let i = 0; i < pages.length; i += size) {
    const group: Array<[number, number]> = [];
    for (const page of pages.slice(i, i + size)) {
      const last = group[group.length - 1];
      if (last && last[1] === page - 1) last[1] = page;
      else group.push([page, page]);
    }
    groups.push(group);
  }
  return groups;
}

export class Poppler {
  private dir: string | null = null;
  /** pdfimages, which takes the pictures out of a PDF as they are; optional (scans are drawn like other pages without it). */
  private hasImages = false;
  version: string | null = null;
  private bin(name: string) {
    return path.join(this.dir!, name);
  }

  async detect(): Promise<string | null> {
    const found = process.env.PDFTOPPM_PATH || (await which('pdftoppm'));
    if (!found) return null;
    this.dir = path.dirname(found);
    for (const tool of ['pdftoppm', 'pdftotext', 'pdftohtml', 'pdftops', 'pdftocairo', 'pdfinfo']) {
      if (!(await which(tool))) return (this.dir = null);
    }
    const line = await firstLine(this.bin('pdftoppm'), ['-v'], /version/i);
    if (!line) return (this.dir = null);
    this.hasImages = !!(await which('pdfimages'));
    return (this.version = `poppler ${/(\d+\.\d+(?:\.\d+)?)/.exec(line)?.[1] ?? ''}`.trim());
  }

  /** The number of pages, and the largest page in points (a point is 1/72 inch). Throws CORRUPT for a file that is no PDF. */
  async info(input: string, home: string, opts: Limits): Promise<{ pages: number; widthPt: number; heightPt: number; encrypted: boolean }> {
    const { code, output } = await run(this.bin('pdfinfo'), ['-f', '1', '-l', String(MAX_DOCUMENT_PAGES), input], { cwd: home, timeoutMs: opts.timeoutMs, env: bareEnv(home) });
    const text = output.join('\n');
    if (/Incorrect password|Command Line Error: Incorrect password/i.test(text)) throw new ConvertError('ENCRYPTED', 'The PDF is protected by a password.');
    const pages = Number(/^Pages:\s+(\d+)/m.exec(text)?.[1]);
    if (code !== 0 || !Number.isFinite(pages) || pages < 1) throw new ConvertError('CORRUPT', `The PDF could not be read${output.length ? `: ${tail(output)}` : '.'}`);
    let widthPt = 0;
    let heightPt = 0;
    for (const m of text.matchAll(/^Page\s+\d+ size:\s+([\d.]+) x ([\d.]+) pts/gm)) {
      widthPt = Math.max(widthPt, Number(m[1]));
      heightPt = Math.max(heightPt, Number(m[2]));
    }
    if (!widthPt) {
      const one = /^Page size:\s+([\d.]+) x ([\d.]+) pts/m.exec(text);
      widthPt = Number(one?.[1] ?? 612);
      heightPt = Number(one?.[2] ?? 792);
    }
    return { pages, widthPt, heightPt, encrypted: /^Encrypted:\s+yes/m.test(text) };
  }

  /**
   * Draws pages as PNG files named page-<number>.png (the number is the page's own) into outDir, for the page ranges given
   * (every page up to the limit when there are none). Returns the files in page order.
   */
  /**
   * `jpeg`: pages as JPEG (quality 90) instead of PNG. Poppler's PNG writing is the slow part of drawing: a 352-page book at 110 dpi
   * took 112 s as PNG and 7.8 s as JPEG on the server (2026-11-13). Used where the pages end up as pictures anyway (slides).
   */
  async draw(input: string, outDir: string, opts: { dpi: number; ranges: Array<[number, number]> | null; pages: number; most?: number; jpeg?: boolean } & Limits): Promise<Array<{ page: number; path: string }>> {
    const ranges = pageRanges(opts.ranges, opts.pages, opts.most);
    // The first page is drawn on its own and timed: when the rest would plainly take longer than the time left, say so now
    // instead of drawing for minutes and stopping at the limit (a 78-page poster-size scan takes about half an hour).
    const total = ranges.reduce((n, [a, b]) => n + b - a + 1, 0);
    if (total > 1 && ranges[0]![1] > ranges[0]![0]) {
      const [a, b] = ranges[0]!;
      ranges.splice(0, 1, [a, a], [a + 1, b]);
    }
    const started = Date.now();
    let n = 0;
    const drawRange = async ([first, last]: [number, number]) => {
      const prefix = path.join(outDir, `r${String(n++).padStart(3, '0')}`);
      const { code, output } = await run(
        this.bin('pdftoppm'),
        [...(opts.jpeg ? ['-jpeg', '-jpegopt', 'quality=90'] : ['-png']), '-r', String(opts.dpi), '-f', String(first), '-l', String(last), input, prefix],
        { cwd: outDir, timeoutMs: Math.max(1000, opts.timeoutMs - (Date.now() - started)), watch: { dir: outDir, maxBytes: opts.maxBytes }, env: bareEnv(outDir) },
      );
      if (code !== 0 && !(await readdir(outDir)).some((f) => f.startsWith(path.basename(prefix)))) throw new ConvertError('CORRUPT', `The PDF could not be drawn${output.length ? `: ${tail(output)}` : '.'}`);
    };
    // The first page on its own, timed; then the rest in a few pieces at once, one pdftoppm each (it draws on one core).
    await drawRange(ranges[0]!);
    const rest = splitRanges(ranges.slice(1), PAGE_PARALLEL);
    if (rest.length && total > 1) {
      const perPage = Date.now() - started;
      const left = opts.timeoutMs - perPage;
      if ((perPage * (total - 1)) / rest.length > left * 1.25) {
        throw new ConvertError('TIMEOUT', `Drawing the ${total} pages of this PDF would take about ${minutes((perPage * total) / rest.length)}, and a conversion may run for at most ${minutes(opts.timeoutMs)}. Convert fewer pages at a time (Options, Pages), or at a lower resolution.`);
      }
    }
    // Every piece finishes (or fails) before the first failure is told, so no pdftoppm is left drawing into a folder that is gone.
    const settled = await Promise.allSettled(
      rest.map(async (group) => {
        for (const range of group) await drawRange(range);
      }),
    );
    const failed = settled.find((r): r is PromiseRejectedResult => r.status === 'rejected');
    if (failed) throw failed.reason;
    // poppler names the files r000-<page>.png with the page number padded to the width of the last page; read the number back.
    const drawn: Array<{ page: number; path: string }> = [];
    for (const name of (await readdir(outDir)).sort()) {
      const m = /^r(\d{3})-(\d+)\.(?:png|jpg)$/.exec(name);
      if (m) drawn.push({ page: Number(m[2]), path: path.join(outDir, name) });
    }
    drawn.sort((a, b) => a.page - b.page);
    if (drawn.length === 0) throw new ConvertError('CORRUPT', 'The PDF has no pages that could be drawn.');
    return drawn;
  }

  /**
   * When every page asked for is a scan (one picture that fills the page, no text, not turned), takes the pictures out as they
   * are, as PNG, instead of drawing the pages: seconds instead of minutes for a big scan, at the resolution it was scanned at.
   * Returns null when any page is something else, or pdfimages is missing; the pages are then drawn.
   */
  async scans(input: string, outDir: string, opts: { ranges: Array<[number, number]> | null; pages: number; most?: number; home: string } & Limits): Promise<Array<{ page: number; path: string; width: number; height: number }> | null> {
    if (!this.hasImages) return null;
    const ranges = pageRanges(opts.ranges, opts.pages, opts.most);
    const env = bareEnv(opts.home);
    const pictures = new Map<number, { width: number; height: number; count: number; ok: boolean }>();
    for (const [first, last] of ranges) {
      const { code, output } = await run(this.bin('pdfimages'), ['-list', '-f', String(first), '-l', String(last), input], { cwd: opts.home, timeoutMs: opts.timeoutMs, env });
      if (code !== 0) return null;
      // page num type width height color comp bpc enc interp object ID x-ppi y-ppi size ratio
      for (const line of output.slice(2)) {
        const f = line.trim().split(/\s+/);
        if (f.length < 9 || !/^\d+$/.test(f[0]!)) continue;
        const page = Number(f[0]);
        const seen = pictures.get(page) ?? { width: Number(f[3]), height: Number(f[4]), count: 0, ok: true };
        seen.count++;
        // A plain picture in gray or colour: masks, stencils and CMYK (which PNG cannot hold) are drawn instead.
        if (f[2] !== 'image' || !['1', '3'].includes(f[6]!)) seen.ok = false;
        pictures.set(page, seen);
      }
    }
    const wanted = ranges.flatMap(([a, b]) => Array.from({ length: b - a + 1 }, (_, i) => a + i));
    if (!wanted.every((p) => pictures.get(p)?.count === 1 && pictures.get(p)!.ok)) return null;
    // Each picture has the shape of its page, and no page is turned.
    for (const [first, last] of ranges) {
      const { code, output } = await run(this.bin('pdfinfo'), ['-f', String(first), '-l', String(last), input], { cwd: opts.home, timeoutMs: opts.timeoutMs, env });
      if (code !== 0) return null;
      const text = output.join('\n');
      for (const m of text.matchAll(/^Page\s+(\d+) rot:\s+(\d+)/gm)) if (Number(m[2]) % 360 !== 0) return null;
      for (const m of text.matchAll(/^Page\s+(\d+) size:\s+([\d.]+) x ([\d.]+) pts/gm)) {
        const picture = pictures.get(Number(m[1]));
        if (!picture) continue;
        const page = Number(m[2]) / Number(m[3]);
        if (Math.abs(picture.width / picture.height - page) / page > 0.02) return null;
      }
    }
    // No text: text on a page (a stamp, a page number, an OCR layer) would be lost by taking only the picture.
    for (const [first, last] of ranges) {
      const { code, output } = await run(this.bin('pdftotext'), ['-q', '-f', String(first), '-l', String(last), input, '-'], { cwd: opts.home, timeoutMs: opts.timeoutMs, env });
      if (code !== 0 || output.some((l) => /\S/.test(l.replace(/\f/g, '')))) return null;
    }
    let n = 0;
    for (const [first, last] of ranges) {
      const prefix = path.join(outDir, `s${String(n++).padStart(3, '0')}`);
      const { code } = await run(this.bin('pdfimages'), ['-png', '-p', '-f', String(first), '-l', String(last), input, prefix], { cwd: outDir, timeoutMs: opts.timeoutMs, watch: { dir: outDir, maxBytes: opts.maxBytes }, env });
      if (code !== 0) return null;
    }
    const taken: Array<{ page: number; path: string; width: number; height: number }> = [];
    for (const name of await readdir(outDir)) {
      const m = /^s\d{3}-(\d+)-\d+\.png$/.exec(name);
      if (!m) continue;
      const page = Number(m[1]);
      taken.push({ page, path: path.join(outDir, name), width: pictures.get(page)?.width ?? 0, height: pictures.get(page)?.height ?? 0 });
    }
    if (taken.length !== wanted.length) return null;
    return taken.sort((a, b) => a.page - b.page);
  }

  /** The text of the PDF in reading order, UTF-8, pages told apart by a blank line. */
  async text(input: string, output: string, opts: { home: string } & Limits): Promise<void> {
    const { code, output: lines } = await run(this.bin('pdftotext'), ['-enc', 'UTF-8', '-eol', 'unix', input, output], { cwd: opts.home, timeoutMs: opts.timeoutMs, env: bareEnv(opts.home) });
    await mustMake(output, 'The text could not be read from the PDF', code, lines, 'CORRUPT');
    const text = await readFile(output, 'utf8');
    await writeFile(output, text.replace(/\f/g, '\n\n').replace(/\n{3,}/g, '\n\n').trim() + '\n');
  }

  /** The text of one page, as it reads (empty when there is none). */
  async pageText(input: string, page: number, output: string, opts: { home: string } & Limits): Promise<string> {
    const { code, output: lines } = await run(this.bin('pdftotext'), ['-enc', 'UTF-8', '-eol', 'unix', '-f', String(page), '-l', String(page), input, output], { cwd: opts.home, timeoutMs: opts.timeoutMs, env: bareEnv(opts.home) });
    await mustMake(output, 'The text could not be read from the PDF', code, lines, 'CORRUPT');
    return readFile(output, 'utf8');
  }

  /** A single HTML page that looks like the PDF: text placed on each page over the page's pictures, which are inlined. */
  async html(input: string, outDir: string, opts: Limits): Promise<string> {
    const { code, output } = await run(
      this.bin('pdftohtml'),
      ['-c', '-s', '-noframes', '-fmt', 'jpg', '-zoom', '1.3', '-enc', 'UTF-8', '-q', '-l', String(MAX_DOCUMENT_PAGES), input, path.join(outDir, 'page')],
      { cwd: outDir, timeoutMs: opts.timeoutMs, watch: { dir: outDir, maxBytes: opts.maxBytes }, env: bareEnv(outDir) },
    );
    const made = await files(outDir, /\.html$/);
    if (made.length === 0) throw new ConvertError('CORRUPT', `The PDF could not be converted to HTML${code !== 0 && output.length ? `: ${tail(output)}` : '.'}`);
    return made[0]!;
  }

  /** PostScript level 3 for the whole PDF. */
  async ps(input: string, output: string, opts: { home: string } & Limits): Promise<void> {
    const { code, output: lines } = await run(this.bin('pdftops'), ['-level3', '-l', String(MAX_DOCUMENT_PAGES), input, output], { cwd: opts.home, timeoutMs: opts.timeoutMs, watch: { dir: path.dirname(output), maxBytes: opts.maxBytes }, env: bareEnv(opts.home) });
    await mustMake(output, 'The PDF could not be converted to PostScript', code, lines, 'CORRUPT');
  }

  /** One page as an EPS file or an SVG file. */
  async page(input: string, output: string, format: 'eps' | 'svg', page: number, opts: { home: string } & Limits): Promise<void> {
    const args = format === 'eps' ? [this.bin('pdftops'), ['-eps', '-level3', '-f', String(page), '-l', String(page), input, output]] : [this.bin('pdftocairo'), ['-svg', '-f', String(page), '-l', String(page), input, output]];
    const { code, output: lines } = await run(args[0] as string, args[1] as string[], { cwd: opts.home, timeoutMs: opts.timeoutMs, watch: { dir: path.dirname(output), maxBytes: opts.maxBytes }, env: bareEnv(opts.home) });
    await mustMake(output, `Page ${page} could not be converted to ${format.toUpperCase()}`, code, lines, 'CORRUPT');
  }
}

// ---- DjVuLibre -----------------------------------------------------------------------------------------------------------------

export class DjVu {
  private bin: string | null = null;

  async detect(): Promise<string | null> {
    this.bin = process.env.DDJVU_PATH || (await which('ddjvu'));
    if (!this.bin) return null;
    const line = await firstLine(this.bin, ['--help'], /DjVuLibre/i);
    if (!line) return (this.bin = null);
    return `djvulibre ${/(\d+\.\d+(?:\.\d+)?)/.exec(line)?.[1] ?? ''}`.trim();
  }

  async toPdf(input: string, output: string, opts: { home: string } & Limits): Promise<void> {
    const { code, output: lines } = await run(this.bin!, ['-format=pdf', input, output], { cwd: opts.home, timeoutMs: opts.timeoutMs, watch: { dir: path.dirname(output), maxBytes: opts.maxBytes }, env: bareEnv(opts.home) });
    await mustMake(output, 'The DjVu file could not be converted', code, lines, 'CORRUPT');
  }
}

// ---- Python: WeasyPrint (system Python) and the venv tools ------------------------------------------------------------------

export class WeasyPrint {
  private python: string | null = null;

  async detect(): Promise<string | null> {
    this.python = process.env.WEASY_PYTHON || (await which('python3'));
    if (!this.python) return null;
    const line = await firstLine(this.python, [path.join(PY, 'weasy.py'), '--version'], /^weasyprint/i);
    if (!line) return (this.python = null);
    return line.trim();
  }

  /** HTML to PDF. The wrapper lets WeasyPrint load nothing but `data:` URLs and files from the input's own folder. */
  async toPdf(input: string, output: string, opts: { home: string } & Limits): Promise<void> {
    const { code, output: lines } = await run(this.python!, [path.join(PY, 'weasy.py'), input, output], { cwd: opts.home, timeoutMs: opts.timeoutMs, watch: { dir: path.dirname(output), maxBytes: opts.maxBytes }, env: bareEnv(opts.home) });
    await mustMake(output, 'The page could not be turned into a PDF', code, lines);
  }
}

export class Latex {
  private bin: string | null = null;

  async detect(): Promise<string | null> {
    this.bin = process.env.PDFLATEX_PATH || (await which('pdflatex'));
    if (!this.bin) return null;
    const line = await firstLine(this.bin, ['--version'], /pdfTeX/i);
    if (!line) return (this.bin = null);
    return `pdftex ${/(\d+\.\d+[\d.-]*)/.exec(line)?.[1] ?? ''}`.trim();
  }

  /** LaTeX to PDF, twice (references and contents need a second pass). No shell escape, and no reading outside the job. */
  async toPdf(input: string, outDir: string, opts: { home: string } & Limits): Promise<string> {
    const env = { ...bareEnv(opts.home), openin_any: 'p', openout_any: 'p', shell_escape: 'f', TEXMFVAR: path.join(opts.home, 'texmf-var'), TEXMFCONFIG: path.join(opts.home, 'texmf-config') };
    const args = ['-no-shell-escape', '-interaction=nonstopmode', '-halt-on-error', `-output-directory=${outDir}`, path.basename(input)];
    let last: { code: number; output: string[] } = { code: 1, output: [] };
    for (let pass = 0; pass < 2; pass++) {
      last = await run(this.bin!, args, { cwd: path.dirname(input), timeoutMs: opts.timeoutMs, watch: { dir: outDir, maxBytes: opts.maxBytes }, env });
      if (last.code !== 0) break;
    }
    const made = await files(outDir, /\.pdf$/);
    if (made.length === 0 || last.code !== 0) {
      const err = last.output.filter((l) => l.startsWith('!') || /error/i.test(l)).slice(0, 2).join(' ').slice(0, 200);
      throw new ConvertError('CORRUPT', `LaTeX could not make a PDF${err ? `: ${err}` : '.'}`);
    }
    return made[0]!;
  }
}

export class Calibre {
  private bin: string | null = null;

  async detect(): Promise<string | null> {
    this.bin = process.env.EBOOK_CONVERT_PATH || (await which('ebook-convert'));
    if (!this.bin) return null;
    const line = await firstLine(this.bin, ['--version'], /calibre/i);
    if (!line) return (this.bin = null);
    return `calibre ${/(\d+\.\d+(?:\.\d+)?)/.exec(line)?.[1] ?? ''}`.trim();
  }

  /** Converts a document to an e-book (the output's extension says which); `oeb` is made as a folder. */
  async convert(input: string, output: string, opts: { home: string; comic?: boolean } & Limits): Promise<void> {
    const env = {
      ...bareEnv(opts.home),
      CALIBRE_CONFIG_DIRECTORY: path.join(opts.home, 'calibre-config'),
      CALIBRE_CACHE_DIRECTORY: path.join(opts.home, 'calibre-cache'),
      CALIBRE_TEMP_DIR: opts.home,
      XDG_CONFIG_HOME: path.join(opts.home, 'xdg'),
      XDG_CACHE_HOME: path.join(opts.home, 'xdg-cache'),
      QT_QPA_PLATFORM: 'offscreen',
      TMPDIR: opts.home,
      // calibre makes PDF with an embedded Chromium, which will not start as root unless its sandbox is off. The worker is never root (it runs as
      // `node`, without capabilities, and PDF output was checked under exactly those restrictions); a developer's or a CI container may be.
      ...(process.getuid?.() === 0 ? { QTWEBENGINE_CHROMIUM_FLAGS: '--no-sandbox' } : {}),
    };
    const { code, output: lines } = await run(this.bin!, calibreArgs(input, output, !!opts.comic), { cwd: opts.home, timeoutMs: opts.timeoutMs, watch: { dir: path.dirname(output), maxBytes: opts.maxBytes }, env });
    const made = await stat(output).then((s) => s.size > 0 || s.isDirectory(), () => false);
    // An e-book bought from a store is usually locked with DRM: calibre says so, and nothing here may remove it.
    if (!made && lines.some((l) => /\bDRM\b/.test(l))) throw new ConvertError('ENCRYPTED', 'This e-book is protected by DRM (copy protection), which ConvertKitty does not remove. Only e-books without DRM can be converted.');
    if (made) return;
    // A Palm .pdb of a kind calibre has no reader for (the pipeline refuses the known ones first): said plainly, not as a traceback.
    if (lines.some((l) => /No reader available for format within container/.test(l))) {
      throw new ConvertError('FORMAT_MISMATCH', 'This .pdb file is not a kind of Palm e-book ConvertKitty can convert. It reads PalmDOC, eReader, Plucker, zTXT and Haodoo e-books.');
    }
    const said = code !== 0 && lines.length ? `: ${tail(lines)}` : '.';
    if (lines.some((l) => /MemoryError|Cannot allocate memory|bad_alloc/.test(l))) throw new ConvertError('OUT_OF_MEMORY', 'This file needs more memory to make an e-book than the server has free. Try a smaller file.');
    // Only say the file is damaged when calibre says so; otherwise it is calibre that failed, not necessarily the file.
    const damaged = lines.some((l) => /not a valid|invalid|corrupt|damaged|BadZipFile|PdfError|Could not (open|read|parse)|Unknown format|No such file/i.test(l));
    throw new ConvertError(damaged ? 'CORRUPT' : 'ENGINE_FAILED', `The e-book could not be made${said}`);
  }

  /**
   * Puts right a title or author that is no name at all, after the book is made: calibre copies what the source says, and a Palm e-book's
   * header gave titles like "index" and Czech authors as mojibake (letters lost as U+FFFD), a Word file the author "|" (ERR-0083). A title like that
   * becomes the file's name; an author like that, "Unknown", as calibre says when there is none. Real names are left as they are.
   */
  async fixMetadata(book: string, fallbackTitle: string, opts: { home: string; timeoutMs: number }): Promise<{ title?: string; author?: string }> {
    const meta = path.join(path.dirname(this.bin!), 'ebook-meta');
    const env = { ...bareEnv(opts.home), CALIBRE_CONFIG_DIRECTORY: path.join(opts.home, 'calibre-config'), CALIBRE_TEMP_DIR: opts.home, TMPDIR: opts.home, QT_QPA_PLATFORM: 'offscreen' };
    const read = await run(meta, [book], { cwd: opts.home, timeoutMs: Math.min(opts.timeoutMs, 60_000), env }).catch(() => null);
    if (!read || read.code !== 0) return {};
    const field = (name: string) => read.output.map((l) => new RegExp(`^${name}\\s*:\\s*(.*)$`).exec(l)?.[1]?.trim()).find((v) => v !== undefined) ?? '';
    const fixes = metadataFixes(field('Title'), field('Author\\(s\\)').replace(/\s*\[.*\]$/, ''), fallbackTitle);
    if (!fixes.title && !fixes.author) return {};
    const args = [book, ...(fixes.title ? ['--title', fixes.title] : []), ...(fixes.author ? ['--authors', fixes.author] : [])];
    const wrote = await run(meta, args, { cwd: opts.home, timeoutMs: Math.min(opts.timeoutMs, 60_000), env }).catch(() => null);
    return wrote?.code === 0 ? fixes : {};
  }
}

// ---- FontForge: fonts -------------------------------------------------------------------------------------------------------

export class Fontforge {
  private bin: string | null = null;

  async detect(): Promise<string | null> {
    this.bin = process.env.FONTFORGE_PATH || (await which('fontforge'));
    if (!this.bin) return null;
    // Debian's fontforge-nox has Python built in; `-version` prints its banner and then "fontforge 20230101".
    const line = await firstLine(this.bin, ['-version'], /^fontforge\s+\d/i);
    if (!line) return (this.bin = null);
    return `fontforge ${/(\d+)/.exec(line)?.[1] ?? ''}`.trim();
  }

  /** Converts a font (or an SVG font) to the format of the output's extension. The input must be named by its own extension. */
  async convert(input: string, output: string, opts: { home: string } & Limits): Promise<void> {
    const { code, output: lines } = await run(this.bin!, ['-lang=py', '-script', path.join(PY, 'font.py'), input, output], {
      cwd: opts.home,
      timeoutMs: opts.timeoutMs,
      watch: { dir: path.dirname(output), maxBytes: opts.maxBytes },
      env: { ...bareEnv(opts.home), PYTHONDONTWRITEBYTECODE: '1' },
    });
    const made = await stat(output).then((s) => s.size > 0, () => false);
    if (made) return;
    if (lines.some((l) => /FONT_COMPRESSED_UNREADABLE/.test(l))) throw new ConvertError('CORRUPT', 'The compressed EOT font could not be unpacked: it is damaged.');
    if (lines.some((l) => /FONT_COMPRESSED/.test(l))) throw new ConvertError('UNSUPPORTED_FORMAT', 'This EOT font is compressed (MicroType Express), and this server has no tool to unpack it.');
    if (lines.some((l) => /FONT_UNREADABLE|FONT_EMPTY|Open failed/.test(l))) throw new ConvertError('CORRUPT', 'The font could not be read: it is damaged, or it is not a font of this format.');
    throw new ConvertError('ENGINE_FAILED', `The font could not be made${code !== 0 && lines.length ? `: ${tail(lines)}` : '.'}`);
  }
}

/** The programs in py/, run by the Python in a venv (PyMuPDF, pdf2docx, pymupdf4llm, openpyxl, python-pptx and pyhwp). */
export class PyTools {
  private python: string | null = null;
  modules = { pdf2docx: false, pymupdf4llm: false, pptx: false, openpyxl: false, fitz: false, hwp5: false };

  async detect(): Promise<string | null> {
    this.python = process.env.DOC_PYTHON || '/opt/docvenv/bin/python';
    try {
      await stat(this.python);
    } catch {
      this.python = (await which('python3-docvenv')) ?? null;
      if (!this.python) return null;
    }
    try {
      const { output } = await run(this.python, [path.join(PY, 'probe.py')], { timeoutMs: 60_000, env: bareEnv(process.env.TMPDIR ?? '/tmp') });
      const found = JSON.parse(output.filter((l) => l.startsWith('{')).pop() ?? '{}') as Partial<typeof this.modules>;
      this.modules = { ...this.modules, ...found };
    } catch {
      return null;
    }
    const names = Object.entries(this.modules).filter(([, ok]) => ok).map(([name]) => name);
    return names.length ? `python tools (${names.join(', ')})` : null;
  }

  private async script(name: string, args: string[], output: string, what: string, opts: { home: string } & Limits, env: NodeJS.ProcessEnv = {}): Promise<string[]> {
    const { code, output: lines } = await run(this.python!, [path.join(PY, name), ...args], { cwd: opts.home, timeoutMs: opts.timeoutMs, watch: { dir: path.dirname(output), maxBytes: opts.maxBytes }, env: { ...bareEnv(opts.home), PYTHONDONTWRITEBYTECODE: '1', PYTHONNOUSERSITE: '1', ...env } });
    await mustMake(output, what, code, lines, 'CORRUPT');
    return lines;
  }

  /**
   * PDF to Word. pdf2docx finds tables by testing every line of a page and can spend minutes on a few pages (a research paper took
   * 170 s, 16 times what it takes without tables). The first try, with tables, gets two seconds a page (20 to 90 seconds, and at most a
   * third of the time left); if it does not finish, the second try leaves the tables out and is quick. Returns whether they were left out.
   */
  async pdfToDocx(input: string, output: string, opts: { home: string; pages: number } & Limits): Promise<{ tablesLeftOut: boolean }> {
    const started = Date.now();
    try {
      const budget = Math.min(Math.max(20_000, opts.pages * 2_000), 90_000, opts.timeoutMs / 3);
      await this.script('to_docx.py', [input, output], output, 'The PDF could not be converted to Word', { ...opts, timeoutMs: budget });
      return { tablesLeftOut: false };
    } catch (err) {
      if (!(err instanceof ConvertError) || err.code !== 'TIMEOUT') throw err;
    }
    await this.script('to_docx.py', [input, output], output, 'The PDF could not be converted to Word', { ...opts, timeoutMs: Math.max(5_000, opts.timeoutMs - (Date.now() - started)) }, { PDF2DOCX_TABLES: '0' });
    return { tablesLeftOut: true };
  }

  async pdfToMarkdown(input: string, output: string, opts: { home: string } & Limits): Promise<void> {
    try {
      await this.script('to_markdown.py', [input, output], output, 'The PDF could not be converted to Markdown', opts);
    } catch (err) {
      // Written, and empty: the pages hold pictures or shapes only.
      if (await stat(output).then((s) => s.size === 0, () => false)) throw new ConvertError('CORRUPT', 'There is no text in this file to put into Markdown: its pages hold only pictures or shapes.');
      throw err;
    }
  }

  /** Returns how many tables were found (0: the text of the pages was saved instead). */
  async pdfToXlsx(input: string, output: string, opts: { home: string } & Limits): Promise<number> {
    const lines = await this.script('to_xlsx.py', [input, output], output, 'The PDF could not be converted to Excel', opts);
    const result = lines.filter((l) => l.startsWith('{')).pop();
    return result ? (JSON.parse(result) as { tables: number }).tables : 0;
  }

  /** An HWP 5 document as ODT (pyhwp), for LibreOffice to take from there (ERR-0046). */
  async hwp5ToOdt(input: string, output: string, opts: { home: string } & Limits): Promise<void> {
    if (!this.modules.hwp5) throw new ConvertError('UNSUPPORTED_FORMAT', 'This server has no reader for HWP 5 documents (Hangul 2002 and later).');
    const { code, output: lines } = await run(this.python!, [path.join(PY, 'hwp_to_odt.py'), input, output], { cwd: opts.home, timeoutMs: opts.timeoutMs, watch: { dir: path.dirname(output), maxBytes: opts.maxBytes }, env: { ...bareEnv(opts.home), PYTHONDONTWRITEBYTECODE: '1', PYTHONNOUSERSITE: '1' } });
    if (lines.some((l) => l.trim() === 'HWP_PASSWORD')) throw new ConvertError('ENCRYPTED', 'The HWP document is protected by a password. Open it in Hangul, remove the password (or save a copy without one), and convert that.');
    if (lines.some((l) => l.trim() === 'HWP_UNREADABLE')) throw new ConvertError('CORRUPT', 'The file could not be read as an HWP document: it is damaged, or not an HWP file.');
    await mustMake(output, 'The HWP document could not be read', code, lines, 'CORRUPT');
  }

  async picturesToPptx(pictures: string[], output: string, opts: { home: string } & Limits): Promise<void> {
    await this.script('to_pptx.py', [output, ...pictures], output, 'The slides could not be made', opts);
  }
}

/** ebook-convert's arguments for one conversion. */
/** A title or author that is no name: empty, a placeholder, mojibake (U+FFFD), or no letters at all. */
const NO_NAME = (v: string) => !v || /^(index|unknown|untitled|none|document)$/i.test(v) || v.includes('\uFFFD') || !/\p{L}/u.test(v);

/** What fixMetadata changes, if anything (exported for tests). */
export function metadataFixes(title: string, author: string, fallbackTitle: string): { title?: string; author?: string } {
  const out: { title?: string; author?: string } = {};
  const fallback = fallbackTitle.replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (NO_NAME(title) && fallback && fallback !== title) out.title = fallback;
  if (author && !/^unknown$/i.test(author) && NO_NAME(author)) out.author = 'Unknown';
  return out;
}

export function calibreArgs(input: string, output: string, comic: boolean): string[] {
  return [
    input,
    output,
    // A comic's pages stay as they are: calibre's defaults are for small e-reader screens (pages shrunk to 584 × 754 and made grey,
    // decoded several at once, which also ran out of memory on large comics: ERR-0039). "tablet" does not resize.
    ...(comic ? ['--no-process', '--output-profile', 'tablet'] : []),
    // Without a cover of its own, calibre draws one with the title and "Unknown" as the author: every PDF/DOCX → EPUB had it as page 1
    // (found by the first previews, 2026-11-08). A book's own cover (a comic's first page, an EPUB's cover) is kept.
    ...(/\.epub$/i.test(output) ? ['--no-default-epub-cover'] : []),
  ];
}
