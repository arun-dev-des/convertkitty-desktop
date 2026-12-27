/**
 * A look inside a CorelDRAW X4+ file before Inkscape opens it. Those files are ZIP archives, and the pictures placed in the drawing
 * are kept together in content/data/Bitmaps.dat. libcdr turns every picture into base64 text inside the SVG it gives Inkscape, so
 * memory grows about nine times the pictures' size: 611 MB of pictures took Inkscape past 5.5 GB and the memory guard stopped it
 * after 36 seconds (ERR-0041). Such a file is refused at once instead, with the reason.
 */
import { zipDirectory } from '../../zip-directory.ts';

/** The most picture data (unpacked) a CorelDRAW file may carry; about 2.7 GB of memory in Inkscape. */
export const CDR_MAX_PICTURE_BYTES = 300 * 1024 * 1024;

/**
 * The unpacked size of the pictures in a CorelDRAW ZIP file (every entry named Bitmaps.dat), or 0 when the file is not a ZIP (CorelDRAW X3
 * and older are RIFF files) or its directory can't be read (Inkscape then says what is wrong). Only the ZIP's directory is read.
 */
export async function cdrPictureBytes(file: string): Promise<number> {
  const entries = (await zipDirectory(file)) ?? [];
  return entries.filter((e) => /(^|\/)bitmaps\.dat$/i.test(e.name)).reduce((n, e) => n + e.unpacked, 0);
}

/** Why a CorelDRAW file is refused before Inkscape opens it, or undefined. */
export async function cdrProblem(file: string): Promise<string | undefined> {
  const pictures = await cdrPictureBytes(file);
  if (pictures <= CDR_MAX_PICTURE_BYTES) return undefined;
  const mb = (n: number) => Math.round(n / 1024 / 1024);
  return `The drawing holds ${mb(pictures)} MB of pictures, more than the ${mb(CDR_MAX_PICTURE_BYTES)} MB a CorelDRAW file can carry here: opening it would need more memory than the server has. Make the pictures smaller in CorelDRAW (Bitmaps > Resample), or export the drawing to PDF there.`;
}

/**
 * What a visitor is told when Inkscape's CorelDRAW reader (libcdr) can't read the file at all: most such files open in CorelDRAW, which can
 * save them again in a form that can be read (ERR-0056: a CorelDRAW X3 file with zero size fields and 92 MB outside its structure).
 */
export const CDR_UNREADABLE =
  'The drawing could not be read. If it opens in CorelDRAW, save it again (File > Save As, CorelDRAW X4 or later) or export it to PDF there, and try that file.';

/** What a visitor is told when the memory guard stopped Inkscape on a CorelDRAW drawing under the picture limit (ERR-0103): the same file fails again. */
export const CDR_OUT_OF_MEMORY =
  'This drawing needs more memory than the server has, and trying again will not help. Make its pictures smaller in CorelDRAW (Bitmaps > Resample), or export the drawing to PDF there, and try that file.';
