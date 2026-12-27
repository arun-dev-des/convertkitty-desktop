import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { ConvertError } from "@converter/shared";
import { run, which } from "../../exec.ts";
import { JPEG_XL_COMPRESSION } from "./raw-preview.ts";

/**
 * DNG 1.7 files whose RAW data is compressed with JPEG XL (newer phones, and DNGs saved by Adobe's converter from cameras such as the
 * Nikon Z6 III: ERR-0148). Our LibRaw reads JPEG XL DNG data only when built with Adobe's DNG SDK, so this turns such a file into an
 * ordinary uncompressed DNG that LibRaw develops: each tile of the RAW data is decoded with libjxl's `djxl`, and a copy of the file gets
 * the decoded samples appended and its RAW IFD pointed at them (compression 1, 16 bits per sample). Every other tag (colour matrices,
 * CFA pattern, black and white levels, opcodes) stays as the camera wrote it. Only TIFF structure is parsed here, with bounded reads.
 */

const TAG = {
  subfileType: 254,
  width: 256,
  height: 257,
  bitsPerSample: 258,
  compression: 259,
  stripOffsets: 273,
  samplesPerPixel: 277,
  rowsPerStrip: 278,
  stripByteCounts: 279,
  tileWidth: 322,
  tileLength: 323,
  tileOffsets: 324,
  tileByteCounts: 325,
  subIfds: 330,
  sampleFormat: 339,
} as const;
const MAX_IFDS = 32;
const MAX_ENTRIES = 1000;
const MAX_TILES = 100_000;

/** One decoded tile: `channels` samples per pixel, row by row. */
export interface DecodedTile {
  width: number;
  height: number;
  channels: number;
  samples: Uint16Array;
}
export type TileDecoder = (
  codestream: Buffer,
  index: number,
) => Promise<DecodedTile>;

interface Entry {
  /** Where the 12-byte entry is in the file. */
  at: number;
  type: number;
  count: number;
  values: number[];
}

const unsupported = () =>
  new ConvertError(
    "UNSUPPORTED_FORMAT",
    `This DNG stores the photo compressed with JPEG XL (DNG 1.7) in a way this server can't develop yet.`,
  );

/** Rewrites the JPEG XL DNG `file` as an uncompressed DNG in `to`. Throws UNSUPPORTED_FORMAT when its layout is not one handled here. */
export async function uncompressJxlDng(
  file: string,
  to: string,
  decode: TileDecoder,
  opts: { maxBytes: number },
): Promise<void> {
  const src = await readFile(file);
  const size = src.length;
  if (size < 8) throw unsupported();
  const little =
    src[0] === 0x49 && src[1] === 0x49 && src.readUInt16LE(2) === 42;
  const big = src[0] === 0x4d && src[1] === 0x4d && src.readUInt16BE(2) === 42;
  if (!little && !big) throw unsupported();
  const u16 = (at: number) =>
    little ? src.readUInt16LE(at) : src.readUInt16BE(at);
  const u32 = (at: number) =>
    little ? src.readUInt32LE(at) : src.readUInt32BE(at);

  const entryValues = (at: number): Entry | null => {
    const type = u16(at + 2);
    const count = u32(at + 4);
    const width = type === 3 ? 2 : type === 4 || type === 13 ? 4 : 0;
    if (!width || count === 0 || count > MAX_TILES)
      return { at, type, count, values: [] };
    const bytes = width * count;
    const where = bytes <= 4 ? at + 8 : u32(at + 8);
    if (where + bytes > size) return null;
    const values: number[] = [];
    for (let i = 0; i < count; i++)
      values.push(width === 2 ? u16(where + i * 2) : u32(where + i * 4));
    return { at, type, count, values };
  };

  // Find the RAW picture: the biggest full-resolution JPEG XL IFD, in IFD0, its chain or the SubIFDs.
  let raw: Map<number, Entry> | null = null;
  const seen = new Set<number>();
  const queue = [u32(4)];
  while (queue.length && seen.size < MAX_IFDS) {
    const at = queue.shift()!;
    if (at < 8 || at + 2 > size || seen.has(at)) continue;
    seen.add(at);
    const count = u16(at);
    if (count === 0 || count > MAX_ENTRIES || at + 2 + count * 12 + 4 > size)
      continue;
    const tags = new Map<number, Entry>();
    for (let i = 0; i < count; i++) {
      const e = at + 2 + i * 12;
      const tag = u16(e);
      if (!Object.values(TAG).includes(tag as never)) continue;
      const entry = entryValues(e);
      if (entry) tags.set(tag, entry);
    }
    const next = u32(at + 2 + count * 12);
    if (next) queue.push(next);
    for (const sub of tags.get(TAG.subIfds)?.values ?? []) queue.push(sub);
    const first = (tag: number) => tags.get(tag)?.values[0] ?? 0;
    if (
      first(TAG.compression) !== JPEG_XL_COMPRESSION ||
      (first(TAG.subfileType) & 1) === 1
    )
      continue;
    const area = (m: Map<number, Entry>) =>
      (m.get(TAG.width)?.values[0] ?? 0) * (m.get(TAG.height)?.values[0] ?? 0);
    if (!raw || area(tags) > area(raw)) raw = tags;
  }
  if (!raw) throw unsupported();

  const first = (tag: number, fallback = 0) =>
    raw!.get(tag)?.values[0] ?? fallback;
  const width = first(TAG.width);
  const height = first(TAG.height);
  const channels = first(TAG.samplesPerPixel, 1);
  if (!width || !height || (channels !== 1 && channels !== 3))
    throw unsupported();
  if (raw.get(TAG.sampleFormat)?.values.some((v) => v !== 1))
    throw unsupported(); // floating-point RAW data
  // Tiles (what DNG 1.7 writers use), or strips: a strip is a tile as wide as the picture.
  const tiled = raw.has(TAG.tileOffsets);
  const offsets = raw.get(tiled ? TAG.tileOffsets : TAG.stripOffsets);
  const counts = raw.get(tiled ? TAG.tileByteCounts : TAG.stripByteCounts);
  const bps = raw.get(TAG.bitsPerSample);
  const tileW = tiled ? first(TAG.tileWidth) : width;
  const tileH = tiled
    ? first(TAG.tileLength)
    : Math.min(first(TAG.rowsPerStrip, height) || height, height);
  if (!offsets || !counts || !bps || !tileW || !tileH) throw unsupported();
  const across = Math.ceil(width / tileW);
  const down = Math.ceil(height / tileH);
  const tiles = across * down;
  if (offsets.values.length !== tiles || counts.values.length !== tiles)
    throw unsupported();
  const tileBytes = tileW * tileH * channels * 2;
  const total = size + tiles * tileBytes + 64 + tiles * 8 + channels * 2;
  if (total >= 2 ** 32 || total > opts.maxBytes)
    throw new ConvertError(
      "TOO_LARGE",
      "This photo is too large to develop on this server.",
    );

  // Decode every tile into its uncompressed place, after a copy of the original file.
  const dataAt = size + (size % 2);
  const out = Buffer.alloc(total);
  src.copy(out, 0);
  for (let t = 0; t < tiles; t++) {
    const at = offsets.values[t]!;
    const len = counts.values[t]!;
    if (!len || at + len > size) throw unsupported();
    const tile = await decode(src.subarray(at, at + len), t);
    if (
      tile.channels !== channels ||
      tile.width > tileW ||
      tile.height > tileH ||
      tile.samples.length < tile.width * tile.height * channels
    )
      throw unsupported();
    const base = dataAt + t * tileBytes;
    const rowSamples = tile.width * channels;
    for (let y = 0; y < tile.height; y++) {
      let o = base + y * tileW * channels * 2;
      for (let i = 0; i < rowSamples; i++, o += 2) {
        const v = tile.samples[y * rowSamples + i]!;
        little ? out.writeUInt16LE(v, o) : out.writeUInt16BE(v, o);
      }
    }
  }

  // Point the RAW IFD at the new data: LONG arrays after the data, entries rewritten in place.
  let tail = dataAt + tiles * tileBytes;
  const w16 = (v: number, at: number) =>
    little ? out.writeUInt16LE(v, at) : out.writeUInt16BE(v, at);
  const w32 = (v: number, at: number) =>
    little ? out.writeUInt32LE(v, at) : out.writeUInt32BE(v, at);
  const setEntry = (e: Entry, type: 3 | 4, values: number[]) => {
    const w = type === 3 ? 2 : 4;
    w16(type, e.at + 2);
    w32(values.length, e.at + 4);
    let where = e.at + 8;
    out.fill(0, where, where + 4);
    if (values.length * w > 4) {
      w32(tail, e.at + 8);
      where = tail;
      tail += values.length * w + ((values.length * w) % 2);
    }
    values.forEach((v, i) =>
      type === 3 ? w16(v, where + i * 2) : w32(v, where + i * 4),
    );
  };
  setEntry(raw.get(TAG.compression)!, 3, [1]);
  setEntry(bps, 3, new Array(channels).fill(16));
  setEntry(
    offsets,
    4,
    Array.from({ length: tiles }, (_, t) => dataAt + t * tileBytes),
  );
  // A strip is only as tall as the rows left in the picture; tiles always have their full size.
  setEntry(
    counts,
    4,
    Array.from({ length: tiles }, (_, t) =>
      tiled
        ? tileBytes
        : Math.min(tileH, height - t * tileH) * width * channels * 2,
    ),
  );
  await writeFile(to, out.subarray(0, tail));
}

/** libjxl's decoder, `djxl` (Debian's libjxl-tools). */
export class Djxl {
  private bin: string | null = null;

  async detect(): Promise<string | null> {
    this.bin = process.env.DJXL_PATH || (await which("djxl"));
    if (!this.bin) return null;
    try {
      const { output } = await run(this.bin, ["--version"], {
        timeoutMs: 5000,
      });
      const version = output.join(" ").match(/djxl v?([\d.]+)/)?.[1];
      if (!version) throw new Error("not djxl");
      return `libjxl ${version}`;
    } catch {
      this.bin = null;
      return null;
    }
  }

  /** Decodes the JPEG XL DNG `file` into an uncompressed DNG at `to`, working in `scratch`. */
  async uncompressDng(
    file: string,
    to: string,
    opts: { scratch: string; timeoutMs: number; maxBytes: number },
  ): Promise<void> {
    if (!this.bin) throw unsupported();
    const bin = this.bin;
    const dir = path.join(opts.scratch, "jxl-tiles");
    await mkdir(dir, { recursive: true });
    const deadline = Date.now() + opts.timeoutMs;
    try {
      await uncompressJxlDng(
        file,
        to,
        async (codestream, index) => {
          const input = path.join(dir, `${index}.jxl`);
          // djxl picks the format by the name: .ppm gives PGM for one channel and PPM for three.
          const output = path.join(dir, `${index}.ppm`);
          await writeFile(input, codestream);
          const left = deadline - Date.now();
          if (left <= 0) throw new ConvertError("TIMEOUT");
          const { code } = await run(bin, [input, output], {
            timeoutMs: left,
            env: {
              PATH: process.env.PATH ?? "",
              HOME: dir,
              LANG: "C.UTF-8",
              ...(process.env.LD_LIBRARY_PATH
                ? { LD_LIBRARY_PATH: process.env.LD_LIBRARY_PATH }
                : {}),
            },
          });
          if (code !== 0)
            throw new ConvertError(
              "CORRUPT",
              "The RAW file could not be developed: its JPEG XL data is damaged.",
            );
          const tile = readPnm(await readFile(output));
          await rm(input, { force: true });
          await rm(output, { force: true });
          return tile;
        },
        { maxBytes: opts.maxBytes },
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
}

/** Reads a binary PGM (P5) or PPM (P6), 8 or 16 bits per sample. */
export function readPnm(b: Buffer): DecodedTile {
  const fields: number[] = [];
  let i = 2;
  const magic = b.toString("latin1", 0, 2);
  if (magic !== "P5" && magic !== "P6") throw unsupported();
  while (fields.length < 3 && i < b.length) {
    const c = b[i]!;
    if (c === 0x23)
      while (i < b.length && b[i] !== 0x0a) i++; // a comment
    else if (c >= 0x30 && c <= 0x39) {
      let n = 0;
      while (i < b.length && b[i]! >= 0x30 && b[i]! <= 0x39)
        n = n * 10 + (b[i++]! - 0x30);
      fields.push(n);
      continue;
    }
    i++;
  }
  i++; // the single whitespace after maxval
  const [width = 0, height = 0, maxval = 0] = fields;
  const channels = magic === "P5" ? 1 : 3;
  const n = width * height * channels;
  const wide = maxval > 255;
  if (
    !width ||
    !height ||
    !maxval ||
    maxval > 65535 ||
    i + n * (wide ? 2 : 1) > b.length
  )
    throw unsupported();
  const samples = new Uint16Array(n);
  for (let k = 0; k < n; k++)
    samples[k] = wide ? b.readUInt16BE(i + k * 2) : b[i + k]!;
  return { width, height, channels, samples };
}
