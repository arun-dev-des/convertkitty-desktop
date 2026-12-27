import { getImageFormat } from '@converter/shared';

/** The tools a conversion needs. `tracer` is vtracer, which runs inside the picture process. */
export type Need = 'libraw' | 'ghostscript' | 'mupdf' | 'libreoffice' | 'inkscape' | 'pstoedit' | 'ffmpeg' | 'tracer';

/** How a conversion is done. */
export type Route =
  /** The picture process does it all (and a tracer, for SVG). */
  | 'core'
  /** LibRaw develops the RAW file, then the picture process. */
  | 'raw'
  /** Ghostscript draws the PostScript pages, then the picture process. */
  | 'postscript'
  /** Ghostscript writes the PostScript pages as PDF itself, keeping text and drawings. */
  | 'postscript-pdf'
  /** Ghostscript rewrites the first page as PDF, then Inkscape makes SVG, EMF or WMF. */
  | 'postscript-vector'
  /** Ghostscript rewrites the first page as plain PostScript, then pstoedit makes DXF. */
  | 'postscript-dxf'
  /** MuPDF draws the XPS pages, then the picture process. */
  | 'xps-pages'
  /** MuPDF converts the XPS to PDF, SVG or HTML itself. */
  | 'xps-direct'
  /** LibreOffice converts the drawing or publication. */
  | 'office'
  /** The picture process takes the animation apart, ffmpeg makes the video or audio. */
  | 'media';

export const MEDIA_FORMATS = ['mp4', 'webm', 'mov', 'mkv', 'avi', 'flv', 'wmv', 'mp3', 'aac', 'm4a', 'wav', 'flac', 'aiff', 'wma'];

export function routeOf(from: string, to: string): { route: Route; needs: Need[] } {
  if (MEDIA_FORMATS.includes(to)) return { route: 'media', needs: ['ffmpeg'] };
  if (from === 'odg' || from === 'pub') return { route: 'office', needs: ['libreoffice'] };
  if (from === 'xps') return ['pdf', 'svg', 'html'].includes(to) ? { route: 'xps-direct', needs: ['mupdf'] } : { route: 'xps-pages', needs: ['mupdf'] };
  if (from === 'eps' || from === 'ps') {
    if (['svg', 'emf', 'wmf'].includes(to)) return { route: 'postscript-vector', needs: ['ghostscript', 'inkscape'] };
    if (to === 'dxf') return { route: 'postscript-dxf', needs: ['ghostscript', 'pstoedit'] };
    if (to === 'pdf') return { route: 'postscript-pdf', needs: ['ghostscript'] };
    return { route: 'postscript', needs: ['ghostscript'] };
  }
  if (getImageFormat(from)?.group === 'raw') return { route: 'raw', needs: ['libraw'] };
  return { route: 'core', needs: to === 'svg' ? ['tracer'] : [] };
}
