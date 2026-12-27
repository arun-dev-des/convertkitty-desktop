import { FORMATS, getFormat, type ArchiveFormat } from './formats.ts';
import { DOCUMENT_FORMATS, getDocumentFormat, getDocumentOnlyOutput } from './documents.ts';
import { IMAGE_FORMATS, getImageFormat, getImageOutput } from './images.ts';

const BY_EXTENSION: Array<[string, ArchiveFormat]> = FORMATS.flatMap((fmt) =>
  fmt.extensions.map((ext): [string, ArchiveFormat] => [ext, fmt]),
).sort((a, b) => b[0].length - a[0].length); // longest first: ".tar.gz" wins over ".gz"

/** Detects the format from a filename's extension (case-insensitive). */
export function detectFormat(filename: string): ArchiveFormat | undefined {
  const lower = filename.toLowerCase();
  for (const [ext, fmt] of BY_EXTENSION) {
    if (lower.endsWith(ext) && lower.length > ext.length) return fmt;
  }
  return undefined;
}

const BY_IMAGE_EXTENSION = IMAGE_FORMATS.flatMap((fmt) => fmt.extensions.map((ext): [string, string] => [ext, fmt.id]));

/**
 * Detects the image format from a filename's extension (case-insensitive). Used only by the image converters, and where a file
 * of any kind may be dropped: `detectFormat` stays archive-only, because the /v2 API is.
 */
export function detectImageFormat(filename: string): string | undefined {
  const lower = filename.toLowerCase();
  for (const [ext, id] of BY_IMAGE_EXTENSION) if (lower.endsWith(ext) && lower.length > ext.length) return id;
  return undefined;
}

const BY_DOCUMENT_EXTENSION = DOCUMENT_FORMATS.flatMap((fmt) => fmt.extensions.map((ext): [string, string] => [ext, fmt.id]));

/** Detects the document format from a filename's extension (case-insensitive). */
export function detectDocumentFormat(filename: string): string | undefined {
  const lower = filename.toLowerCase();
  for (const [ext, id] of BY_DOCUMENT_EXTENSION) if (lower.endsWith(ext) && lower.length > ext.length) return id;
  return undefined;
}

/** "photos.tar.gz" + zip → "photos.zip", "IMG_1.HEIC" + jpg → "IMG_1.jpg". Falls back to "archive" (or "image") for unusable names. */
export function outputName(inputName: string, fromId: string, toId: string): string {
  const archive = getFormat(fromId);
  const fromExtensions = archive?.extensions ?? getImageFormat(fromId)?.extensions ?? getDocumentFormat(fromId)?.extensions;
  const toExtension = getFormat(toId)?.extensions[0] ?? getImageOutput(toId)?.extension ?? getDocumentOnlyOutput(toId)?.extension ?? `.${toId}`;
  let base = inputName.split(/[\\/]/).pop() ?? '';
  const lower = base.toLowerCase();
  // The format's own extension, else any format's: a file converted as what it really is (an EPUB named book.pdf) keeps "book".
  const ext =
    fromExtensions?.find((e) => lower.endsWith(e)) ??
    [...BY_EXTENSION, ...BY_IMAGE_EXTENSION, ...BY_DOCUMENT_EXTENSION].map(([e]) => e).filter((e) => lower.endsWith(e) && lower.length > e.length).sort((a, b) => b.length - a.length)[0];
  if (ext) base = base.slice(0, -ext.length);
  base = sanitizeBaseName(base) || (archive || !fromExtensions ? 'archive' : getDocumentFormat(fromId) ? 'document' : 'image');
  return base + toExtension;
}

/** Keeps names portable and harmless in Content-Disposition headers and file systems. */
export function sanitizeBaseName(name: string): string {
  return name
    .replace(/[\u0000-\u001f\u007f"\\/:*?<>|]/g, '_')
    .replace(/^\.+/, '')
    .trim()
    .slice(0, 120);
}

/** Name a single-stream input decompresses to: "notes.txt.gz" → "notes.txt". */
export function streamInnerName(inputName: string, fromId: string): string {
  const from = getFormat(fromId);
  const base = inputName.split(/[\\/]/).pop() ?? '';
  const ext = from?.extensions.find((e) => base.toLowerCase().endsWith(e));
  const inner = sanitizeBaseName(ext ? base.slice(0, -ext.length) : base);
  return inner || 'data';
}
