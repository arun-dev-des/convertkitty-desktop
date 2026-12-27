/**
 * What a GIMP file (XCF) needs in memory, read from its header and its layers' headers without decoding a pixel. ImageMagick
 * loads every layer before it merges them, at 4 bytes a pixel, inside WebAssembly that cannot pass 4 GB: a file of 36 layers
 * of 28 megapixels needed 3,970 MB (2026-10-30), a few more layers and it would have crashed after a long wait.
 */
import { open } from 'node:fs/promises';

/** Layers read at most: more than this is refused whatever their size. */
const MAX_LAYERS = 2_000;
/** What the picture process may use for a GIMP file: just under WebAssembly's 4 GiB, which it cannot pass. */
export const XCF_MEMORY_BUDGET = 4_000 * 1024 * 1024;

export interface XcfFootprint {
  width: number;
  height: number;
  layers: number;
  /** All layers' pixels together. */
  layerPixels: number;
  /** What converting it needs, estimated; fitted to a measurement: 640 megapixels of layers and a 234 MB file took 3,970 MiB. */
  bytes: number;
}

/** Reads the canvas and the layers of a GIMP file; null when it is not one this can read (the converter then says why). */
export async function xcfFootprint(file: string): Promise<XcfFootprint | null> {
  const fh = await open(file, 'r');
  try {
    const { size } = await fh.stat();
    let at = 0;
    const read = async (n: number): Promise<Buffer | null> => {
      if (at + n > size) return null;
      const buf = Buffer.alloc(n);
      const { bytesRead } = await fh.read(buf, 0, n, at);
      at += n;
      return bytesRead === n ? buf : null;
    };
    const magic = await read(14);
    if (!magic || magic.toString('latin1', 0, 9) !== 'gimp xcf ') return null;
    const tag = magic.toString('latin1', 9, 13);
    const version = tag === 'file' ? 0 : /^v\d{3}$/.test(tag) ? Number(tag.slice(1)) : -1;
    if (version < 0) return null;
    const head = await read(version >= 4 ? 16 : 12);
    if (!head) return null;
    const width = head.readUInt32BE(0);
    const height = head.readUInt32BE(4);
    // The image's properties, up to PROP_END (type 0).
    for (let i = 0; i < 10_000; i++) {
      const prop = await read(8);
      if (!prop) return null;
      const type = prop.readUInt32BE(0);
      const length = prop.readUInt32BE(4);
      if (type === 0) break;
      at += length;
      if (at > size) return null;
    }
    // Then the layers' offsets (64-bit from version 11), ending with 0.
    const wide = version >= 11;
    const offsets: number[] = [];
    for (;;) {
      const p = await read(wide ? 8 : 4);
      if (!p) return null;
      const offset = wide ? Number(p.readBigUInt64BE(0)) : p.readUInt32BE(0);
      if (offset === 0) break;
      offsets.push(offset);
      if (offsets.length > MAX_LAYERS) break;
    }
    let layerPixels = 0;
    for (const offset of offsets) {
      if (offset + 8 > size) return null;
      at = offset;
      const dims = await read(8);
      if (!dims) return null;
      layerPixels += dims.readUInt32BE(0) * dims.readUInt32BE(4);
    }
    // The layers at 4 bytes a pixel, the merged picture and its copy, the file three times over (read, handed to WebAssembly,
    // held while decoding), and the program.
    const bytes = layerPixels * 4 + width * height * 8 + size * 3 + 650 * 1024 * 1024;
    return { width, height, layers: offsets.length, layerPixels, bytes };
  } finally {
    await fh.close();
  }
}

/** The refusal for a GIMP file too big to convert here, or null when it fits. */
export function xcfTooBig(f: XcfFootprint): string | null {
  if (f.bytes <= XCF_MEMORY_BUDGET && f.layers <= MAX_LAYERS) return null;
  const mp = Math.round(f.layerPixels / 1e6).toLocaleString('en-US');
  return `This GIMP file has ${f.layers.toLocaleString('en-US')} layers (${mp} megapixels in all), more than can be converted here at once. In GIMP, merge or delete some layers, or export a flattened copy (File, Export As, PNG), and convert that.`;
}
