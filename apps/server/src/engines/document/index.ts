import { access } from 'node:fs/promises';
import path from 'node:path';
import { DOCUMENT_PAIRS, documentPair } from '@converter/shared';
import type { ImageEngine } from '../image/index.ts';
import { routeOf, type Need } from './plan.ts';
import { Calibre, DjVu, Fontforge, Latex, Poppler, Pandoc, PyTools, WeasyPrint } from './tools.ts';

/** The tools that convert documents on the server, and what they can do. LibreOffice, Ghostscript, Inkscape and pstoedit are the picture engine's. */
export class DocumentEngine {
  readonly pandoc = new Pandoc();
  readonly poppler = new Poppler();
  readonly djvu = new DjVu();
  readonly weasyprint = new WeasyPrint();
  readonly latex = new Latex();
  readonly calibre = new Calibre();
  readonly fontforge = new Fontforge();
  readonly py = new PyTools();
  /** Which LibreOffice modules are installed. */
  office = { writer: false, calc: false, impress: false };
  versions: Record<'pandoc' | 'poppler' | 'djvu' | 'weasyprint' | 'latex' | 'calibre' | 'fontforge' | 'python' | 'office', string | null> = {
    pandoc: null, poppler: null, djvu: null, weasyprint: null, latex: null, calibre: null, fontforge: null, python: null, office: null,
  };

  readonly image: ImageEngine;

  constructor(image: ImageEngine) {
    this.image = image;
  }

  async detect(): Promise<void> {
    this.versions.pandoc = await this.pandoc.detect();
    this.versions.poppler = await this.poppler.detect();
    this.versions.djvu = await this.djvu.detect();
    this.versions.weasyprint = await this.weasyprint.detect();
    this.versions.latex = await this.latex.detect();
    this.versions.calibre = await this.calibre.detect();
    this.versions.fontforge = await this.fontforge.detect();
    this.versions.python = await this.py.detect();
    // The modules sit beside the program: a LibreOffice with only Draw cannot open a text document.
    const dir = await this.image.libreoffice.programDir();
    const has = async (lib: string) => !!dir && (await access(path.join(dir, lib)).then(() => true, () => false));
    const lib = (n: string) => (process.platform === 'darwin' ? `../Frameworks/lib${n}lo.dylib` : process.platform === 'win32' ? `${n}lo.dll` : `lib${n}lo.so`);
    this.office = { writer: await has(lib('sw')), calc: await has(lib('sc')), impress: await has(lib('sd')) };
    const modules = (Object.keys(this.office) as Array<keyof typeof this.office>).filter((m) => this.office[m]);
    this.versions.office = this.office.writer ? `libreoffice ${modules.join(', ')}` : null;
  }

  private has(need: Need): boolean {
    switch (need) {
      case 'writer': return this.office.writer && !!this.image.versions.libreoffice;
      case 'calc': return this.office.calc && !!this.image.versions.libreoffice;
      case 'impress': return this.office.impress && !!this.image.versions.libreoffice;
      case 'pandoc': return !!this.versions.pandoc;
      case 'poppler': return !!this.versions.poppler;
      case 'djvu': return !!this.versions.djvu;
      case 'weasyprint': return !!this.versions.weasyprint;
      case 'latex': return !!this.versions.latex;
      case 'calibre': return !!this.versions.calibre;
      case 'ghostscript': return !!this.image.gs;
      case 'inkscape': return !!this.image.versions.inkscape;
      case 'inkscape-dxf': return this.image.inkscape.dxf;
      case 'pstoedit': return !!this.image.versions.pstoedit;
      case 'pdf2docx': return this.py.modules.pdf2docx && this.py.modules.fitz;
      case 'pymupdf4llm': return this.py.modules.pymupdf4llm;
      case 'tables': return this.py.modules.fitz && this.py.modules.openpyxl;
      case 'slides': return this.py.modules.pptx;
      case 'magick': return !!this.image.magick;
      case 'ffmpeg': return !!this.image.versions.ffmpeg;
      case 'fontforge': return !!this.versions.fontforge;
      case 'mupdf': return !!this.image.versions.mupdf;
    }
  }

  /** Whether the installed tools can do this conversion. */
  can(from: string, to: string): boolean {
    const plan = routeOf(from, to);
    // Audio also needs the encoder of the output (an ffmpeg without libopus cannot write Opus).
    return !!plan && plan.needs.every((need) => this.has(need)) && (plan.route !== 'audio' || this.image.ffmpeg.audioWrites(to)) && (plan.route !== 'video' || this.image.ffmpeg.videoWrites(to));
  }

  /** Whether the installed tools can read this input format into at least some output. */
  reads(from: string): boolean {
    return DOCUMENT_PAIRS.some((p) => p.from === from && documentPair(p.from, p.to) && this.can(p.from, p.to));
  }

  /** The live pairs ("docx>pdf") these tools can do. */
  pairs(): string[] {
    return DOCUMENT_PAIRS.filter((p) => documentPair(p.from, p.to) && this.can(p.from, p.to)).map((p) => `${p.from}>${p.to}`);
  }
}
