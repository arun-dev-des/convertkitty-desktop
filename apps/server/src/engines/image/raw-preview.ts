import { createReadStream, createWriteStream } from 'node:fs';
import { open, type FileHandle } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';

/**
 * The full-size JPEG a camera keeps inside its RAW file: the fallback when LibRaw cannot develop the RAW data itself. That happens with
 * DNG 1.7 files whose picture is compressed with JPEG XL (Samsung Galaxy S26 "RAW" photos, for one) and with cameras newer than our LibRaw.
 * DNG, CR2, NEF, ARW, PEF and most other RAW formats are TIFF files inside: the picture data, plus one or more JPEG versions of the photo
 * that the camera made itself (a small thumbnail, often also a full-size preview). Only the TIFF structure is read here, never the picture
 * data, and every read is bounded, so a damaged or hostile file cannot make it loop or read past the end.
 */

/** DNG 1.7: the picture is compressed with JPEG XL. */
export const JPEG_XL_COMPRESSION = 52546;

export interface RawLayout {
  /** The main (full-resolution) picture, when the file says which one it is. */
  main: { width: number; height: number; compression: number } | null;
  /** The biggest JPEG the file holds in one piece, or null. */
  preview: { offset: number; length: number; width: number; height: number } | null;
  /** Camera maker and model as the file states them (letters, digits and spaces only), and the DNG version, for the error records. */
  camera?: { make: string | null; model: string | null; dngVersion: string | null };
}

/** A preview this much smaller than the picture (on its long side) is a thumbnail, not something to hand back as the photo. */
const MIN_SIDE_RATIO = 0.5;
/** When the file does not say how big its picture is, the preview must be at least this long on its long side. */
const MIN_LONG_SIDE = 2000;
const MAX_IFDS = 32;
const MAX_ENTRIES = 1000;

const TAG = {
  subfileType: 254,
  width: 256,
  height: 257,
  compression: 259,
  stripOffsets: 273,
  stripByteCounts: 279,
  subIfds: 330,
  jpegOffset: 513,
  jpegLength: 514,
  make: 271,
  model: 272,
  dngVersion: 50706,
} as const;

/** Reads the TIFF structure of a RAW file: which picture is the main one and where its biggest JPEG is. Null if it is not a TIFF. */
export async function readRawLayout(file: string): Promise<RawLayout | null> {
  const fh = await open(file, 'r');
  try {
    const size = (await fh.stat()).size;
    const head = await readAt(fh, 0, 8, size);
    if (!head) return null;
    const little = head[0] === 0x49 && head[1] === 0x49 && head[2] === 0x2a && head[3] === 0x00;
    const big = head[0] === 0x4d && head[1] === 0x4d && head[2] === 0x00 && head[3] === 0x2a;
    if (!little && !big) return null;
    const u16 = (b: Buffer, at: number) => (little ? b.readUInt16LE(at) : b.readUInt16BE(at));
    const u32 = (b: Buffer, at: number) => (little ? b.readUInt32LE(at) : b.readUInt32BE(at));

    /** The numbers stored in one entry (types SHORT and LONG; anything else gives nothing). */
    const numbers = async (entry: Buffer): Promise<number[]> => {
      const type = u16(entry, 2);
      const count = u32(entry, 4);
      const width = type === 3 ? 2 : type === 4 || type === 13 ? 4 : type === 1 || type === 2 ? 1 : 0;
      if (!width || count === 0 || count > 10_000) return [];
      const bytes = width * count;
      const data = bytes <= 4 ? entry.subarray(8, 8 + bytes) : await readAt(fh, u32(entry, 8), bytes, size);
      if (!data) return [];
      const out: number[] = [];
      for (let i = 0; i < count; i++) out.push(width === 1 ? data[i]! : width === 2 ? u16(data, i * 2) : u32(data, i * 4));
      return out;
    };

    const seen = new Set<number>();
    const queue: number[] = [u32(head, 4)];
    let main: RawLayout['main'] = null;
    let preview: RawLayout['preview'] = null;
    const camera: NonNullable<RawLayout['camera']> = { make: null, model: null, dngVersion: null };
    const text = (codes: number[] | undefined) => (codes?.length ? String.fromCharCode(...codes.slice(0, 64)).replace(/[^A-Za-z0-9 ._-]/g, '').trim().slice(0, 40) || null : null);
    while (queue.length > 0 && seen.size < MAX_IFDS) {
      const at = queue.shift()!;
      if (at < 8 || at >= size || seen.has(at)) continue;
      seen.add(at);
      const countBytes = await readAt(fh, at, 2, size);
      if (!countBytes) continue;
      const count = u16(countBytes, 0);
      if (count === 0 || count > MAX_ENTRIES) continue;
      const body = await readAt(fh, at + 2, count * 12 + 4, size);
      if (!body) continue;
      const tags = new Map<number, number[]>();
      for (let i = 0; i < count; i++) {
        const entry = body.subarray(i * 12, i * 12 + 12);
        const tag = u16(entry, 0);
        if (Object.values(TAG).includes(tag as never)) tags.set(tag, await numbers(entry));
      }
      camera.make ??= text(tags.get(TAG.make));
      camera.model ??= text(tags.get(TAG.model));
      const dng = tags.get(TAG.dngVersion);
      if (!camera.dngVersion && dng?.length === 4) camera.dngVersion = dng.join('.');
      const next = u32(body, count * 12);
      if (next) queue.push(next);
      for (const sub of tags.get(TAG.subIfds) ?? []) queue.push(sub);

      const width = tags.get(TAG.width)?.[0] ?? 0;
      const height = tags.get(TAG.height)?.[0] ?? 0;
      const compression = tags.get(TAG.compression)?.[0] ?? 0;
      const reduced = ((tags.get(TAG.subfileType)?.[0] ?? 0) & 1) === 1;

      // A JPEG in one piece (one strip, or the old "JPEGInterchangeFormat" pointer) that an ordinary JPEG reader can open. RAW data
      // is often stored as lossless JPEG (compression 6 or 7 too, in CR2 and DNG): its frame header tells it apart, so it is not taken.
      const offsets = tags.get(TAG.stripOffsets) ?? [];
      const lengths = tags.get(TAG.stripByteCounts) ?? [];
      let piece: { offset: number; length: number } | null = null;
      if ((compression === 6 || compression === 7) && offsets.length === 1 && lengths.length === 1) piece = { offset: offsets[0]!, length: lengths[0]! };
      else if (tags.get(TAG.jpegOffset)?.length && tags.get(TAG.jpegLength)?.length) piece = { offset: tags.get(TAG.jpegOffset)![0]!, length: tags.get(TAG.jpegLength)![0]! };
      const jpeg = piece && piece.length >= 4 && piece.offset + piece.length <= size ? await jpegFrame(fh, piece.offset, piece.length, size) : null;
      if (piece && jpeg) {
        if (!preview || jpeg.width * jpeg.height > preview.width * preview.height) preview = { ...piece, width: jpeg.width, height: jpeg.height };
        continue;
      }
      // The main picture: full resolution, and not one of the camera's own JPEGs.
      if (!reduced && width && height && (!main || width * height > main.width * main.height)) main = { width, height, compression };
    }
    return { main, preview, camera };
  } finally {
    await fh.close();
  }
}

/** The preview to use instead of the RAW data, or null if the file has none big enough to stand in for the photo. */
export function usablePreview(layout: RawLayout | null): RawLayout['preview'] {
  const preview = layout?.preview;
  if (!preview) return null;
  const long = Math.max(preview.width, preview.height);
  if (layout.main) return long >= MIN_SIDE_RATIO * Math.max(layout.main.width, layout.main.height) ? preview : null;
  return long >= MIN_LONG_SIDE ? preview : null;
}

/** Copies the preview JPEG out of the RAW file. */
export async function extractPreview(file: string, preview: NonNullable<RawLayout['preview']>, to: string): Promise<void> {
  await pipeline(createReadStream(file, { start: preview.offset, end: preview.offset + preview.length - 1 }), createWriteStream(to, { flags: 'wx' }));
}

async function readAt(fh: FileHandle, at: number, length: number, size: number): Promise<Buffer | null> {
  if (at < 0 || length <= 0 || at + length > size) return null;
  const buf = Buffer.alloc(length);
  const { bytesRead } = await fh.read(buf, 0, length, at);
  return bytesRead === length ? buf : null;
}

/**
 * Width and height of an ordinary JPEG (baseline, extended or progressive: SOF0, SOF1, SOF2), looking at most 256 KB in for the
 * frame header. Null for anything else: not a JPEG, or lossless and other kinds that ordinary readers cannot open.
 */
async function jpegFrame(fh: FileHandle, offset: number, length: number, size: number): Promise<{ width: number; height: number } | null> {
  const head = await readAt(fh, offset, Math.min(length, 256 * 1024), size);
  if (!head || head[0] !== 0xff || head[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < head.length && head[i] === 0xff) {
    const marker = head[i + 1]!;
    if (marker === 0xff) {
      i += 1; // padding
      continue;
    }
    const segment = head.readUInt16BE(i + 2);
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      const height = head.readUInt16BE(i + 5);
      const width = head.readUInt16BE(i + 7);
      return width && height ? { width, height } : null;
    }
    // Any other frame type (lossless, hierarchical, arithmetic), or the picture data starting without a frame: not usable.
    if ((marker >= 0xc3 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) || marker === 0xda || segment < 2) return null;
    i += 2 + segment;
  }
  return null;
}
