import { execFile } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { IMAGE_PAIRS, coreReads, coreWrites, imagePair, outputsFor } from '@converter/shared';
import { Ghostscript } from './ghostscript.ts';
import { Djxl } from './jxl-dng.ts';
import { LibRaw } from './libraw.ts';
import { routeOf, type Need } from './plan.ts';
import { Ffmpeg, Gimp, Inkscape, LibreOffice, MuPdf, PsToEdit } from './tools.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
export const IMAGE_RUNNER = process.env.IMAGE_RUNNER_PATH ?? path.join(here, 'runner.ts');

/** What the picture process needs besides a bare environment when it runs inside the desktop app: to be Node, and where the WebAssembly is. */
export const runnerEnv = (): NodeJS.ProcessEnv =>
  process.env.IMAGE_RUNNER_PATH ? { ELECTRON_RUN_AS_NODE: '1', IMAGE_WASM_DIR: process.env.IMAGE_WASM_DIR } : {};

/** The tools that convert pictures on the server, and what they can do. */
export class ImageEngine {
  readonly ghostscript = new Ghostscript();
  readonly libraw = new LibRaw();
  /** libjxl's decoder, for DNG 1.7 files compressed with JPEG XL, which our LibRaw cannot read itself (ERR-0148). */
  readonly djxl = new Djxl();
  readonly mupdf = new MuPdf();
  readonly libreoffice = new LibreOffice();
  readonly inkscape = new Inkscape();
  readonly pstoedit = new PsToEdit();
  readonly ffmpeg = new Ffmpeg();
  readonly gimp = new Gimp();
  /** ImageMagick's version, or null when the WebAssembly module could not start. */
  magick: string | null = null;
  /** Whether the tracer (vtracer, WebAssembly) works. */
  tracer = false;
  gs: string | null = null;
  raw: string | null = null;
  jxl: string | null = null;
  versions: Record<'mupdf' | 'libreoffice' | 'inkscape' | 'pstoedit' | 'ffmpeg' | 'gimp', string | null> = { mupdf: null, libreoffice: null, inkscape: null, pstoedit: null, ffmpeg: null, gimp: null };

  async detect(): Promise<void> {
    try {
      const { stdout } = await promisify(execFile)(process.execPath, [IMAGE_RUNNER, '--probe'], { timeout: 30_000, env: { ...process.env, ...runnerEnv() } });
      const probe = JSON.parse(stdout.trim().split('\n').pop()!) as { version: string; tracer: boolean };
      this.magick = `wasm (${probe.version.split(' ').slice(0, 2).join(' ')})`;
      this.tracer = probe.tracer;
    } catch {
      this.magick = null;
      this.tracer = false;
    }
    this.gs = await this.ghostscript.detect();
    this.raw = await this.libraw.detect();
    this.jxl = await this.djxl.detect();
    this.versions.mupdf = await this.mupdf.detect();
    this.versions.libreoffice = await this.libreoffice.detect();
    this.versions.inkscape = await this.inkscape.detect();
    this.versions.pstoedit = await this.pstoedit.detect();
    this.versions.ffmpeg = await this.ffmpeg.detect();
    this.versions.gimp = await this.gimp.detect();
  }

  private has(need: Need): boolean {
    switch (need) {
      case 'libraw': return !!this.raw;
      case 'ghostscript': return !!this.gs;
      case 'mupdf': return !!this.versions.mupdf;
      case 'libreoffice': return !!this.versions.libreoffice;
      case 'inkscape': return !!this.versions.inkscape;
      case 'pstoedit': return !!this.versions.pstoedit;
      case 'ffmpeg': return !!this.versions.ffmpeg;
      case 'tracer': return this.tracer;
    }
  }

  /** Whether the installed tools can do this conversion. */
  can(from: string, to: string): boolean {
    if (!this.magick) return false;
    const { route, needs } = routeOf(from, to);
    if (!needs.every((n) => this.has(n))) return false;
    if (route === 'media') return this.ffmpeg.writes(to) && (from === 'gif' || from === 'webp');
    if (route === 'core') return coreReads(from) && coreWrites(to);
    if (route === 'raw' || route === 'postscript' || route === 'xps-pages') return coreWrites(to);
    return true;
  }

  /** Whether the installed tools can read this input format into at least some output. */
  reads(from: string): boolean {
    return outputsFor(from).some((to) => this.can(from, to));
  }

  /** The live pairs ("heic>jpg") these tools can do. */
  pairs(): string[] {
    return IMAGE_PAIRS.filter((p) => imagePair(p.from, p.to) && this.can(p.from, p.to)).map((p) => `${p.from}>${p.to}`);
  }
}
