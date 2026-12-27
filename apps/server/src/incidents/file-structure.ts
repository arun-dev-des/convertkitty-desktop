import { open, type FileHandle } from 'node:fs/promises';
import { PDB_HEAD_BYTES, PDB_OTHER, PDB_READABLE, sniffDocumentMagic, sniffImageMagic, sniffMagic } from '@converter/shared';
import { zipDirectory } from '../zip-directory.ts';
import { readRawLayout } from '../engines/image/raw-preview.ts';

/**
 * The structure of a file that failed to convert, written next to the failure log when it fails, so the error record keeps it
 * after the upload is deleted (72 hours). Two failures in October could not be explained because the file had gone by the time
 * anyone looked (CR3 to JPG, XCF to PNG); with this, the record still says what kind of file it was.
 *
 * Only structure: sizes, format markers, header fields such as compression, page or entry counts, colour-profile sizes, and a
 * camera's make and model. Never a name, never text from inside the file, never picture or document content. Every read is
 * bounded (at most the first 1 MiB and the last 64 KiB), so a huge or hostile file costs nothing.
 */

export const STRUCTURE_FILE = 'structure.json';

export interface FileStructure {
  bytes: number;
  /**
   * The first 16 bytes, as hex: enough to tell what the file really is. Kept as they are only when they are a known format's
   * signature; otherwise letters become "a", digits "0" and other non-ASCII bytes 0x80, because an unknown file may start with
   * its own words (a .pdb starts with the document's name, ERR-0040).
   */
  head: string;
  kind: 'tiff' | 'jpeg' | 'png' | 'pdf' | 'zip' | 'rar' | '7z' | 'gzip' | 'other';
  details?: Record<string, unknown>;
}

const HEAD_BYTES = 1024 * 1024;
const TAIL_BYTES = 64 * 1024;

async function readAt(fh: FileHandle, at: number, length: number): Promise<Buffer> {
  const buf = Buffer.alloc(Math.max(0, length));
  const { bytesRead } = await fh.read(buf, 0, buf.length, at);
  return buf.subarray(0, bytesRead);
}

export async function describeFile(file: string, from?: string): Promise<FileStructure> {
  const fh = await open(file, 'r');
  try {
    const size = (await fh.stat()).size;
    const head = await readAt(fh, 0, Math.min(size, HEAD_BYTES));
    const tail = size > HEAD_BYTES ? await readAt(fh, Math.max(0, size - TAIL_BYTES), Math.min(size, TAIL_BYTES)) : head;
    const base = { bytes: size, head: headOf(head) };
    const starts = (hex: string) => head.subarray(0, hex.length / 2).toString('hex') === hex;
    if (starts('49492a00') || starts('4d4d002a')) return { ...base, kind: 'tiff', details: await tiffDetails(file) };
    if (starts('ffd8ff')) return { ...base, kind: 'jpeg', details: jpegDetails(head) };
    if (starts('89504e470d0a1a0a')) return { ...base, kind: 'png', details: pngDetails(head) };
    if (head.subarray(0, 1024).includes('%PDF-')) return { ...base, kind: 'pdf', details: pdfDetails(head, tail, size) };
    if (starts('504b0304') || starts('504b0506')) return { ...base, kind: 'zip', details: { ...zipDetails(head, tail), ...(from === 'cdr' ? await cdrEntries(file) : {}) } };
    if (starts('526172211a07')) return { ...base, kind: 'rar', details: { version: head[6] === 0x01 ? 5 : 4 } };
    if (starts('377abcaf271c')) return { ...base, kind: '7z', details: { version: `${head[6]}.${head[7]}` } };
    if (starts('1f8b')) return { ...base, kind: 'gzip' };
    const details: Record<string, unknown> = { printable: printableShare(head.subarray(0, 4096)) };
    // A Palm .pdb: which kind of content it holds (type and creator codes, a format marker), and whether calibre reads it.
    if (from === 'pdb' && head.length >= PDB_HEAD_BYTES) {
      const kind = head.subarray(60, 68).toString('latin1');
      // Only codes calibre names are kept: anything else at those bytes could be the file's own content.
      details.pdb = { kind: kind in PDB_READABLE || kind in PDB_OTHER ? kind : 'unknown', readable: kind in PDB_READABLE };
    }
    return { ...base, kind: 'other', details };
  } finally {
    await fh.close();
  }
}

/** The first 16 bytes, as hex, with any text masked unless they are a known signature (see FileStructure.head). */
export function headOf(head: Buffer): string {
  const first = head.subarray(0, 16);
  const signature =
    sniffMagic(head) !== undefined || sniffImageMagic(head) !== undefined || sniffDocumentMagic(head) !== undefined || /^(ANDROID!|VNDRBOOT|%!PS|%PDF-)/.test(first.toString('latin1'));
  if (signature) return first.toString('hex');
  const masked = Buffer.from(first.map((b) => (b >= 0x30 && b <= 0x39 ? 0x30 : (b >= 0x41 && b <= 0x5a) || (b >= 0x61 && b <= 0x7a) ? 0x61 : b >= 0x80 ? 0x80 : b)));
  return masked.toString('hex');
}

async function tiffDetails(file: string): Promise<Record<string, unknown>> {
  const layout = await readRawLayout(file).catch(() => null);
  if (!layout) return {};
  return {
    main: layout.main,
    preview: layout.preview ? { width: layout.preview.width, height: layout.preview.height, bytes: layout.preview.length } : null,
    camera: layout.camera,
  };
}

function jpegDetails(b: Buffer): Record<string, unknown> {
  const markers: Array<{ m: string; len: number }> = [];
  let frame: Record<string, unknown> | null = null;
  let icc: { stated: number; carried: number } | null = null;
  let i = 2;
  while (i + 4 <= b.length && b[i] === 0xff && markers.length < 40) {
    const m = b[i + 1]!;
    if (m === 0xff) {
      i++;
      continue;
    }
    if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7)) {
      i += 2;
      continue;
    }
    const len = b.readUInt16BE(i + 2);
    markers.push({ m: m.toString(16), len });
    if (m === 0xe2 && b.subarray(i + 4, i + 16).toString('latin1') === 'ICC_PROFILE\0' && i + 22 <= b.length) {
      icc = { stated: b.readUInt32BE(i + 18), carried: len - 16 };
    }
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc && i + 10 <= b.length) {
      frame = { sof: m - 0xc0, bits: b[i + 4], height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7), components: b[i + 9] };
    }
    if (m === 0xda || len < 2) break;
    i += 2 + len;
  }
  return { frame, icc, markers };
}

function pngDetails(b: Buffer): Record<string, unknown> {
  const chunks: string[] = [];
  let ihdr: Record<string, unknown> | null = null;
  let i = 8;
  while (i + 8 <= b.length && chunks.length < 40) {
    const len = b.readUInt32BE(i);
    const type = b.subarray(i + 4, i + 8).toString('latin1');
    if (!/^[A-Za-z]{4}$/.test(type)) break;
    chunks.push(type);
    if (type === 'IHDR' && i + 21 <= b.length) ihdr = { width: b.readUInt32BE(i + 8), height: b.readUInt32BE(i + 12), bitDepth: b[i + 16], colorType: b[i + 17], interlace: b[i + 20] };
    if (type === 'IDAT' || type === 'IEND') break;
    i += 12 + len;
  }
  return { ihdr, chunks };
}

function pdfDetails(head: Buffer, tail: Buffer, size: number): Record<string, unknown> {
  const h = head.toString('latin1');
  const t = tail.toString('latin1');
  const all = size <= HEAD_BYTES ? h : null;
  return {
    version: /%PDF-(\d\.\d)/.exec(h)?.[1] ?? null,
    offset: h.indexOf('%PDF-'),
    linearized: /\/Linearized\s/.test(h.slice(0, 2048)),
    encrypted: /\/Encrypt\s/.test(t) || /\/Encrypt\s/.test(h),
    eofMarkers: (t.match(/%%EOF/g) ?? []).length,
    // Only counted when the whole file was read: a big PDF would need it all.
    pages: all ? (all.match(/\/Type\s*\/Page(?!s)/g) ?? []).length : null,
  };
}

function zipDetails(head: Buffer, tail: Buffer): Record<string, unknown> {
  const eocd = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const end = eocd >= 0 && eocd + 22 <= tail.length ? { entries: tail.readUInt16LE(eocd + 10), centralBytes: tail.readUInt32LE(eocd + 12), commentBytes: tail.readUInt16LE(eocd + 20) } : null;
  const first = head.readUInt32LE(0) === 0x04034b50 && head.length >= 30 ? { flags: head.readUInt16LE(6), method: head.readUInt16LE(8), encrypted: (head.readUInt16LE(6) & 1) === 1 } : null;
  return { end, zip64: tail.includes(Buffer.from([0x50, 0x4b, 0x06, 0x06])), first };
}

/** How much of the start is printable text, in percent: tells a text format from a binary one without keeping any text. */
function printableShare(b: Buffer): number {
  if (b.length === 0) return 0;
  let n = 0;
  for (const c of b) if (c === 9 || c === 10 || c === 13 || (c >= 32 && c < 127)) n++;
  return Math.round((n / b.length) * 100);
}

/**
 * What a CorelDRAW ZIP entry holds, by its path, as a fixed label (never the name itself): the pictures (Bitmaps.dat), the drawing's
 * objects (content/root.dat, riffData.cdr, the other content/ streams), the preview (thumbnails, metadata) or anything else.
 */
export function cdrPart(name: string): 'pictures' | 'drawing' | 'preview' | 'other' {
  if (/(^|\/)bitmaps\.dat$/i.test(name)) return 'pictures';
  if (/thumbnail|(^|\/)metadata\//i.test(name)) return 'preview';
  if (/^content\//i.test(name)) return 'drawing';
  return 'other';
}

/**
 * A CorelDRAW ZIP's unpacked entry sizes, largest first (no names), and their sum per part (fixed labels): what the pictures and the
 * drawing's objects weigh against the memory they need (ERR-0103, ERR-0157: 35 MB of pictures ran out of memory beside a 17.6 MB entry).
 */
async function cdrEntries(file: string): Promise<Record<string, unknown>> {
  const entries = (await zipDirectory(file).catch(() => null)) ?? [];
  const bitmaps = entries.filter((e) => cdrPart(e.name) === 'pictures').reduce((n, e) => n + e.unpacked, 0);
  const parts: Record<string, number> = {};
  for (const e of entries) parts[cdrPart(e.name)] = (parts[cdrPart(e.name)] ?? 0) + e.unpacked;
  const largest = entries.reduce<(typeof entries)[number] | undefined>((a, e) => (!a || e.unpacked > a.unpacked ? e : a), undefined);
  const second = entries.filter((e) => e !== largest).reduce<(typeof entries)[number] | undefined>((a, e) => (!a || e.unpacked > a.unpacked ? e : a), undefined);
  return {
    entrySizes: entries.map((e) => e.unpacked).sort((a, b) => b - a).slice(0, 12),
    entryCount: entries.length,
    bitmapsBytes: bitmaps,
    parts,
    largestParts: [largest, second].filter((e) => e !== undefined).map((e) => cdrPart(e.name)),
  };
}
