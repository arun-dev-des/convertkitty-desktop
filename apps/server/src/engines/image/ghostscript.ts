import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { ConvertError, DEFAULT_DPI, MAX_PAGES } from '@converter/shared';
import { run, which } from '../../exec.ts';

/**
 * Ghostscript draws PostScript pages. ImageMagick's own PostScript coders are never used (and are not in the WebAssembly build);
 * we run `gs` ourselves, one PNG per page, and hand those to ImageMagick. Ghostscript is AGPL: it is installed unmodified and
 * runs as a separate process.
 */
export class Ghostscript {
  private bin: string | null = null;

  /** Whether `gs` was found by detect(). */
  get available(): boolean {
    return this.bin !== null;
  }

  async detect(): Promise<string | null> {
    this.bin = process.env.GS_PATH || (await which('gs'));
    if (!this.bin) return null;
    try {
      const { output } = await run(this.bin, ['--version'], { timeoutMs: 5000 });
      const version = output.find((l) => /^\d+\.\d+/.test(l));
      if (!version) throw new Error('not Ghostscript');
      return `ghostscript ${version.trim()}`;
    } catch {
      this.bin = null;
      return null;
    }
  }

  /**
   * Draws every page of `input` into `outDir` as page-0001.png…, in order, and returns their paths. `eps` crops the page to the
   * picture's own bounding box, as EPS files expect. The folder is watched: a page that draws far too large is stopped.
   */
  async draw(input: string, outDir: string, opts: { dpi?: number; eps: boolean; timeoutMs: number; maxBytes: number }): Promise<string[]> {
    const args = [
      '-dSAFER', // the file system is off limits to the PostScript program, apart from the input and the output pages
      '-dBATCH',
      '-dNOPAUSE',
      '-dQUIET',
      '-dNOPROMPT',
      '-sDEVICE=png16m',
      '-dTextAlphaBits=4',
      '-dGraphicsAlphaBits=4',
      `-r${opts.dpi ?? DEFAULT_DPI}`,
      `-dLastPage=${MAX_PAGES}`,
      ...(opts.eps ? ['-dEPSCrop'] : []),
      `-sOutputFile=${path.join(outDir, 'page-%04d.png')}`,
      '--',
      input,
    ];
    const { code, output } = await run(this.bin!, args, {
      cwd: outDir,
      timeoutMs: opts.timeoutMs,
      watch: { dir: outDir, maxBytes: opts.maxBytes },
      env: { PATH: process.env.PATH ?? '', HOME: outDir, LANG: 'C.UTF-8' },
    });
    const pages = (await readdir(outDir)).filter((n) => /^page-\d{4}\.png$/.test(n)).sort();
    if (pages.length === 0) {
      if (code === 0) throw new ConvertError('EMPTY_ARCHIVE', 'The file has no pages to draw.');
      throw new ConvertError('CORRUPT', `The PostScript file could not be drawn${output.length ? `: ${output.slice(-2).join(' ').slice(0, 160)}` : '.'}`);
    }
    // A failure after some pages were drawn (a damaged tail) still gives the pages that worked.
    return pages.map((n) => path.join(outDir, n));
  }

  /**
   * Rewrites the first page as a PDF or as plain PostScript, with -dSAFER. The result holds only what the page draws, no program, so
   * tools that run PostScript less carefully (pstoedit) or parse it (Inkscape) are given that instead of the user's file.
   */
  async rewrite(input: string, output: string, opts: { device: 'pdfwrite' | 'ps2write'; eps: boolean; timeoutMs: number; maxBytes: number }): Promise<void> {
    const dir = path.dirname(output);
    const { code, output: lines } = await run(
      this.bin!,
      ['-dSAFER', '-dBATCH', '-dNOPAUSE', '-dQUIET', '-dNOPROMPT', `-sDEVICE=${opts.device}`, '-dFirstPage=1', '-dLastPage=1', ...(opts.eps ? ['-dEPSCrop'] : []), `-sOutputFile=${output}`, '--', input],
      { cwd: dir, timeoutMs: opts.timeoutMs, watch: { dir, maxBytes: opts.maxBytes }, env: { PATH: process.env.PATH ?? '', HOME: dir, LANG: 'C.UTF-8' } },
    );
    const { stat } = await import('node:fs/promises');
    const size = await stat(output).then((s) => s.size, () => 0);
    if (size === 0) throw new ConvertError('CORRUPT', `The PostScript file could not be read${code !== 0 && lines.length ? `: ${lines.slice(-2).join(' ').slice(0, 160)}` : '.'}`);
  }

  /**
   * Writes the PostScript as a PDF (pdfwrite), every page up to MAX_PAGES, with -dSAFER: text stays text (or becomes shapes,
   * with textToPath) and drawings stay drawings. An EPS is cropped to its bounding box.
   */
  async toPdf(input: string, output: string, opts: { eps: boolean; textToPath?: boolean; timeoutMs: number; maxBytes: number }): Promise<void> {
    const dir = path.dirname(output);
    const { code, output: lines } = await run(
      this.bin!,
      ['-dSAFER', '-dBATCH', '-dNOPAUSE', '-dQUIET', '-dNOPROMPT', '-sDEVICE=pdfwrite', `-dLastPage=${MAX_PAGES}`, ...(opts.eps ? ['-dEPSCrop'] : []), ...(opts.textToPath ? ['-dNoOutputFonts'] : []), `-sOutputFile=${output}`, '--', input],
      { cwd: dir, timeoutMs: opts.timeoutMs, watch: { dir, maxBytes: opts.maxBytes }, env: { PATH: process.env.PATH ?? '', HOME: dir, LANG: 'C.UTF-8' } },
    );
    const { stat } = await import('node:fs/promises');
    const size = await stat(output).then((s) => s.size, () => 0);
    if (size === 0) throw new ConvertError('CORRUPT', `The PostScript file could not be read${code !== 0 && lines.length ? `: ${lines.slice(-2).join(' ').slice(0, 160)}` : '.'}`);
  }

  /**
   * Draws the first page of an EPS as an 8-bit colour TIFF (LZW), cropped to its bounding box, for the preview stored with EPS results
   * (eps-preview.ts). Returns false when nothing was drawn.
   */
  async epsPreview(input: string, output: string, opts: { dpi: number; timeoutMs: number; maxBytes: number }): Promise<boolean> {
    const dir = path.dirname(output);
    await run(
      this.bin!,
      ['-dSAFER', '-dBATCH', '-dNOPAUSE', '-dQUIET', '-dNOPROMPT', '-sDEVICE=tiff24nc', '-sCompression=lzw', '-dTextAlphaBits=4', '-dGraphicsAlphaBits=4', `-r${opts.dpi}`, '-dEPSCrop', '-dFirstPage=1', '-dLastPage=1', `-sOutputFile=${output}`, '--', input],
      { cwd: dir, timeoutMs: opts.timeoutMs, watch: { dir, maxBytes: opts.maxBytes }, env: { PATH: process.env.PATH ?? '', HOME: dir, LANG: 'C.UTF-8' } },
    );
    const { stat } = await import('node:fs/promises');
    return stat(output).then((s) => s.size > 0, () => false);
  }

  /** Draws the first page of an EPS as an 8-bit grey PGM, cropped to its bounding box (one plate of a DCS file, dcs.ts). */
  async drawGray(input: string, output: string, opts: { dpi: number; timeoutMs: number; maxBytes: number }): Promise<Buffer> {
    const dir = path.dirname(output);
    await run(
      this.bin!,
      ['-dSAFER', '-dBATCH', '-dNOPAUSE', '-dQUIET', '-dNOPROMPT', '-sDEVICE=pgmraw', `-r${opts.dpi}`, '-dEPSCrop', '-dFirstPage=1', '-dLastPage=1', `-sOutputFile=${output}`, '--', input],
      { cwd: dir, timeoutMs: opts.timeoutMs, watch: { dir, maxBytes: opts.maxBytes }, env: { PATH: process.env.PATH ?? '', HOME: dir, LANG: 'C.UTF-8' } },
    );
    const { readFile } = await import('node:fs/promises');
    return readFile(output);
  }

  /** Writes a PDF as an XPS document (xpswrite), with -dSAFER. */
  async toXps(input: string, output: string, opts: { timeoutMs: number; maxBytes: number }): Promise<void> {
    const dir = path.dirname(output);
    const { code, output: lines } = await run(
      this.bin!,
      ['-dSAFER', '-dBATCH', '-dNOPAUSE', '-dQUIET', '-dNOPROMPT', '-sDEVICE=xpswrite', `-sOutputFile=${output}`, '--', input],
      { cwd: dir, timeoutMs: opts.timeoutMs, watch: { dir, maxBytes: opts.maxBytes }, env: { PATH: process.env.PATH ?? '', HOME: dir, LANG: 'C.UTF-8' } },
    );
    const { stat } = await import('node:fs/promises');
    const size = await stat(output).then((s) => s.size, () => 0);
    if (size === 0) throw new ConvertError('ENGINE_FAILED', `The document could not be written as XPS${code !== 0 && lines.length ? `: ${lines.slice(-2).join(' ').slice(0, 160)}` : '.'}`);
  }
}
