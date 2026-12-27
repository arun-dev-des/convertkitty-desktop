import type { ImageFormat, ImageMagicFamily } from './images.ts';

/** Bytes needed from the start of an image for sniffImageMagic() to see every signature it knows. */
export const IMAGE_MAGIC_BYTES = 64;

const startsWith = (b: Uint8Array, sig: number[], offset = 0) =>
  b.length >= offset + sig.length && sig.every((v, i) => b[offset + i] === v);
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
const text = (b: Uint8Array, offset: number, length: number) => String.fromCharCode(...b.subarray(offset, offset + length));

/** The ISO base media brands of HEIC/HEIF files; "mif1" and "msf1" are shared with AVIF, so they say nothing. */
const HEIF_BRANDS = new Set(['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'hevm', 'hevs']);

/** Identifies an image's signature family from its leading bytes, or undefined when unrecognised (RAW files, TGA, SVG…). */
export function sniffImageMagic(b: Uint8Array): ImageMagicFamily | undefined {
  if (startsWith(b, [0xff, 0xd8, 0xff])) return 'jpeg';
  if (startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  if (startsWith(b, ascii('GIF87a')) || startsWith(b, ascii('GIF89a'))) return 'gif';
  if (startsWith(b, ascii('RIFF')) && startsWith(b, ascii('WEBP'), 8)) return 'webp';
  if (startsWith(b, ascii('BM')) && b.length > 14) return 'bmp';
  if (startsWith(b, ascii('8BPS'))) return 'psd';
  if (startsWith(b, ascii('icns'))) return 'icns';
  if (startsWith(b, ascii('gimp xcf'))) return 'xcf';
  if (startsWith(b, [0x00, 0x00, 0x01, 0x00])) return 'ico';
  if (startsWith(b, [0x49, 0x49, 0x2a, 0x00]) || startsWith(b, [0x4d, 0x4d, 0x00, 0x2a]) || startsWith(b, [0x49, 0x49, 0x2b, 0x00]) || startsWith(b, [0x4d, 0x4d, 0x00, 0x2b])) return 'tiff';
  if (startsWith(b, ascii('ftyp'), 4)) {
    const brand = text(b, 8, 4);
    if (brand === 'avif' || brand === 'avis') return 'avif';
    if (HEIF_BRANDS.has(brand)) return 'heif';
    return undefined;
  }
  if (startsWith(b, ascii('%!')) || startsWith(b, [0xc5, 0xd0, 0xd3, 0xc6])) return 'ps';
  if (b.length > 2 && b[0] === 0x50 && b[1]! >= 0x31 && b[1]! <= 0x37 && (b[2] === 0x0a || b[2] === 0x20 || b[2] === 0x0d || b[2] === 0x09)) return 'pnm';
  if (startsWith(b, [0x50, 0x4b, 0x03, 0x04])) return 'zip';
  if (startsWith(b, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) return 'ole';
  return undefined;
}

/** Signatures no camera RAW file starts with (strong ones only: BMP's and PPM's two bytes could be chance). */
const NEVER_RAW: ReadonlySet<ImageMagicFamily> = new Set(['jpeg', 'png', 'gif', 'webp', 'avif', 'heif', 'psd', 'icns', 'xcf', 'zip', 'ole']);

/**
 * Returns the detected family when it contradicts the format's expected one. Unknown signatures return undefined: many formats
 * have none (RAW, TGA), and a file the engine cannot read fails there with its own message.
 */
export function imageMagicMismatch(format: ImageFormat, head: Uint8Array): ImageMagicFamily | undefined {
  if (!format.magic) {
    // A camera RAW file has no one signature (most are TIFF inside, some their own), but it is never one of these everyday
    // formats: a JPEG renamed .dng is a JPEG, and LibRaw would only say "unsupported or not RAW" about it (ERR-0048).
    if (format.group !== 'raw') return undefined;
    const found = sniffImageMagic(head);
    return found && NEVER_RAW.has(found) ? found : undefined;
  }
  const found = sniffImageMagic(head);
  if (!found || found === format.magic) return undefined;
  // A DOS EPS, and a PostScript file with a leading comment, both count as "ps"; a TIFF-based RAW file that claims to be TIFF is fine.
  return found;
}

/** The label shown for a family in "This file looks like X data, not Y". */
export const IMAGE_FAMILY_LABEL: Readonly<Record<ImageMagicFamily, string>> = {
  jpeg: 'JPEG',
  png: 'PNG',
  gif: 'GIF',
  bmp: 'BMP',
  webp: 'WebP',
  avif: 'AVIF',
  heif: 'HEIC',
  tiff: 'TIFF',
  psd: 'Photoshop',
  ico: 'ICO',
  icns: 'ICNS',
  xcf: 'GIMP',
  ps: 'PostScript',
  pnm: 'PPM',
  zip: 'ZIP',
  ole: 'Microsoft Office',
};
