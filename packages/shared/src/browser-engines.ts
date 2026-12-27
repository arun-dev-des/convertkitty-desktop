import { documentPair, imageInBrowser, documentInBrowser, pairOf } from './catalog.ts';

/**
 * The engines that let the site convert without a server, and which of them, one after another, do a conversion. They are only offered by the
 * static build of the site (STATIC_SITE=1): LibreOffice needs a cross-origin isolated page, which the server's pages are not.
 *
 * office:      LibreOffice (writer, calc, impress, draw)     ghostscript: PostScript, EPS and old Illustrator files
 * mupdf:       PDF, e-books and comics to PDF or a drawing of the page  raw: LibRaw, camera photos
 * book:        calibre's converter, on Python                font: fontTools, on Python
 * site:        what the site already does in the browser (pictures of a PDF's pages, picture formats)
 */
export type BrowserEngine = 'office' | 'ghostscript' | 'mupdf' | 'raw' | 'book' | 'font' | 'site';
export interface EngineStep {
  engine: BrowserEngine;
  to: string;
  /** What the file is given to this step as, when that is not what the last step made: a CBR is a RAR, and the ZIP made of it a CBZ. */
  from?: string;
}

const WRITER = ['doc', 'docm', 'docx', 'dot', 'dotx', 'odt', 'rtf'];
const CALC = ['csv', 'ods', 'xls', 'xlsm', 'xlsx'];
const IMPRESS = ['key', 'odp', 'pot', 'potx', 'pps', 'ppsx', 'ppt', 'pptm', 'pptx'];
const DRAW = ['cdr', 'emf', 'odg', 'pub', 'svg', 'svgz', 'vsd', 'wmf'];
/** What LibreOffice saves each kind of document as. */
const SAVES: Array<[inputs: string[], outputs: string[]]> = [
  [WRITER, ['doc', 'docx', 'odt', 'pdf', 'rtf', 'txt']],
  [CALC, ['csv', 'html', 'ods', 'pdf', 'xls', 'xlsx']],
  [IMPRESS, ['odp', 'pdf', 'ppt', 'pptx']],
  [DRAW, ['pdf', 'svg']],
];
const POSTSCRIPT = ['ai', 'eps', 'ps'];
/** What MuPDF opens itself; other books become an EPUB first. */
const MUPDF_READS = ['cbz', 'epub', 'fb2', 'mobi'];
const BOOKS_READ = ['azw', 'azw3', 'cbz', 'docx', 'epub', 'fb2', 'fbz', 'htm', 'html', 'htmlz', 'mobi', 'odt', 'pdb', 'prc', 'rb', 'rtf', 'tcr', 'txt', 'txtz'];
const BOOKS_WRITE = ['azw3', 'epub', 'lrf', 'mobi', 'oeb', 'pdb', 'rtf', 'txt'];
const RAW = ['3fr', 'arw', 'cr2', 'cr3', 'crw', 'dcr', 'dng', 'erf', 'mos', 'mrw', 'nef', 'orf', 'pef', 'raf', 'raw', 'rw2'];
const FONTS = ['eot', 'otf', 'ttf', 'woff', 'woff2'];
/** What is made from a PDF, and by which engine. */
const FROM_PDF: Record<string, BrowserEngine> = { eps: 'ghostscript', ps: 'ghostscript', dxf: 'mupdf', emf: 'mupdf', svg: 'mupdf', wmf: 'mupdf', html: 'mupdf' };

const inSite = (from: string, to: string) => imageInBrowser(from, to) || documentInBrowser(from, to);

function toPdf(from: string): EngineStep[] | null {
  if (from === 'pdf') return [];
  if (POSTSCRIPT.includes(from)) return [{ engine: 'ghostscript', to: 'pdf' }];
  if (MUPDF_READS.includes(from)) return [{ engine: 'mupdf', to: 'pdf' }];
  if (SAVES.some(([inputs]) => inputs.includes(from))) return [{ engine: 'office', to: 'pdf' }];
  if (BOOKS_READ.includes(from)) return [{ engine: 'book', to: 'epub' }, { engine: 'mupdf', to: 'pdf' }];
  return null;
}

/** The engines that make `to` from `from`, in order; null when the site has none (or already converts the pair in the browser). */
export function enginePlan(from: string, to: string): EngineStep[] | null {
  if (!pairOf(from, to) && !documentPair(from, to)) return null;
  if (inSite(from, to)) return null;
  if (from === 'cbr') {
    const [first, ...rest] = enginePlan('cbz', to) ?? [];
    return first ? [{ engine: 'site', from: 'rar', to: 'zip' }, { ...first, from: 'cbz' }, ...rest] : null;
  }
  if (FONTS.includes(from) && (FONTS.includes(to) || to === 'svg')) return [{ engine: 'font', to }];
  if (RAW.includes(from)) {
    if (to === 'png') return [{ engine: 'raw', to }];
    return inSite('png', to) ? [{ engine: 'raw', to: 'png' }, { engine: 'site', to }] : null;
  }
  if (BOOKS_READ.includes(from) && BOOKS_WRITE.includes(to) && !(WRITER.includes(from) && ['rtf', 'txt'].includes(to))) return [{ engine: 'book', to }];
  if (SAVES.some(([inputs, outputs]) => inputs.includes(from) && outputs.includes(to))) return [{ engine: 'office', to }];
  // Markdown and web pages become Word documents in the site already, and Word documents become Markdown there.
  if (['md', 'html', 'txt'].includes(from) && ['doc', 'odt', 'rtf', 'pdf'].includes(to) && !(from !== 'md' && to === 'pdf')) return [{ engine: 'site', to: 'docx' }, { engine: 'office', to }];
  if (from === 'md' && inSite('pdf', to)) return [{ engine: 'site', to: 'docx' }, { engine: 'office', to: 'pdf' }, { engine: 'site', to }];
  if (to === 'md' && WRITER.includes(from)) return [{ engine: 'office', to: 'docx' }, { engine: 'site', to }];
  if (from === 'pdf' && BOOKS_WRITE.includes(to) && to !== 'rtf') return [{ engine: 'mupdf', to: 'html' }, { engine: 'book', to }];
  const pdf = toPdf(from);
  if (!pdf) return null;
  if (to === 'pdf') return pdf;
  if (FROM_PDF[to]) return [...pdf, { engine: FROM_PDF[to], to }];
  return inSite('pdf', to) ? [...pdf, { engine: 'site', to }] : null;
}

/** Engines that only work on a cross-origin isolated page (they use threads). */
export const needsIsolation = (plan: readonly EngineStep[]) => plan.some((s) => s.engine === 'office');
