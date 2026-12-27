import { mkdir, open, readdir, rename, stat } from 'node:fs/promises';
import path from 'node:path';
import { crc32, inflateRawSync } from 'node:zlib';
import { ConvertError, SERVER_LIMITS, type ConvertStats, type Limits } from '@converter/shared';
import type { Engines } from './engines/index.ts';
import { runPicture } from './image-pipeline.ts';
import { unpackArchive } from './pipeline.ts';

/**
 * Comic books (CBZ, CBR) to PDF (ERR-0039). calibre made comics for e-reader screens: every page decoded, shrunk to 584 × 754 and
 * turned grey, several at once, which also ran out of memory on large comics. Here the pages go into the PDF as they are:
 * JPEG pages unchanged (never decoded), PNG pages losslessly, other pictures converted to PNG one at a time.
 *
 * A CBZ that was cut short (an unfinished download: no table of contents at its end, ERR-0038) is read entry by entry, and the
 * pages that are complete and pass their checksum are converted, with a warning.
 */

/** The pictures a comic's pages can be, and the picture engine's name for each. */
const PAGE = /\.(jpe?g|png|gif|bmp|webp|tiff?|avif)$/i;
const ENGINE_FORMAT: Record<string, string> = { jpg: 'jpg', jpeg: 'jpg', png: 'png', gif: 'gif', bmp: 'bmp', webp: 'webp', tif: 'tiff', tiff: 'tiff', avif: 'avif' };
/** A printed comic page is 10.25 inches tall: pages are made that size, at no more than 300 and no less than 72 dots per inch. */
const PAGE_HEIGHT_IN = 10.25;
export const MAX_COMIC_PAGES = 5_000;
/** The largest page the picture engine converts (a GIF or WebP page; JPEG and PNG pages are not decoded). */
const COMIC_MAX_PIXELS = 100_000_000;

export interface ComicContext {
  engines: Engines;
  job: { jobDir: string; inputPath: string; from: string };
  /** Folders of the job: scratch for pages, tmp for tools. */
  scratch: string;
  tmp: string;
  output: string;
  left: () => number;
  step: <T>(id: string, fn: () => Promise<T>) => Promise<T>;
  warnings: string[];
  stats: ConvertStats;
  limits?: Limits;
}

export async function comicToPdf(ctx: ComicContext): Promise<number> {
  const { engines, job, scratch, tmp, warnings, stats } = ctx;
  const limits = ctx.limits ?? SERVER_LIMITS;
  const pagesDir = path.join(scratch, 'comic-pages');
  await mkdir(pagesDir, { recursive: true });

  let found: Array<{ name: string; file: string }>;
  if (job.from === 'cbz' && !(await hasZipEnd(job.inputPath))) {
    const read = await ctx.step('zip-salvage', () => readCompleteZipEntries(job.inputPath, pagesDir, { limits, keep: (name) => isPage(name) }));
    if (read.length === 0) {
      throw new ConvertError('CORRUPT', 'This comic book is incomplete: the file ends before its first page does. It was probably not fully downloaded; download it again and convert that.');
    }
    warnings.push(`The file is incomplete (it was probably not fully downloaded): the ${read.length} complete page${read.length === 1 ? '' : 's'} in it were converted, and the rest is missing.`);
    stats.entries = read.length;
    found = read;
  } else {
    // CBZ is a ZIP and CBR a RAR: the archive converter unpacks them, hardened against bombs, odd paths and links.
    await mkdir(path.join(scratch, 'comic'), { recursive: true });
    const unpacked = await ctx.step('unpack', () =>
      unpackArchive(engines, { jobDir: path.join(scratch, 'comic'), inputPath: job.inputPath, from: job.from === 'cbr' ? 'rar' : 'zip' }, { limits, timeoutMs: ctx.left() }, stats),
    );
    warnings.push(...unpacked.warnings);
    found = (await filesIn(unpacked.dir)).filter((f) => isPage(f.name));
  }
  if (found.length === 0) throw new ConvertError('CORRUPT', 'The comic book holds no pictures.');
  if (found.length > MAX_COMIC_PAGES) throw new ConvertError('TOO_LARGE', `The comic book has ${found.length.toLocaleString('en-US')} pages; up to ${MAX_COMIC_PAGES.toLocaleString('en-US')} can be converted.`);
  // Reading order: by name, numbers as numbers (page 2 before page 10), folders first as they sort.
  found.sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true, sensitivity: 'base' }));

  const pages: Array<{ picture: string; widthPt: number; heightPt: number }> = [];
  let unreadable = 0;
  for (const [i, page] of found.entries()) {
    const n = String(i + 1).padStart(5, '0');
    const head = await readStart(page.file, 64 * 1024);
    let picture: string;
    let size = jpegSize(head);
    if (size) {
      picture = path.join(pagesDir, `page-${n}.jpg`);
    } else if ((size = pngSize(head))) {
      picture = path.join(pagesDir, `page-${n}.png`);
    } else {
      // GIF, BMP, WebP, TIFF, AVIF (and a JPEG MuPDF can't take as it is): made into a PNG by the picture engine, one at a time.
      const from = ENGINE_FORMAT[page.name.toLowerCase().match(PAGE)![1]!]!;
      const out = path.join(scratch, `convert-${n}`);
      await mkdir(out, { recursive: true });
      const made = await runPicture({ from, to: 'png', inputName: `page.${from}`, settings: {}, maxPixels: COMIC_MAX_PIXELS, sources: [{ path: page.file }], outDir: out }, tmp, job.jobDir, ctx.left()).catch(
        (err: unknown) => {
          // One bad page leaves that page out, not the whole comic; running out of time or memory ends it.
          if (err instanceof ConvertError && (err.code === 'TIMEOUT' || err.code === 'OUT_OF_MEMORY')) throw err;
          return null;
        },
      );
      const png = made?.files[0] ? path.join(out, made.files[0].name) : null;
      size = png ? pngSize(await readStart(png, 64)) : null;
      if (!png || !size) {
        unreadable++;
        continue;
      }
      picture = path.join(pagesDir, `page-${n}.png`);
      await rename(png, picture);
      pages.push({ picture, ...pageSize(size) });
      continue;
    }
    await rename(page.file, picture);
    pages.push({ picture, ...pageSize(size) });
  }

  if (pages.length === 0) throw new ConvertError('CORRUPT', 'None of the pictures in the comic book could be read.');
  if (unreadable) warnings.push(`${unreadable} picture${unreadable === 1 ? '' : 's'} in the comic book could not be read and ${unreadable === 1 ? 'was' : 'were'} left out.`);
  await ctx.step('mupdf', () => engines.image.mupdf.create(pages, ctx.output, { dir: pagesDir, timeoutMs: ctx.left(), maxBytes: limits.maxTotalBytes }));
  stats.entries = pages.length;
  return pages.length;
}

const isPage = (name: string) => PAGE.test(name) && !name.split('/').some((part) => part.startsWith('.') || part === '__MACOSX');

function pageSize({ width, height }: { width: number; height: number }): { widthPt: number; heightPt: number } {
  const dpi = Math.min(300, Math.max(72, height / PAGE_HEIGHT_IN));
  return { widthPt: (width * 72) / dpi, heightPt: (height * 72) / dpi };
}

/** Every file under `dir`, with its path inside it (for the reading order). */
async function filesIn(dir: string, prefix = ''): Promise<Array<{ name: string; file: string }>> {
  const out: Array<{ name: string; file: string }> = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await filesIn(file, `${prefix}${entry.name}/`)));
    else if (entry.isFile()) out.push({ name: `${prefix}${entry.name}`, file });
  }
  return out;
}

async function readStart(file: string, length: number): Promise<Buffer> {
  const fh = await open(file, 'r');
  try {
    const buf = Buffer.alloc(length);
    const { bytesRead } = await fh.read(buf, 0, length, 0);
    return buf.subarray(0, bytesRead);
  } finally {
    await fh.close();
  }
}

/** A JPEG's size from its frame header (any SOF marker), or null when it is not a JPEG MuPDF can take as it is. */
export function jpegSize(b: Buffer): { width: number; height: number } | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  let at = 2;
  while (at + 9 < b.length) {
    if (b[at] !== 0xff) return null;
    const marker = b[at + 1]!;
    if (marker === 0xff) {
      at++;
      continue;
    }
    const length = b.readUInt16BE(at + 2);
    // Baseline and progressive Huffman frames (SOF0, SOF1, SOF2); arithmetic or lossless ones go through the picture engine.
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      const height = b.readUInt16BE(at + 5);
      const width = b.readUInt16BE(at + 7);
      return width > 0 && height > 0 ? { width, height } : null;
    }
    if (marker >= 0xc3 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return null;
    at += 2 + length;
  }
  return null;
}

/** A PNG's size from its header. */
export function pngSize(b: Buffer): { width: number; height: number } | null {
  if (b.length < 24 || b.readUInt32BE(0) !== 0x89504e47 || b.toString('latin1', 12, 16) !== 'IHDR') return null;
  const width = b.readUInt32BE(16);
  const height = b.readUInt32BE(20);
  return width > 0 && height > 0 ? { width, height } : null;
}

/** Whether a ZIP ends with its table of contents (the end-of-central-directory record, in the last 64 KiB). */
export async function hasZipEnd(file: string): Promise<boolean> {
  const size = (await stat(file)).size;
  const fh = await open(file, 'r');
  try {
    const length = Math.min(size, 65_557);
    const buf = Buffer.alloc(length);
    await fh.read(buf, 0, length, size - length);
    return buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06])) !== -1;
  } finally {
    await fh.close();
  }
}

/**
 * The entries of a ZIP that has no table of contents (cut short), read one after another from their own headers. Only entries
 * that are complete and whose data matches its checksum are kept; reading stops at the first that is not. The entries are written
 * under names of our own (entry-00001.jpg): the archive's names are only used for the reading order and the kind of picture.
 * Bounded like any archive: entry count, total size, and how far one entry may expand.
 */
export async function readCompleteZipEntries(
  file: string,
  outDir: string,
  { limits, keep }: { limits: Limits; keep: (name: string) => boolean },
): Promise<Array<{ name: string; file: string }>> {
  const size = (await stat(file)).size;
  const fh = await open(file, 'r');
  const out: Array<{ name: string; file: string }> = [];
  let total = 0;
  let at = 0;
  try {
    for (let seen = 0; seen < limits.maxEntries && at + 30 <= size; seen++) {
      const header = Buffer.alloc(30);
      await fh.read(header, 0, 30, at);
      if (header.readUInt32LE(0) !== 0x04034b50) break; // not an entry: the end, or damage
      const flags = header.readUInt16LE(6);
      const method = header.readUInt16LE(8);
      const crc = header.readUInt32LE(14);
      const packed = header.readUInt32LE(18);
      const unpacked = header.readUInt32LE(22);
      const nameLength = header.readUInt16LE(26);
      const extraLength = header.readUInt16LE(28);
      if (flags & 0x1) throw new ConvertError('ENCRYPTED');
      // Sizes written after the data (a streamed ZIP) or ZIP64 sizes can't be followed without the table of contents.
      if (flags & 0x8 || packed === 0xffffffff || unpacked === 0xffffffff) break;
      const dataAt = at + 30 + nameLength + extraLength;
      if (dataAt + packed > size) break; // the entry the file was cut in
      const nameBuf = Buffer.alloc(nameLength);
      await fh.read(nameBuf, 0, nameLength, at + 30);
      const name = nameBuf.toString(flags & 0x800 ? 'utf8' : 'latin1').replace(/\\/g, '/');
      at = dataAt + packed;
      if (name.endsWith('/') || !keep(name) || (method !== 0 && method !== 8)) continue;
      if (total + unpacked > limits.maxTotalBytes) throw new ConvertError('TOO_LARGE', 'The comic book unpacks to more than can be converted here.');
      if (packed > 0 && unpacked / packed > limits.maxRatio && unpacked > limits.ratioFloorBytes) throw new ConvertError('SUSPICIOUS_RATIO');
      const data = Buffer.alloc(packed);
      await fh.read(data, 0, packed, dataAt);
      let bytes: Buffer;
      try {
        bytes = method === 0 ? data : inflateRawSync(data, { maxOutputLength: Math.max(1, unpacked) });
      } catch {
        break;
      }
      if (bytes.length !== unpacked || crc32(bytes) !== crc) break;
      total += unpacked;
      const ext = PAGE.exec(name)?.[1]?.toLowerCase() ?? 'bin';
      const target = path.join(outDir, `entry-${String(out.length + 1).padStart(5, '0')}.${ext}`);
      const w = await open(target, 'w');
      try {
        await w.write(bytes);
      } finally {
        await w.close();
      }
      out.push({ name, file: target });
    }
  } finally {
    await fh.close();
  }
  return out;
}
