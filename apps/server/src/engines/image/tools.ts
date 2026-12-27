import { cp, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  AUDIO,
  AUDIO_READERS,
  ConvertError,
  DEMUXER,
  MAX_ANIMATION_SECONDS,
  MAX_PAGES,
  PROBE_ENTRIES,
  VIDEO,
  audioArgs,
  canCopyVideo,
  readVideoProbe,
  videoArgs,
  videoCopyArgs,
  type ImageFit,
  type VideoInfo,
} from '@converter/shared';
import { run, which } from '../../exec.ts';

/**
 * The command line tools wave 2 uses: MuPDF (XPS), LibreOffice (ODG, PUB), Inkscape (EPS and PostScript to SVG, EMF, WMF), pstoedit
 * (to DXF) and ffmpeg (animations to video and audio). Each one runs as a process of its own, with a time limit and a watched
 * folder, and in a bare environment (a home folder inside the job, no tokens). None of them is ever given a file we have not
 * looked at: PostScript goes through Ghostscript's -dSAFER first, and ffmpeg is given only PNG frames we made ourselves.
 */

export const bareEnv = (home: string): NodeJS.ProcessEnv => ({ PATH: process.env.PATH ?? '', HOME: home, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' });

export async function firstLine(bin: string, args: string[], match: RegExp): Promise<string | null> {
  try {
    const { output } = await run(bin, args, { timeoutMs: 15_000, env: bareEnv(process.env.TMPDIR ?? '/tmp') });
    const line = output.find((l) => match.test(l));
    return line ? line.trim() : null;
  } catch {
    return null;
  }
}

export async function files(dir: string, pattern: RegExp): Promise<string[]> {
  return (await readdir(dir)).filter((n) => pattern.test(n)).sort().map((n) => path.join(dir, n));
}

/** The difference hash of a 9 × 8 binary greyscale picture (PGM, P5), or null when it is something else. */
export function dHash(data: Uint8Array): string | null {
  const header = /^P5\s+(\d+)\s+(\d+)\s+(\d+)\s/.exec(Buffer.from(data.subarray(0, 40)).toString('latin1'));
  if (!header) return null;
  const [w, h] = [Number(header[1]), Number(header[2])];
  const px = data.subarray(header[0].length, header[0].length + w * h);
  if (w < 2 || h < 1 || px.length < w * h) return null;
  let bits = '';
  for (let y = 0; y < Math.min(h, 8); y++) for (let x = 0; x < Math.min(w - 1, 8); x++) bits += px[y * w + x]! > px[y * w + x + 1]! ? '1' : '0';
  return bits.padEnd(64, '0').match(/.{4}/g)!.map((b) => parseInt(b, 2).toString(16)).join('');
}

/** How many of the 64 bits two fingerprints differ in (64 when either is missing). */
export function fingerprintDistance(a: string | null | undefined, b: string | null | undefined): number {
  if (!a || !b || a.length !== b.length) return 64;
  let n = 0;
  for (let i = 0; i < a.length; i++) {
    let x = parseInt(a[i]!, 16) ^ parseInt(b[i]!, 16);
    while (x) {
      n += x & 1;
      x >>= 1;
    }
  }
  return n;
}

/** A binary greyscale picture (PGM, P5) with at least one pixel clearly darker than white (below 90 % of the brightest value). */
export function pgmHasInk(data: Uint8Array): boolean {
  // The header is four words separated by white space: P5, width, height, the brightest value; one white space ends it.
  const fields: string[] = [];
  let i = 0;
  while (fields.length < 4 && i < data.length) {
    while (i < data.length && /\s/.test(String.fromCharCode(data[i]!))) i++;
    if (data[i] === 0x23) while (i < data.length && data[i] !== 0x0a) i++; // a comment
    else {
      let word = '';
      while (i < data.length && !/\s/.test(String.fromCharCode(data[i]!))) word += String.fromCharCode(data[i++]!);
      if (word) fields.push(word);
    }
  }
  const [magic, w, h, max] = [fields[0], Number(fields[1]), Number(fields[2]), Number(fields[3])];
  if (magic !== 'P5' || !(w > 0) || !(h > 0) || !(max > 0) || max > 255) return true; // can't tell: assume the page shows something
  const pixels = data.subarray(i + 1, i + 1 + w * h);
  const dark = max * 0.9;
  for (const v of pixels) if (v < dark) return true;
  return false;
}

/**
 * A grey PGM's size and how much of it is ink (pixels clearly darker than white), or null when it can't be read. Used for the
 * measurements the Kept files review shows instead of a visitor's file (measure.ts).
 */
export function pgmStats(data: Uint8Array): { width: number; height: number; ink: number; colour: number } | null {
  const fields: string[] = [];
  let i = 0;
  while (fields.length < 4 && i < data.length) {
    while (i < data.length && /\s/.test(String.fromCharCode(data[i]!))) i++;
    if (data[i] === 0x23) while (i < data.length && data[i] !== 0x0a) i++;
    else {
      let word = '';
      while (i < data.length && !/\s/.test(String.fromCharCode(data[i]!))) word += String.fromCharCode(data[i++]!);
      if (word) fields.push(word);
    }
  }
  const [magic, w, h, max] = [fields[0], Number(fields[1]), Number(fields[2]), Number(fields[3])];
  if ((magic !== 'P5' && magic !== 'P6') || !(w > 0) || !(h > 0) || !(max > 0) || max > 255) return null;
  const channels = magic === 'P6' ? 3 : 1;
  const pixels = data.subarray(i + 1, i + 1 + w * h * channels);
  if (pixels.length < w * h * channels) return null;
  const dark = max * 0.9;
  // Colour: a pixel whose channels differ clearly (a quarter of the range) is coloured; grey and black and white are not.
  const spread = max * 0.25;
  let n = 0;
  let coloured = 0;
  if (channels === 1) {
    for (const v of pixels) if (v < dark) n++;
  } else {
    for (let p = 0; p < pixels.length; p += 3) {
      const r = pixels[p]!;
      const g = pixels[p + 1]!;
      const b = pixels[p + 2]!;
      const hi = Math.max(r, g, b);
      const lo = Math.min(r, g, b);
      if (hi < dark || lo < dark) n++;
      if (hi - lo > spread) coloured++;
    }
  }
  return { width: w, height: h, ink: n / (w * h), colour: coloured / (w * h) };
}

// ---- MuPDF: XPS -----------------------------------------------------------------------------------------------------------

export class MuPdf {
  private bin: string | null = null;

  async detect(): Promise<string | null> {
    this.bin = process.env.MUTOOL_PATH || (await which('mutool'));
    if (!this.bin) return null;
    const line = await firstLine(this.bin, ['-v'], /mutool|mupdf/i);
    if (!line) return (this.bin = null);
    return `mupdf ${/(\d+\.\d+(?:\.\d+)?)/.exec(line)?.[1] ?? ''}`.trim();
  }

  /** Draws the pages as PNG files (page-0001.png…). */
  async draw(input: string, outDir: string, opts: { dpi: number; timeoutMs: number; maxBytes: number }): Promise<string[]> {
    const { code, output } = await run(this.bin!, ['draw', '-q', '-r', String(opts.dpi), '-o', path.join(outDir, 'page-%04d.png'), input, `1-${MAX_PAGES}`], {
      cwd: outDir,
      timeoutMs: opts.timeoutMs,
      watch: { dir: outDir, maxBytes: opts.maxBytes },
      env: bareEnv(outDir),
    });
    const pages = await files(outDir, /^page-\d{4}\.png$/);
    if (pages.length === 0) throw new ConvertError('CORRUPT', `The XPS file could not be drawn${code !== 0 && output.length ? `: ${output.slice(-1)[0]!.slice(0, 120)}` : '.'}`);
    return pages;
  }

  /**
   * How many of a PDF's pages show anything on white paper: every page is drawn small (12 dots per inch) in grey, and a page counts when
   * some pixel is clearly darker than white. A reader that loses a drawing's colours (libcdr with files from recent CorelDRAW versions) or a
   * presentation's slides (libetonyek with Keynote '09 and later) makes pages that count as none (found 2026-11-08).
   */
  async inkedPages(input: string, outDir: string, opts: { timeoutMs: number; maxBytes: number; lastPage?: number }): Promise<{ pages: number; inked: number }> {
    await mkdir(outDir, { recursive: true });
    await run(this.bin!, ['draw', '-q', '-r', '12', '-c', 'gray', '-F', 'pgm', '-o', path.join(outDir, 'check-%04d.pgm'), input, `1-${opts.lastPage ?? MAX_PAGES}`], {
      cwd: outDir,
      timeoutMs: opts.timeoutMs,
      watch: { dir: outDir, maxBytes: opts.maxBytes },
      env: bareEnv(outDir),
    });
    const pages = await files(outDir, /^check-\d{4}\.pgm$/);
    let inked = 0;
    for (const page of pages) if (pgmHasInk(await readFile(page))) inked++;
    return { pages: pages.length, inked };
  }

  /** How many pages (or pictures) a document has, without drawing them; null when MuPDF can't open it. */
  async pageCount(input: string, opts: { timeoutMs: number; home: string }): Promise<number | null> {
    const { code, output } = await run(this.bin!, ['pages', input], { cwd: opts.home, timeoutMs: opts.timeoutMs, env: bareEnv(opts.home) });
    const n = output.filter((l) => /^<page pagenum=/.test(l.trim())).length;
    return code === 0 && n > 0 ? n : null;
  }

  /** Each of the first pages drawn small (12 dots per inch) in grey: its size in points and how much of it is ink. */
  async measurePages(input: string, outDir: string, opts: { timeoutMs: number; maxBytes: number; lastPage: number }): Promise<Array<{ widthPt: number; heightPt: number; ink: number; colour: number }>> {
    await mkdir(outDir, { recursive: true });
    await run(this.bin!, ['draw', '-q', '-r', '12', '-c', 'rgb', '-F', 'ppm', '-o', path.join(outDir, 'measure-%04d.ppm'), input, `1-${opts.lastPage}`], {
      cwd: outDir,
      timeoutMs: opts.timeoutMs,
      watch: { dir: outDir, maxBytes: opts.maxBytes },
      env: bareEnv(outDir),
    });
    const out: Array<{ widthPt: number; heightPt: number; ink: number; colour: number }> = [];
    for (const page of await files(outDir, /^measure-\d{4}\.ppm$/)) {
      const s = pgmStats(await readFile(page));
      if (s) out.push({ widthPt: s.width * 6, heightPt: s.height * 6, ink: s.ink, colour: s.colour });
    }
    return out;
  }

  /** Draws the first page (or the picture) as a PNG this many pixels wide, for a preview. True when it was made. */
  async drawFirst(input: string, output: string, width: number, opts: { timeoutMs: number; page?: number }): Promise<boolean> {
    const dir = path.dirname(output);
    await run(this.bin!, ['draw', '-q', '-w', String(width), '-o', output, input, String(Math.max(1, Math.floor(opts.page ?? 1)))], { cwd: dir, timeoutMs: opts.timeoutMs, watch: { dir, maxBytes: 64 * 1024 * 1024 }, env: bareEnv(dir) });
    return stat(output).then((s) => s.size > 0, () => false);
  }

  /**
   * A fingerprint of how a picture looks (a "difference hash": 64 bits from 9 × 8 grey pixels, each brighter or darker than its right
   * neighbour), as 16 hex digits. Two pictures that look the same give the same or a near fingerprint; null when it can't be drawn.
   */
  async fingerprint(input: string, scratch: string, opts: { timeoutMs: number }): Promise<string | null> {
    const pgm = path.join(scratch, `fp-${process.pid}-${Date.now()}.pgm`);
    try {
      await run(this.bin!, ['draw', '-q', '-c', 'gray', '-F', 'pgm', '-w', '9', '-h', '8', '-o', pgm, input, '1'], { cwd: scratch, timeoutMs: opts.timeoutMs, env: bareEnv(scratch) });
      return dHash(await readFile(pgm));
    } catch {
      return null;
    } finally {
      await rm(pgm, { force: true }).catch(() => undefined);
    }
  }

  /**
   * Makes a PDF with one picture per page (a comic book): each page is a `mutool create` page description naming its picture.
   * JPEG pictures go into the PDF as they are (no decoding, no quality lost); PNG ones are stored losslessly.
   */
  async create(pages: Array<{ picture: string; widthPt: number; heightPt: number }>, output: string, opts: { dir: string; timeoutMs: number; maxBytes: number }): Promise<void> {
    const descriptions: string[] = [];
    for (const [i, page] of pages.entries()) {
      // The picture's path is a name we gave it (page-0001.jpg), never one from the archive.
      if (!/^[\w./-]+$/.test(page.picture)) throw new ConvertError('ENGINE_FAILED', 'A page picture has an unexpected name.');
      const w = page.widthPt.toFixed(2);
      const h = page.heightPt.toFixed(2);
      const file = path.join(opts.dir, `page-${String(i + 1).padStart(5, '0')}.txt`);
      await writeFile(file, `%%MediaBox 0 0 ${w} ${h}\n%%Image Im0 ${page.picture}\nq ${w} 0 0 ${h} 0 0 cm /Im0 Do Q\n`);
      descriptions.push(file);
    }
    const { code, output: said } = await run(this.bin!, ['create', '-o', output, ...descriptions], {
      cwd: opts.dir,
      timeoutMs: opts.timeoutMs,
      watch: { dir: path.dirname(output), maxBytes: opts.maxBytes },
      env: bareEnv(opts.dir),
    });
    const made = await stat(output).then((s) => s.size > 0, () => false);
    if (code !== 0 || !made) throw new ConvertError('CORRUPT', `The pages could not be put together${said.length ? `: ${said.slice(-1)[0]!.slice(0, 160)}` : '.'}`);
  }

  /** Converts the whole document to PDF, SVG (a file for each page) or HTML; returns the files made, in the output folder. */
  async convert(input: string, outDir: string, format: 'pdf' | 'svg' | 'html', opts: { timeoutMs: number; maxBytes: number }): Promise<string[]> {
    const pattern = format === 'svg' ? 'page-%04d.svg' : `document.${format}`;
    const { code, output } = await run(this.bin!, ['convert', '-F', format, '-o', path.join(outDir, pattern), input], {
      cwd: outDir,
      timeoutMs: opts.timeoutMs,
      watch: { dir: outDir, maxBytes: opts.maxBytes },
      env: bareEnv(outDir),
    });
    const made = await files(outDir, new RegExp(`\\.${format}$`));
    if (made.length === 0) throw new ConvertError('CORRUPT', `The XPS file could not be converted${code !== 0 && output.length ? `: ${output.slice(-1)[0]!.slice(0, 120)}` : '.'}`);
    return made;
  }
}

// ---- LibreOffice: ODG and PUB -----------------------------------------------------------------------------------------------

export class LibreOffice {
  private bin: string | null = null;
  /** A profile made once, before any file was opened, and copied for each conversion: starting with an empty one takes twice as long. */
  private static fresh: Promise<string | null> | null = null;

  private async freshProfile(): Promise<string | null> {
    const dir = path.join(await mkdtemp(path.join(os.tmpdir(), 'convertkitty-')), 'profile');
    try {
      await run(this.bin!, ['--headless', '--norestore', '--nodefault', '--nofirststartwizard', `-env:UserInstallation=${pathToFileURL(dir).href}`, '--terminate_after_init'], { cwd: path.dirname(dir), timeoutMs: 60_000, env: bareEnv(path.dirname(dir)) });
      // No macros, and a proxy that doesn't exist: a document can't make LibreOffice fetch anything.
      const file = path.join(dir, 'user/registrymodifications.xcu');
      const item = (at: string, name: string, value: string | number | boolean) => `<item oor:path="/org.openoffice.${at}"><prop oor:name="${name}" oor:op="fuse"><value>${value}</value></prop></item>`;
      const proxy = ['HTTP', 'HTTPS'].map((p) => item('Inet/Settings', `ooInet${p}ProxyName`, '127.0.0.1') + item('Inet/Settings', `ooInet${p}ProxyPort`, 9)).join('');
      await writeFile(file, (await readFile(file, 'utf8')).replace('</oor:items>', `${item('Inet/Settings', 'ooInetProxyType', 2)}${proxy}${item('Office.Common/Security/Scripting', 'DisableMacrosExecution', true)}</oor:items>`));
      return dir;
    } catch {
      return null; // each conversion then makes its own, as on the server
    }
  }

  async detect(): Promise<string | null> {
    this.bin = process.env.SOFFICE_PATH || (await which('soffice')) || (await which('libreoffice'));
    if (!this.bin) return null;
    const line = await firstLine(this.bin, ['--version'], /LibreOffice/i);
    if (!line) return (this.bin = null);
    return `libreoffice ${/(\d+\.\d+(?:\.\d+)?)/.exec(line)?.[1] ?? ''}`.trim();
  }

  /** Opens the file without a window and saves it as `filter` (png, jpg, bmp or pdf) into outDir; returns the file made. */
  async convert(input: string, outDir: string, filter: 'png' | 'jpg' | 'pdf', opts: { profileDir: string; timeoutMs: number; maxBytes: number }): Promise<string> {
    return this.convertTo(input, outDir, filter, filter, opts);
  }

  /**
   * Opens the file without a window and saves it with a filter (`spec` is what follows --convert-to: "docx:MS Word 2007 XML", or
   * "pdf:writer_pdf_Export:{json}" for options) into outDir. `inFilter` says how to read the input (a CSV file: "Text - txt - csv (StarCalc):44,34,76,1"). `extension` is what the file made ends with. Returns the first file made
   * (an HTML export leaves its pictures beside it).
   */
  async convertTo(input: string, outDir: string, spec: string, extension: string, opts: { profileDir: string; timeoutMs: number; maxBytes: number; inFilter?: string }): Promise<string> {
    if (process.env.OFFICE_PROFILE_ONCE) {
      const fresh = await (LibreOffice.fresh ??= this.freshProfile());
      if (fresh) await cp(fresh, opts.profileDir, { recursive: true }).catch(() => undefined);
    }
    const { output } = await run(
      this.bin!,
      ['--headless', '--norestore', '--nolockcheck', '--nodefault', '--nofirststartwizard', `-env:UserInstallation=${pathToFileURL(opts.profileDir).href}`, ...(opts.inFilter ? [`--infilter=${opts.inFilter}`] : []), '--convert-to', spec, '--outdir', outDir, input],
      { cwd: outDir, timeoutMs: opts.timeoutMs, watch: { dir: outDir, maxBytes: opts.maxBytes }, env: bareEnv(opts.profileDir) },
    );
    const made = await files(outDir, new RegExp(`\\.${extension}$`));
    // LibreOffice exits quietly when it can't open a file: no output is the failure.
    if (made.length === 0) throw new ConvertError('CORRUPT', `The file could not be opened${output.length ? `: ${output.slice(-1)[0]!.slice(0, 120)}` : '.'}`);
    return made[0]!;
  }

  /** The program folder, where the modules (Writer, Calc, Impress) keep their libraries. */
  async programDir(): Promise<string | null> {
    if (!this.bin) return null;
    const { realpath } = await import('node:fs/promises');
    try {
      return path.dirname(await realpath(this.bin)); // /usr/bin/soffice is a link to /usr/lib/libreoffice/program/soffice
    } catch {
      return null;
    }
  }
}

// ---- Inkscape: vector pictures --------------------------------------------------------------------------------------------

export class Inkscape {
  private bin: string | null = null;
  /** Whether this Inkscape writes DXF: Ubuntu 24.04's 1.2.2 crashes on it, Debian's does not, so it is tried once at start-up. */
  dxf = false;

  async detect(): Promise<string | null> {
    this.bin = process.env.INKSCAPE_PATH || (await which('inkscape'));
    if (!this.bin) return null;
    const line = await firstLine(this.bin, ['--version'], /Inkscape/i);
    if (!line) return (this.bin = null);
    this.dxf = await this.tryDxf();
    return `inkscape ${/(\d+\.\d+(?:\.\d+)?)/.exec(line)?.[1] ?? ''}`.trim();
  }

  /** Draws a tiny SVG as DXF in a folder of its own. Only a definite failure counts as one: where the test cannot be made, DXF stays on. */
  private async tryDxf(): Promise<boolean> {
    let dir: string;
    try {
      dir = await mkdtemp(path.join(process.env.TMPDIR ?? '/tmp', 'inkscape-dxf-'));
    } catch {
      return true;
    }
    try {
      const svg = path.join(dir, 'a.svg');
      await writeFile(svg, '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="5" height="5"/></svg>');
      await run(this.bin!, ['--export-type=dxf', '--export-extension=org.ekips.output.dxf_outlines', `--export-filename=${path.join(dir, 'a.dxf')}`, svg], { cwd: dir, timeoutMs: 60_000, env: bareEnv(dir) });
      return await stat(path.join(dir, 'a.dxf')).then((s) => s.size > 0, () => false);
    } catch {
      return false;
    } finally {
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  /**
   * Draws a drawing in any format Inkscape reads (SVG, AI, CorelDRAW, Visio, EMF, WMF) as one of the formats it writes. Only the first page of a
   * file with several is drawn. An SVG is written as plain SVG (Inkscape's own extras left out); a PNG is drawn at `dpi` (96 by default).
   */
  /**
   * Draws a drawing as another kind of file. `area: 'drawing'` takes the shapes themselves instead of the page: for a CorelDRAW file
   * whose artwork lies on the desktop beside an empty page (ERR-0060).
   */
  async render(input: string, output: string, type: 'svg' | 'pdf' | 'eps' | 'ps' | 'emf' | 'wmf' | 'dxf' | 'png', opts: { dpi?: number; area?: 'page' | 'drawing'; home: string; timeoutMs: number; maxBytes: number }): Promise<void> {
    const dir = path.dirname(output);
    const args = [
      `--export-type=${type}`,
      `--export-filename=${output}`,
      ...(type === 'svg' ? ['--export-plain-svg'] : []),
      // Inkscape's default DXF writer (R12, dxf_twelve) writes only <path> elements: rectangles, circles and other shapes in a drawing came out
      // as an empty DXF, and curves as thousands of short lines. The R14 writer keeps every shape, as polylines and splines (found 2026-11-08,
      // checked with Inkscape 1.2.2 on the live server).
      ...(type === 'dxf' ? ['--export-extension=org.ekips.output.dxf_outlines'] : []),
      ...(opts.area === 'drawing' ? ['--export-area-drawing'] : type === 'png' ? ['--export-area-page'] : []),
      ...(type === 'png' ? [`--export-dpi=${opts.dpi ?? 96}`] : []),
      input,
    ];
    const { output: lines } = await run(this.bin!, args, { cwd: dir, timeoutMs: opts.timeoutMs, watch: { dir, maxBytes: opts.maxBytes }, env: bareEnv(opts.home) });
    const named = await files(dir, new RegExp(`${path.basename(output).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`));
    // A crash can leave the output file behind, empty (WMF of a drawing of 35,000 traced shapes, 2026-11-17): that is no result.
    const made: string[] = [];
    for (const file of named) if (await stat(file).then((s) => s.size > 0, () => false)) made.push(file);
    if (made.length === 0 && named.length > 0 && type === 'wmf') {
      throw new ConvertError('ENGINE_FAILED', 'This drawing is too complex for WMF, an old format with tight limits, and could not be written as one. Convert it to EMF, the newer version of the same format, which keeps the whole drawing.');
    }
    // Inkscape warns about its settings folder in this bare environment; those lines say nothing about the file.
    const said = lines.filter((l) => l.trim() && !/GtkRecentManager|Gtk-WARNING|dbus|Gdk-WARNING|glib/i.test(l));
    const why = said.slice(-1)[0];
    if (made.length === 0) {
      // A file that is not a drawing is the visitor's: libxml2 says "parser error ... Start tag expected" or "Document is empty" for text and
      // pictures read as SVG, and the PDF reader (for AI) "Syntax Error" or "May not be a PDF file".
      if (said.some((l) => /parser error|Start tag expected|Document is empty|Syntax Error|May not be a PDF|trailer dictionary|not a valid|failed to load|Failed to open/i.test(l))) throw new ConvertError('CORRUPT', 'The drawing could not be read.');
      throw new ConvertError('ENGINE_FAILED', `Inkscape could not make the ${type.toUpperCase()}${why ? `: ${why.slice(0, 120)}` : '.'}`);
    }
  }

  /** The size of a drawing's contents in pixels at 96 per inch, as Inkscape measures it (for a file that does not say, like EMF or CorelDRAW). */
  async size(input: string, opts: { home: string; timeoutMs: number }): Promise<{ width: number; height: number } | null> {
    const ask = async (flag: string) => {
      const { output } = await run(this.bin!, [flag, input], { cwd: opts.home, timeoutMs: opts.timeoutMs, env: bareEnv(opts.home) });
      const n = Number(output.map((l) => l.trim()).filter((l) => /^[-+\d.eE]+$/.test(l)).slice(-1)[0]);
      return Number.isFinite(n) && n > 0 ? n : null;
    };
    const width = await ask('--query-width');
    const height = await ask('--query-height');
    return width !== null && height !== null ? { width, height } : null;
  }

  /** Converts a PDF (which Ghostscript made from the PostScript) to SVG, EMF or WMF. */
  async convert(input: string, output: string, type: 'svg' | 'emf' | 'wmf', opts: { textToPath: boolean; home: string; timeoutMs: number }): Promise<void> {
    const { output: lines } = await run(
      this.bin!,
      [`--export-type=${type}`, `--export-filename=${output}`, ...(opts.textToPath ? ['--export-text-to-path'] : []), input],
      { cwd: path.dirname(output), timeoutMs: opts.timeoutMs, env: bareEnv(opts.home) },
    );
    const named = await files(path.dirname(output), new RegExp(`${path.basename(output).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`));
    // A crash can leave the output file behind, empty (Inkscape 1.2 dies in PrintWmf::begin on some PDFs, ERR-0106): that is no result.
    const made: string[] = [];
    for (const file of named) if (await stat(file).then((s) => s.size > 0, () => false)) made.push(file);
    if (made.length === 0 && type === 'wmf') {
      for (const file of named) await rm(file, { force: true }).catch(() => undefined);
      throw new ConvertError('ENGINE_FAILED', 'This PDF could not be written as WMF: the converter for that old format stopped on it, although the PDF itself is fine. Convert it to EMF, the newer version of the same format, or to SVG instead.');
    }
    if (made.length === 0) throw new ConvertError('ENGINE_FAILED', `Inkscape could not convert the file${lines.length ? `: ${lines.slice(-1)[0]!.slice(0, 120)}` : '.'}`);
  }
}

// ---- pstoedit: DXF ---------------------------------------------------------------------------------------------------------

export class PsToEdit {
  private bin: string | null = null;

  async detect(): Promise<string | null> {
    this.bin = process.env.PSTOEDIT_PATH || (await which('pstoedit'));
    if (!this.bin) return null;
    // "pstoedit version 3.78 (built: …)" or, in some builds, "pstoedit: version …": the version text is not the same everywhere.
    const line = await firstLine(this.bin, ['-version'], /pstoedit/i);
    if (!line) return (this.bin = null);
    return `pstoedit ${/(\d+\.\d+(?:\.\d+)?)/.exec(line)?.[1] ?? ''}`.trim();
  }

  /** Converts PostScript (already cleaned by Ghostscript) to DXF. */
  async convert(input: string, output: string, opts: { home: string; timeoutMs: number }): Promise<void> {
    const { output: lines } = await run(this.bin!, ['-f', 'dxf', input, output], { cwd: path.dirname(output), timeoutMs: opts.timeoutMs, env: bareEnv(opts.home) });
    const made = await files(path.dirname(output), new RegExp(`${path.basename(output).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`));
    if (made.length === 0) throw new ConvertError('ENGINE_FAILED', `pstoedit could not convert the file${lines.length ? `: ${lines.slice(-1)[0]!.slice(0, 120)}` : '.'}`);
  }
}

// ---- ffmpeg: video and audio ------------------------------------------------------------------------------------------------

/** What ffmpeg writes for each output: the encoders it needs, and the arguments. */
const MEDIA: Record<string, { encoders: string[]; args: string[]; video: boolean }> = {
  mp4: { encoders: ['libx264'], video: true, args: ['-c:v', 'libx264', '-preset', 'slow', '-crf', '23', '-movflags', '+faststart'] },
  mov: { encoders: ['libx264'], video: true, args: ['-c:v', 'libx264', '-preset', 'slow', '-crf', '23'] },
  mkv: { encoders: ['libx264'], video: true, args: ['-c:v', 'libx264', '-preset', 'slow', '-crf', '23'] },
  flv: { encoders: ['libx264'], video: true, args: ['-c:v', 'libx264', '-preset', 'slow', '-crf', '23', '-f', 'flv'] },
  webm: { encoders: ['libvpx-vp9'], video: true, args: ['-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', '33', '-row-mt', '1', '-deadline', 'good', '-cpu-used', '1'] },
  avi: { encoders: ['mpeg4'], video: true, args: ['-c:v', 'mpeg4', '-q:v', '5'] },
  wmv: { encoders: ['wmv2'], video: true, args: ['-c:v', 'wmv2', '-b:v', '2M'] },
  mp3: { encoders: ['libmp3lame'], video: false, args: ['-c:a', 'libmp3lame', '-b:a', '128k'] },
  aac: { encoders: ['aac'], video: false, args: ['-c:a', 'aac', '-b:a', '128k', '-f', 'adts'] },
  m4a: { encoders: ['aac'], video: false, args: ['-c:a', 'aac', '-b:a', '128k'] },
  wav: { encoders: ['pcm_s16le'], video: false, args: ['-c:a', 'pcm_s16le'] },
  flac: { encoders: ['flac'], video: false, args: ['-c:a', 'flac'] },
  aiff: { encoders: ['pcm_s16be'], video: false, args: ['-c:a', 'pcm_s16be', '-f', 'aiff'] },
  wma: { encoders: ['wmav2'], video: false, args: ['-c:a', 'wmav2', '-b:a', '128k'] },
};
export const MEDIA_OUTPUTS = Object.keys(MEDIA);

/** The video filter for the size settings; the last step makes both sides even, which most video encoders need. */
export function videoFilter(width?: number, height?: number, fit: ImageFit = 'max'): string {
  const even = 'scale=trunc(iw/2)*2:trunc(ih/2)*2';
  if (width === undefined && height === undefined) return even;
  if (width === undefined || height === undefined) return `scale=${width ?? -2}:${height ?? -2},${even}`;
  if (fit === 'scale') return `scale=${width}:${height},${even}`;
  if (fit === 'crop') return `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},${even}`;
  // max: fit inside the box, never enlarge
  return `scale='min(${width},iw)':'min(${height},ih)':force_original_aspect_ratio=decrease,${even}`;
}

export class Ffmpeg {
  private bin: string | null = null;
  private encoders = new Set<string>();

  async detect(): Promise<string | null> {
    this.bin = process.env.FFMPEG_PATH || (await which('ffmpeg'));
    if (!this.bin) return null;
    const line = await firstLine(this.bin, ['-version'], /^ffmpeg version/i);
    if (!line) return (this.bin = null);
    try {
      const { output } = await run(this.bin, ['-hide_banner', '-encoders'], { timeoutMs: 15_000, env: bareEnv(process.env.TMPDIR ?? '/tmp') });
      for (const l of output) {
        const m = /^\s*[VAS][A-Z.]{5}\s+(\S+)/.exec(l);
        if (m) this.encoders.add(m[1]!);
      }
    } catch {
      this.encoders.clear();
    }
    return `ffmpeg ${/version (\S+)/.exec(line)?.[1] ?? ''}`.trim();
  }

  /** Whether the installed ffmpeg has the encoders to write this audio format. */
  audioWrites(to: string): boolean {
    const audio = AUDIO[to];
    return !!audio && audio.encoders.every((e) => this.encoders.has(e));
  }

  /**
   * Turns an audio file (or the sound of a video) into another audio format: the first audio stream, its tags kept, pictures and video
   * left out. The input is read with the demuxer of its format when `from` is given (see DEMUXER), else judged by its bytes.
   */
  async transcode(input: string, output: string, to: string, opts: { timeoutMs: number; maxBytes: number; from?: string }): Promise<void> {
    const dir = path.dirname(output);
    const demuxer = opts.from ? DEMUXER[opts.from] : undefined;
    const attempt = (reader: string[]) =>
      run(this.bin!, ['-nostdin', '-y', '-hide_banner', '-loglevel', 'error', ...audioArgs(input, '', to, { threads: 2, readers: reader }), output], { cwd: dir, timeoutMs: opts.timeoutMs, watch: { dir, maxBytes: opts.maxBytes }, env: bareEnv(dir) });
    let { code, output: lines } = await attempt(demuxer ? ['-f', demuxer] : []);
    let made = await stat(output).then((st) => st.size > 0, () => false);
    if (demuxer && (code !== 0 || !made) && lines.some((l) => /moov atom not found|Invalid data found|could not find codec parameters/i.test(l))) {
      // A file whose name promises one audio format and whose bytes are another (raw AAC called .m4a, ERR-0078) is read again, ffmpeg judging
      // it by its bytes, but only among plain audio formats: never playlists or other formats that open further files.
      ({ code, output: lines } = await attempt(['-format_whitelist', AUDIO_READERS]));
      made = await stat(output).then((st) => st.size > 0, () => false);
    }
    if (code !== 0 || !made) {
      const why = lines.slice(-1)[0] ?? '';
      // A file that is not audio is the visitor's, not ours: ffmpeg says "Invalid data found", "Stream map ... matches no streams", or, for a name
      // that promises more than the bytes keep (garbage called .mp3), "<the file's name>: Invalid argument".
      const name = path.basename(input);
      if (lines.some((l) => l.includes(name) || /Invalid data found|Stream map.*matches no streams|does not contain any stream/i.test(l))) throw new ConvertError('CORRUPT', 'The file could not be read as audio.');
      throw new ConvertError('ENGINE_FAILED', `ffmpeg could not make the ${to.toUpperCase()}${why ? `: ${why.slice(0, 120)}` : '.'}`);
    }
  }

  /** Whether the installed ffmpeg has the encoders to write this video format (or animated GIF or WebP). */
  videoWrites(to: string): boolean {
    const video = VIDEO[to];
    return !!video && video.encoders.every((e) => this.encoders.has(e));
  }

  /** What ffprobe says of a video: its length, size and frame rate, and whether it has pictures and sound. Null when ffprobe is not installed or cannot read it. */
  async probe(input: string, from: string, opts: { home: string }): Promise<VideoInfo | null> {
    const probe = this.bin ? path.join(path.dirname(this.bin), 'ffprobe') : null;
    if (!probe) return null;
    const demuxer = DEMUXER[from];
    try {
      const { code, output } = await run(probe, ['-v', 'error', '-of', 'json', ...(demuxer ? ['-f', demuxer] : []), '-show_entries', PROBE_ENTRIES, input], { timeoutMs: 60_000, env: bareEnv(opts.home) });
      if (code !== 0) return null;
      return readVideoProbe(output.join('\n'));
    } catch {
      return null;
    }
  }

  /** See canCopyVideo (shared with the browser's converter). */
  canCopy(to: string, info: VideoInfo): boolean {
    return canCopyVideo(to, info);
  }

  /**
   * How long converting this video takes, in seconds, estimated from what ffprobe found: the work grows with the length, the frame rate (to 60) and the
   * pixels, the larger part of it the pixels of the picture that is made (at most 1080p) and the rest those of the one that is read. Null when the length is not known.
   */
  estimateSeconds(to: string, info: { seconds: number | null; width: number; height: number; fps: number }): number | null {
    const video = VIDEO[to];
    if (!video || info.seconds === null) return null;
    const seconds = to === 'gif' || to === 'webp' ? Math.min(info.seconds, MAX_ANIMATION_SECONDS) : info.seconds;
    const hd = 1920 * 1080;
    const pixels = info.width * info.height;
    const work = ((0.6 * Math.min(pixels, hd) + 0.4 * pixels) / hd) * (Math.min(info.fps || 30, 60) / 30);
    // Small pictures cost more than their pixels say (decoding, sound, the container): a Video CD track (352×288 at 25 pictures a second,
    // noisy, the hardest case) took 9.1 s for 120 s to MP4 on the test bed, where its pixels alone predict 3.5 s.
    return (seconds * Math.max(work, 0.13)) / video.rate;
  }

  /**
   * Converts a video to another video format or to an animated GIF or WebP: the first picture stream and the first sound, nothing else (no subtitles or
   * data), at most 1080p wide, deinterlaced where the picture says it is interlaced. The input is read with the demuxer of its format (see DEMUXER).
   */
  async convertVideo(input: string, from: string, output: string, to: string, opts: { timeoutMs: number; maxBytes: number; hasAudio: boolean; copy?: boolean }): Promise<void> {
    const dir = path.dirname(output);
    const animated = to === 'gif' || to === 'webp';
    const quiet = ['-nostdin', '-y', '-hide_banner', '-loglevel', 'error'];
    const args = [...quiet, ...videoArgs(input, from, to, { hasAudio: opts.hasAudio, threads: 2 }), output];
    const go = (a: string[]) => run(this.bin!, a, { cwd: dir, timeoutMs: opts.timeoutMs, watch: { dir, maxBytes: opts.maxBytes }, env: bareEnv(dir) });
    const exists = () => stat(output).then((st) => st.size > 0, () => false);
    if (opts.copy && !animated) {
      // Same streams, new container: seconds. If ffmpeg refuses (a codec tag the container dislikes), the re-encode below still gives the visitor a file.
      const copyArgs = [...quiet, ...videoCopyArgs(input, from, to, opts.hasAudio), output];
      const tried = await go(copyArgs);
      if (tried.code === 0 && (await exists())) return;
      await rm(output, { force: true });
    }
    const { code, output: lines } = await go(args);
    const made = await exists();
    if (code !== 0 || !made) {
      const name = path.basename(input);
      if (lines.some((l) => l.includes(name) || /Invalid data found|Stream map.*matches no streams|does not contain any stream|moov atom not found/i.test(l))) throw new ConvertError('CORRUPT', 'The file could not be read as a video.');
      throw new ConvertError('ENGINE_FAILED', `ffmpeg could not make the ${to.toUpperCase()}${lines.length ? `: ${lines.slice(-1)[0]!.slice(0, 120)}` : '.'}`);
    }
  }

  /** Whether the installed ffmpeg has the encoders for this output. */
  writes(to: string): boolean {
    const media = MEDIA[to];
    return !!media && media.encoders.every((e) => this.encoders.has(e));
  }

  /**
   * Makes a video (the frames, each shown for its time) or, for an audio format, silence as long as the animation. `frames` are PNG
   * files; they are listed in a file for ffmpeg's concat reader.
   */
  async encode(
    frames: Array<{ path: string; delayMs: number }>,
    to: string,
    output: string,
    opts: { width?: number; height?: number; fit?: ImageFit; timeoutMs: number; maxBytes: number },
  ): Promise<void> {
    const media = MEDIA[to]!;
    const dir = path.dirname(output);
    const total = frames.length === 1 ? 1000 : frames.reduce((n, f) => n + f.delayMs, 0);
    const seconds = Math.max(total, 100) / 1000;
    let args: string[];
    if (media.video) {
      const { writeFile } = await import('node:fs/promises');
      // Beside the frames, not beside the output: the output folder holds only what the visitor gets.
      const list = path.join(path.dirname(frames[0]!.path), 'frames.txt');
      const lines = frames.map((f, i) => `file '${f.path.replace(/'/g, "'\\''")}'\nduration ${(frames.length === 1 ? total : f.delayMs) / 1000}`);
      // The concat reader drops the last duration unless the last file is named again.
      lines.push(`file '${frames[frames.length - 1]!.path.replace(/'/g, "'\\''")}'`);
      await writeFile(list, lines.join('\n') + '\n');
      args = ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-vf', `${videoFilter(opts.width, opts.height, opts.fit)},format=yuv420p`, '-r', '25', '-an', ...media.args, '-threads', '2', output];
    } else {
      args = ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo', '-t', seconds.toFixed(3), ...media.args, '-threads', '2', output];
    }
    const { code, output: lines } = await run(this.bin!, args, { cwd: dir, timeoutMs: opts.timeoutMs, watch: { dir, maxBytes: opts.maxBytes }, env: bareEnv(dir) });
    const made = await files(dir, new RegExp(`${path.basename(output).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`));
    if (code !== 0 || made.length === 0) throw new ConvertError('ENGINE_FAILED', `ffmpeg could not make the ${to.toUpperCase()}${lines.length ? `: ${lines.slice(-1)[0]!.slice(0, 120)}` : '.'}`);
  }
}

// ---- GIMP: GIMP files (XCF) --------------------------------------------------------------------------------------------------

/**
 * GIMP itself, for GIMP files. ImageMagick reads only 8-bit RGB and greyscale XCF; GIMP 2.10 and 3 also save 16 and 32 bits and
 * indexed colour (ERR-0059), and only GIMP blends every layer mode as GIMP shows it. gimp-console runs without a window, fonts or
 * brushes (-i -d -f), merges the visible layers (hidden ones stay out, transparency stays) and writes a PNG, 16-bit when the file
 * is deeper than 8; the picture engine then makes the format asked for. It is given a copy named by us, never the visitor's name.
 */
export class Gimp {
  private bin: string | null = null;

  async detect(): Promise<string | null> {
    this.bin = process.env.GIMP_PATH || (await which('gimp-console-2.10')) || (await which('gimp-console'));
    if (!this.bin) return null;
    const line = await firstLine(this.bin, ['--version'], /GNU Image Manipulation Program|GIMP/i);
    if (!line) return (this.bin = null);
    return `gimp ${/(\d+\.\d+(?:\.\d+)?)/.exec(line)?.[1] ?? ''}`.trim();
  }

  /** Merges a GIMP file's visible layers into a PNG at `output`. */
  async flatten(input: string, output: string, opts: { home: string; timeoutMs: number; maxBytes: number }): Promise<void> {
    const scheme = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
    const script = `(let* ((image (car (gimp-xcf-load 0 ${scheme(input)} ${scheme(input)})))
       (layer (car (gimp-image-merge-visible-layers image CLIP-TO-IMAGE))))
  (file-png-save2 RUN-NONINTERACTIVE image layer ${scheme(output)} ${scheme(output)} 0 9 0 0 0 0 0 0 0)
  (gimp-image-delete image))`;
    const dir = path.dirname(output);
    // GIMP sizes its tile cache from the machine's memory, not the worker's limit: it gets 1.5 GB and swaps the rest to the job's folder.
    const gimpDir = path.join(opts.home, 'gimp');
    await mkdir(path.join(gimpDir, 'swap'), { recursive: true });
    await writeFile(path.join(gimpDir, 'gimprc'), `(tile-cache-size 1536M)\n(swap-path ${scheme(path.join(gimpDir, 'swap'))})\n(num-processors 2)\n`);
    const { output: lines } = await run(this.bin!, ['-i', '-d', '-f', '--no-shm', '-b', script, '-b', '(gimp-quit 0)'], {
      cwd: dir,
      timeoutMs: opts.timeoutMs,
      watch: { dir, maxBytes: opts.maxBytes },
      // GIMP keeps its settings and its tile swap in the home folder: the job's own.
      env: { ...bareEnv(opts.home), GIMP2_DIRECTORY: gimpDir },
    });
    const made = await stat(output).then((s) => s.size > 0, () => false);
    if (made) return;
    const said = lines.filter((l) => l.trim() && !/Gtk-WARNING|dbus|GEGL|babl|lcms|gimp-console.*: Using/i.test(l));
    // "Error while loading" / "XCF: …": the file is not a GIMP file GIMP can read.
    if (said.some((l) => /error while loading|xcf|could not open|not an xcf|failed to load|unsupported/i.test(l))) {
      throw new ConvertError('CORRUPT', 'The GIMP file could not be read: it is damaged, or made by a newer GIMP than this server has.');
    }
    throw new ConvertError('ENGINE_FAILED', `GIMP could not flatten the picture${said.length ? `: ${said.slice(-1)[0]!.slice(0, 120)}` : '.'}`);
  }
}
