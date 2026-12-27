import { documentPair, getDocumentFormat } from '@converter/shared';

/** The tools a document conversion needs. `magick` is the picture engine (ImageMagick as WebAssembly), which makes the pictures of pages. */
export type Need =
  | 'writer'
  | 'calc'
  | 'impress'
  | 'pandoc'
  | 'poppler'
  | 'djvu'
  | 'weasyprint'
  | 'latex'
  | 'calibre'
  | 'ghostscript'
  | 'inkscape'
  | 'pstoedit'
  | 'pdf2docx'
  | 'pymupdf4llm'
  | 'tables'
  | 'slides'
  | 'magick'
  | 'ffmpeg'
  | 'inkscape-dxf'
  | 'fontforge'
  | 'mupdf';

/** How a conversion is done. */
export type Route =
  /** LibreOffice converts the document: DOC, DOCX, ODT, RTF, HTML, TXT or PDF. */
  | 'lo'
  /** LibreOffice makes a PDF, poppler draws its pages, the picture engine makes JPG or PNG. */
  | 'lo-raster'
  /** LibreOffice makes a PDF, Ghostscript turns it into XPS. */
  | 'lo-xps'
  /** (LibreOffice makes a DOCX,) pandoc makes Markdown. */
  | 'lo-md'
  /** pandoc between text and markup formats (and Word, ODT and RTF). */
  | 'pandoc'
  /** Plain text is already Markdown. */
  | 'text-copy'
  /** pandoc makes a DOCX, LibreOffice makes the old DOC. */
  | 'pandoc-lo'
  /** (pandoc makes HTML,) WeasyPrint makes a PDF. */
  | 'web-pdf'
  /** …and poppler draws its pages, the picture engine makes JPG or PNG. */
  | 'web-raster'
  /** pdfTeX. */
  | 'latex'
  /** calibre makes the e-book (from a DOCX that LibreOffice made, for Pages). */
  | 'calibre'
  /** A comic book's pages, as they are, one per page of a PDF (MuPDF); see comic.ts. */
  | 'comic-pdf'
  | 'djvu'
  | 'pdf-raster'
  | 'pdf-text'
  | 'pdf-html'
  | 'pdf-ps'
  /** A file for each page, as EPS or SVG. */
  | 'pdf-pages'
  /** Ghostscript cleans the first page, Inkscape makes EMF or WMF. */
  | 'pdf-vector'
  | 'pdf-dxf'
  | 'pdf-docx'
  /** pdf2docx, then LibreOffice makes DOC or RTF. */
  | 'pdf-office'
  | 'pdf-md'
  | 'pdf-xlsx'
  | 'pdf-xls'
  | 'pdf-pptx'
  | 'pdf-ppt'
  /** Calc saves every sheet of a spreadsheet as its own CSV file (one file for one sheet, else a ZIP). */
  | 'lo-csv'
  /** LibreOffice makes a PDF of the slides, and then the PDF is converted as in the route of the same name without "lo-": */
  | 'lo-pdf-vector'
  | 'lo-pdf-pages'
  | 'lo-pdf-html'
  | 'lo-pdf-md'
  | 'lo-pdf-text'
  /** ffmpeg turns one audio format into another. */
  | 'audio'
  /** Inkscape draws a drawing as SVG, PDF, EPS, PS, EMF, WMF or DXF. */
  | 'vector'
  /** …or as a PNG, which the picture engine makes into JPG, GIF, WebP, AVIF, BMP, ICO, TIFF or PSD. */
  | 'vector-raster'
  /** FontForge turns one font into another (and an SVG font into a font file). */
  | 'font'
  /** ffmpeg turns a video into another video format, or into an animated GIF or WebP. */
  | 'video';

/** The formats LibreOffice opens as text documents. */
export const OFFICE_INPUTS = ['abw', 'doc', 'docm', 'docx', 'dot', 'dotx', 'hwp', 'lwp', 'odt', 'pages', 'rtf', 'wpd', 'wps', 'zabw'];
/** What LibreOffice writes for the text documents. */
export const OFFICE_OUTPUTS = ['doc', 'docx', 'odt', 'rtf', 'html', 'txt', 'pdf'];
export const RASTER_OUTPUTS = ['avif', 'bmp', 'gif', 'ico', 'jpg', 'png', 'psd', 'tiff', 'webp'];
export const EBOOK_OUTPUTS = ['epub', 'mobi', 'azw3', 'lrf', 'oeb', 'pdb'];
/** What calibre writes besides e-books. */
export const EBOOK_DOCUMENT_OUTPUTS = ['pdf', 'rtf', 'txt'];
/** The inputs calibre reads (Pages first goes through LibreOffice). */
export const CALIBRE_INPUTS = ['docx', 'html', 'odt', 'rtf', 'txt', 'pdf'];
const MARKUP_INPUTS = ['html', 'md', 'rst', 'tex', 'txt'];

/** What LibreOffice writes for spreadsheets (Calc) and for presentations (Impress), besides PDF. */
export const CALC_OUTPUTS = ['xls', 'xlsx', 'ods', 'html'];
export const IMPRESS_OUTPUTS = ['ppt', 'pptx', 'odp'];

/** Spreadsheets (Calc) and presentations (Impress): LibreOffice opens them, and some outputs go through a PDF of the pages. */
function officeRoute(from: string, to: string, app: 'calc' | 'impress'): { route: Route; needs: Need[] } | null {
  if (to === 'pdf') return { route: 'lo', needs: [app] };
  if (to === 'jpg' || to === 'png') return { route: 'lo-raster', needs: [app, 'poppler', 'magick'] };
  if (to === 'xps') return { route: 'lo-xps', needs: [app, 'ghostscript'] };
  if (app === 'calc') {
    if (to === 'csv') return { route: 'lo-csv', needs: ['calc'] };
    if (CALC_OUTPUTS.includes(to)) return { route: 'lo', needs: ['calc'] };
    return null;
  }
  if (IMPRESS_OUTPUTS.includes(to)) return { route: 'lo', needs: ['impress'] };
  switch (to) {
    case 'emf': return { route: 'lo-pdf-vector', needs: ['impress', 'ghostscript', 'inkscape'] };
    case 'eps': return { route: 'lo-pdf-pages', needs: ['impress', 'poppler'] };
    case 'html': return { route: 'lo-pdf-html', needs: ['impress', 'poppler'] };
    case 'md': return { route: 'lo-pdf-md', needs: ['impress', 'pymupdf4llm'] };
    case 'txt': return { route: 'lo-pdf-text', needs: ['impress', 'poppler'] };
  }
  return null;
}

/** The route of a conversion and the tools it needs, or null when there is none (the pair is not built). */
export function routeOf(from: string, to: string): { route: Route; needs: Need[] } | null {
  if (!documentPair(from, to)) return null;
  const raster = RASTER_OUTPUTS.includes(to);

  if (from === 'djvu') return to === 'pdf' ? { route: 'djvu', needs: ['djvu'] } : null;

  if (from === 'pdf') {
    if (raster) return { route: 'pdf-raster', needs: ['poppler', 'magick'] };
    if (EBOOK_OUTPUTS.includes(to)) return { route: 'calibre', needs: ['calibre'] };
    switch (to) {
      case 'txt': return { route: 'pdf-text', needs: ['poppler'] };
      case 'html': return { route: 'pdf-html', needs: ['poppler'] };
      case 'ps': return { route: 'pdf-ps', needs: ['poppler'] };
      case 'eps':
      case 'svg': return { route: 'pdf-pages', needs: ['poppler'] };
      case 'emf':
      case 'wmf': return { route: 'pdf-vector', needs: ['ghostscript', 'inkscape'] };
      case 'dxf': return { route: 'pdf-dxf', needs: ['ghostscript', 'pstoedit'] };
      case 'docx': return { route: 'pdf-docx', needs: ['pdf2docx'] };
      case 'doc':
      case 'rtf': return { route: 'pdf-office', needs: ['pdf2docx', 'writer'] };
      case 'md': return { route: 'pdf-md', needs: ['pymupdf4llm'] };
      case 'xlsx': return { route: 'pdf-xlsx', needs: ['tables'] };
      case 'xls': return { route: 'pdf-xls', needs: ['tables', 'calc'] };
      case 'pptx': return { route: 'pdf-pptx', needs: ['slides', 'poppler'] };
      case 'ppt': return { route: 'pdf-ppt', needs: ['slides', 'poppler', 'impress'] };
    }
    return null;
  }

  // Fonts: FontForge reads and writes all five, reads SVG fonts (the vector group's SVG) and writes them.
  const fromGroup = getDocumentFormat(from)?.group;
  const toGroup = getDocumentFormat(to)?.group;
  if ((fromGroup === 'font' && (toGroup === 'font' || to === 'svg')) || (from === 'svg' && toGroup === 'font')) return { route: 'font', needs: ['fontforge'] };
  if (fromGroup === 'font') return null;

  // Vector graphics: Inkscape draws them (an SVG after it has been made safe), and the picture engine makes the pictures of the drawing.
  if (getDocumentFormat(from)?.group === 'vector') {
    if (to === 'dxf') return { route: 'vector', needs: ['inkscape', 'inkscape-dxf'] };
    if (['svg', 'pdf', 'eps', 'ps', 'emf', 'wmf'].includes(to)) return { route: 'vector', needs: ['inkscape'] };
    if (RASTER_OUTPUTS.includes(to) || to === 'png') return { route: 'vector-raster', needs: ['inkscape', 'magick'] };
    return null;
  }

  // Video: ffmpeg reads them all; the seven formats CloudConvert writes are the videos below, plus animated GIF and WebP and the sound as audio.
  if (fromGroup === 'video') {
    if (toGroup === 'audio') return { route: 'audio', needs: ['ffmpeg'] };
    if (toGroup === 'video' || to === 'gif' || to === 'webp') return { route: 'video', needs: ['ffmpeg'] };
    return null;
  }

  // Audio: ffmpeg reads every format and writes the seven CloudConvert offers (a pair is only offered when the encoder is installed: `Ffmpeg.audioWrites`).
  if (getDocumentFormat(from)?.group === 'audio') return getDocumentFormat(to)?.group === 'audio' ? { route: 'audio', needs: ['ffmpeg'] } : null;

  // A comic book to PDF: its pictures become the pages as they are (ERR-0039). A collection of comics (CBC) stays with calibre.
  if ((from === 'cbz' || from === 'cbr') && to === 'pdf') return { route: 'comic-pdf', needs: ['mupdf'] };
  // An e-book: calibre reads every format and writes the e-book formats, PDF, RTF and text.
  if (getDocumentFormat(from)?.group === 'ebook') return [...EBOOK_OUTPUTS, ...EBOOK_DOCUMENT_OUTPUTS].includes(to) ? { route: 'calibre', needs: ['calibre'] } : null;

  if (EBOOK_OUTPUTS.includes(to)) {
    if (!CALIBRE_INPUTS.includes(from) && from !== 'pages') return null;
    return { route: 'calibre', needs: from === 'pages' ? ['calibre', 'writer'] : ['calibre'] };
  }

  const group = getDocumentFormat(from)?.group;
  if (group === 'spreadsheet' || group === 'presentation') return officeRoute(from, to, group === 'spreadsheet' ? 'calc' : 'impress');

  if (OFFICE_INPUTS.includes(from)) {
    if (OFFICE_OUTPUTS.includes(to)) return { route: 'lo', needs: ['writer'] };
    if (to === 'jpg' || to === 'png') return { route: 'lo-raster', needs: ['writer', 'poppler', 'magick'] };
    if (to === 'xps') return { route: 'lo-xps', needs: ['writer', 'ghostscript'] };
    if (to === 'md') return { route: 'lo-md', needs: from === 'docx' || from === 'odt' ? ['pandoc'] : ['writer', 'pandoc'] };
    return null;
  }

  if (MARKUP_INPUTS.includes(from)) {
    const pandocIn = from === 'html' || from === 'md' || from === 'rst' || from === 'tex';
    if (from === 'tex' && to === 'pdf') return { route: 'latex', needs: ['latex'] };
    if (from === 'txt' && to === 'md') return { route: 'text-copy', needs: [] };
    if (to === 'pdf') return { route: 'web-pdf', needs: pandocIn && from !== 'html' ? ['pandoc', 'weasyprint'] : ['weasyprint'] };
    if (to === 'jpg' || to === 'png') return { route: 'web-raster', needs: from === 'md' ? ['pandoc', 'weasyprint', 'poppler', 'magick'] : ['weasyprint', 'poppler', 'magick'] };
    if (to === 'doc') return { route: 'pandoc-lo', needs: ['pandoc', 'writer'] };
    return { route: 'pandoc', needs: ['pandoc'] };
  }
  return null;
}
