import { inputFormat } from './catalog.ts';
import { documentMagicMismatch, getDocumentFormat, sniffDocumentMagic } from './documents.ts';
import { getFormat } from './formats.ts';
import { imageMagicMismatch, sniffImageMagic } from './image-magic.ts';
import { getImageFormat } from './images.ts';
import { magicMismatch, sniffMagic } from './magic.ts';

/**
 * A file whose name says one format and whose bytes say another. Found 2026-11-12 (ERR-0066): an iPhone visitor's five EPUB books,
 * named .pdf, were each refused with "This file looks like ZIP data, not PDF". Earlier: a PNG named .jpg (ERR-0051), a JPEG named .dng
 * (ERR-0048). The page now reads the first bytes when a file is added and converts it as what it really is, saying so.
 */

/** Bytes read from the start of a file for realFormatOf(): enough for the first entries of a ZIP and for every signature sniffed here. */
export const REAL_FORMAT_BYTES = 65_536;

const ascii = (b: Uint8Array, offset: number, length: number) => String.fromCharCode(...b.subarray(offset, Math.min(b.length, offset + length)));
const u16 = (b: Uint8Array, at: number) => (at + 2 <= b.length ? b[at]! | (b[at + 1]! << 8) : -1);

const OPENDOCUMENT: Readonly<Record<string, string>> = {
  'application/vnd.oasis.opendocument.text': 'odt',
  'application/vnd.oasis.opendocument.spreadsheet': 'ods',
  'application/vnd.oasis.opendocument.presentation': 'odp',
  'application/vnd.oasis.opendocument.graphics': 'odg',
};

/** The formats that are a ZIP inside, told apart by what the ZIP holds. */
export const ZIP_KINDS: ReadonlySet<string> = new Set(['epub', 'odt', 'ods', 'odp', 'odg', 'docx', 'xlsx', 'pptx']);

/** The entry names in a ZIP's first bytes (local headers; enough to tell what kind of ZIP it is). */
export function zipEntryNames(b: Uint8Array, most = 64): string[] {
  const names: string[] = [];
  for (let at = 0; at + 30 <= b.length && names.length < most; ) {
    if (!(b[at] === 0x50 && b[at + 1] === 0x4b && b[at + 2] === 0x03 && b[at + 3] === 0x04)) {
      const next = b.indexOf(0x50, at + 1);
      if (next < 0) break;
      at = next;
      continue;
    }
    const nameLength = u16(b, at + 26);
    const extraLength = u16(b, at + 28);
    if (nameLength < 0 || extraLength < 0) break;
    names.push(ascii(b, at + 30, nameLength));
    at += 30 + nameLength + extraLength;
  }
  return names;
}

/**
 * What a ZIP really is, from the local headers in its first bytes: EPUB and OpenDocument name their kind in a first entry called
 * "mimetype"; Office files keep their parts in word/, xl/ or ppt/. Anything else is a plain ZIP.
 */
export function zipKindOf(b: Uint8Array): string {
  const names: string[] = [];
  for (let at = 0; at + 30 <= b.length && names.length < 64; ) {
    if (!(b[at] === 0x50 && b[at + 1] === 0x4b && b[at + 2] === 0x03 && b[at + 3] === 0x04)) {
      // Entries with a data descriptor don't say their size up front: look for the next header instead of stepping over the data.
      const next = b.indexOf(0x50, at + 1);
      if (next < 0) break;
      at = next;
      continue;
    }
    const nameLength = u16(b, at + 26);
    const extraLength = u16(b, at + 28);
    if (nameLength < 0 || extraLength < 0) break;
    const name = ascii(b, at + 30, nameLength);
    if (names.length === 0 && name === 'mimetype') {
      // Stored, so its size is known, except with a data descriptor (sizes 0): then the next header ends it.
      const size = u16(b, at + 18) + u16(b, at + 20) * 65536;
      const start = at + 30 + nameLength + extraLength;
      let value = ascii(b, start, size > 0 && size <= 80 ? size : 80);
      // Where the size is unknown, the value ends at the next header or the data descriptor ("PK\x07\x08", or its bare CRC).
      value = value.replace(/PK[\x03\x07][\s\S]*$/, '').replace(/[^\x21-\x7e][\s\S]*$/, '');
      if (value === 'application/epub+zip') return 'epub';
      const odf = Object.keys(OPENDOCUMENT).find((m) => value === m);
      if (odf) return OPENDOCUMENT[odf]!;
    }
    names.push(name);
    at += 30 + nameLength + extraLength;
  }
  if (names.some((n) => n.startsWith('word/'))) return 'docx';
  if (names.some((n) => n.startsWith('xl/'))) return 'xlsx';
  if (names.some((n) => n.startsWith('ppt/'))) return 'pptx';
  return 'zip';
}

/** Image families that name one input format without doubt (PostScript, OLE, PPM and BMP's two bytes are left out: too loose). */
const IMAGE_FAMILY_FORMAT: Readonly<Record<string, string>> = {
  jpeg: 'jpg', png: 'png', gif: 'gif', webp: 'webp', avif: 'avif', heif: 'heic', tiff: 'tiff', psd: 'psd', icns: 'icns', xcf: 'xcf', ico: 'ico',
};
const ARCHIVE_FAMILY_FORMAT: Readonly<Record<string, string>> = { '7z': '7z', rar: 'rar', cab: 'cab', iso: 'iso', tar: 'tar' };

/** What a file's first bytes say it is, as an input format id, when they say it clearly; undefined otherwise (text, RAW, gzip of anything…). */
export function realFormatOf(head: Uint8Array): string | undefined {
  if (head.length < 4) return undefined;
  const doc = sniffDocumentMagic(head);
  if (doc === 'pdf') return 'pdf';
  if (doc === 'djvu') return 'djvu';
  if (doc === 'rtf') return 'rtf';
  if (doc === 'zip') return zipKindOf(head);
  const image = sniffImageMagic(head);
  if (image && IMAGE_FAMILY_FORMAT[image]) return IMAGE_FAMILY_FORMAT[image];
  const archive = sniffMagic(head);
  if (archive && ARCHIVE_FAMILY_FORMAT[archive]) return ARCHIVE_FAMILY_FORMAT[archive];
  return undefined;
}

/** Names of one format: a .jpeg is a JPG, a .tif a TIFF, a .heif a HEIC. */
const SAME: ReadonlyArray<ReadonlySet<string>> = [new Set(['jpg', 'jpeg']), new Set(['tif', 'tiff']), new Set(['heic', 'heif'])];
export const sameFormat = (a: string, b: string) => a === b || SAME.some((s) => s.has(a) && s.has(b));

/** Whether the named format's own check refuses these bytes (the check each pipeline runs before converting). */
function namedRefuses(named: string, head: Uint8Array): boolean {
  const archive = getFormat(named);
  if (archive) return !!magicMismatch(archive, head);
  const image = getImageFormat(named);
  if (image) return !!imageMagicMismatch(image, head);
  const document = getDocumentFormat(named);
  if (document) return !!documentMagicMismatch(document, head);
  return false;
}

/**
 * The format a file really is, when its name says another one and the named format would refuse it; undefined when the name is right,
 * or when the bytes don't say clearly. Only formats the converter takes as input are returned.
 * - An EPUB named .pdf is an EPUB; a PNG named .jpg is a PNG.
 * - A ZIP-based file named as another ZIP-based kind (an EPUB named .docx) counts too: the named check can't see that.
 * - For an archive name, a ZIP of any kind is a ZIP (a .rar that is really a DOCX is converted as the archive it is).
 */
export function misnamedAs(named: string | null, head: Uint8Array | undefined): string | undefined {
  if (!named || !head || head.length < 4) return undefined;
  let real = realFormatOf(head);
  if (!real) return undefined;
  if (getFormat(named) && ZIP_KINDS.has(real)) real = 'zip';
  if (sameFormat(real, named)) return undefined;
  const zipClash = ZIP_KINDS.has(named) && ZIP_KINDS.has(real);
  if (!zipClash && !namedRefuses(named, head)) return undefined;
  return inputFormat(real) ? real : undefined;
}

const an = (words: string) => (/^[aeiou]/i.test(words) || /^[AEFHILMNORSX][A-Z0-9]*\b/.test(words) ? `an ${words}` : `a ${words}`);

/**
 * The refusal on the server for a misnamed file (the page converts it as what it is; this is for the API and tabs opened before that):
 * what the file really is, and what to do.
 */
export function misnamedMessage(named: string, real: string, to: string): string {
  const what = inputFormat(real)?.description ?? real.toUpperCase();
  const namedLabel = named.toUpperCase();
  const ext = getFormat(real)?.extensions[0] ?? getImageFormat(real)?.extensions[0] ?? getDocumentFormat(real)?.extensions[0] ?? `.${real}`;
  if (sameFormat(real, to)) return `This file is already ${an(what)}: only its name says ${namedLabel}. Rename it to ${ext} and it opens as one; there is nothing to convert.`;
  return `This file is really ${an(what)}, not ${namedLabel}: only its name says ${namedLabel}. Choose ${real.toUpperCase()} as its format (or rename it to ${ext}) and convert it again.`;
}

/**
 * What works better than a conversion that often fails, by input format (shown with the page's warning, FileRow). Formats without
 * advice get none: the warning alone says how often it failed.
 */
export const PAIR_ADVICE: Readonly<Record<string, string>> = {
  cdr: 'Exporting a PDF or SVG from CorelDRAW (File → Export) and converting that works best.',
  ai: 'Saving it from Illustrator as PDF, or with “Create PDF Compatible File” ticked, works best.',
  key: 'Exporting it from Keynote as PowerPoint or PDF (free on iCloud.com) works best.',
  xcf: 'Exporting it from GIMP as PNG (File → Export As) works best.',
  psb: 'Saving a flattened copy as PSD or TIFF from Photoshop works best.',
  dng: 'If it fails, the camera app can usually save a JPEG copy.',
  img: 'Only disk images (a drive or a partition) can be opened; firmware and phone images cannot.',
  cbz: 'Comics of hundreds of large pages can run out of time: converting a shorter part works better.',
};
