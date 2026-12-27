import { mkdir, open, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { deflateSync } from 'node:zlib';
import type { Ghostscript } from './ghostscript.ts';

/**
 * Photoshop DCS 2.0 EPS files (Desktop Color Separations, ERR-0169). A print-shop format: the file holds the cyan, magenta,
 * yellow and black plates as separate EPS files, listed in the header as `%%PlateFile: (Cyan) EPS #<offset> <size>`, after a main
 * ("composite") picture that Photoshop may save empty, or only at 72 ppi. Ghostscript draws only that composite, so such files
 * came out as blank white pages reported as a success. Here the four plates are drawn one by one (each is a grey picture of one
 * ink) and put back together as one CMYK picture, written as a plain EPS for the rest of the pipeline.
 */

export interface DcsPlate {
  name: string;
  offset: number;
  size: number;
}

export interface DcsLayout {
  plates: DcsPlate[];
  /** Process plates missing for a CMYK picture, or spot plates (a Pantone ink) that can't be part of one. */
  skipped: string[];
  bbox: [number, number, number, number];
  /** The picture's size in pixels (%ImageData), when the header says it. */
  pixels: { width: number; height: number } | null;
}

const PROCESS = ['Cyan', 'Magenta', 'Yellow', 'Black'] as const;
/** The header comments are at the start of the PostScript; plates are listed there. */
export const DCS_HEAD_BYTES = 64 * 1024;

/** Where the PostScript starts: after the 30-byte binary header of a "DOS EPS" (with a TIFF or WMF preview), else at 0. */
export function postScriptStart(head: Buffer): number {
  return head.length >= 8 && head.readUInt32LE(0) === 0xc6d3d0c5 ? head.readUInt32LE(4) : 0;
}

/** The DCS 2.0 plates of an EPS, or null when it is not a DCS 2.0 file with all four process plates. `head` = the file's start. */
export function dcsLayout(head: Buffer, fileSize: number): DcsLayout | null {
  const start = postScriptStart(head);
  return dcsLayoutAt(head.subarray(start, start + DCS_HEAD_BYTES), fileSize);
}

/** dcsLayout, given the start of the PostScript itself (plate offsets are of the whole file). */
export function dcsLayoutAt(postScript: Buffer, fileSize: number): DcsLayout | null {
  const text = postScript.subarray(0, DCS_HEAD_BYTES).toString('latin1');
  const end = text.indexOf('%%EndComments');
  const comments = end >= 0 ? text.slice(0, end) : text;
  const listed = [...comments.matchAll(/^%%PlateFile:\s*\(([^)]{1,64})\)\s+EPS\s+#(\d+)\s+(\d+)/gm)].map((m) => ({ name: m[1]!, offset: Number(m[2]), size: Number(m[3]) }));
  if (!listed.length) return null;
  const box = /^%%BoundingBox:\s*(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)/m.exec(comments);
  if (!box) return null;
  const bbox = box.slice(1, 5).map(Number) as [number, number, number, number];
  if (!(bbox[2] > bbox[0] && bbox[3] > bbox[1])) return null;
  const plates = PROCESS.map((name) => listed.find((p) => p.name === name)).filter((p): p is DcsPlate => !!p && p.size > 0 && p.offset + p.size <= fileSize);
  if (plates.length !== PROCESS.length) return null;
  const data = /^%ImageData:\s*(\d+)\s+(\d+)/m.exec(text);
  return {
    plates,
    skipped: listed.filter((p) => !PROCESS.includes(p.name as (typeof PROCESS)[number])).map((p) => p.name),
    bbox,
    pixels: data ? { width: Number(data[1]), height: Number(data[2]) } : null,
  };
}

/** The pixels of a binary greyscale PGM (P5, 8 bit), as Ghostscript's pgmraw device writes it (with a comment line). */
export function readPgm(buf: Buffer): { width: number; height: number; pixels: Buffer } {
  const head = buf.subarray(0, 512).toString('latin1');
  const m = /^P5\s+(?:#[^\n]*\n\s*)*(\d+)\s+(\d+)\s+(\d+)\s/.exec(head);
  if (!m || m[3] !== '255') throw new Error('not an 8-bit PGM');
  const width = Number(m[1]);
  const height = Number(m[2]);
  const pixels = buf.subarray(m[0].length, m[0].length + width * height);
  if (pixels.length !== width * height) throw new Error('PGM too short');
  return { width, height, pixels };
}

/** Adobe ASCII85, as PostScript's ASCII85Decode reads it: groups of five, "z" for four zero bytes, ending with "~>". */
export function ascii85(data: Buffer): Buffer {
  const out: string[] = [];
  let line = '';
  const push = (s: string) => {
    line += s;
    if (line.length >= 76) {
      out.push(line);
      line = '';
    }
  };
  for (let i = 0; i < data.length; i += 4) {
    const n = Math.min(4, data.length - i);
    const v = ((data[i]! << 24) | ((data[i + 1] ?? 0) << 16) | ((data[i + 2] ?? 0) << 8) | (data[i + 3] ?? 0)) >>> 0;
    if (v === 0 && n === 4) {
      push('z');
      continue;
    }
    let x = v;
    const digits = new Array<string>(5);
    for (let k = 4; k >= 0; k--) {
      digits[k] = String.fromCharCode(33 + (x % 85));
      x = Math.floor(x / 85);
    }
    push(digits.slice(0, n + 1).join(''));
  }
  out.push(line + '~>');
  return Buffer.from(out.join('\n'), 'latin1');
}

/**
 * One EPS that draws the four plates as a CMYK picture filling the bounding box. A plate is a grey picture where dark is ink, so each
 * ink's value is 255 minus the grey. The data is deflated and ASCII85-encoded, which every PostScript reader takes.
 */
export function compositeEps(plates: Array<{ width: number; height: number; pixels: Buffer }>, bbox: [number, number, number, number]): Buffer {
  const { width, height } = plates[0]!;
  if (plates.some((p) => p.width !== width || p.height !== height)) throw new Error('plates differ in size');
  const cmyk = Buffer.alloc(width * height * 4);
  for (let c = 0; c < 4; c++) {
    const px = plates[c]!.pixels;
    for (let i = 0; i < px.length; i++) cmyk[i * 4 + c] = 255 - px[i]!;
  }
  const [x0, y0, x1, y1] = bbox;
  const header = [
    '%!PS-Adobe-3.0 EPSF-3.0',
    `%%BoundingBox: ${Math.floor(x0)} ${Math.floor(y0)} ${Math.ceil(x1)} ${Math.ceil(y1)}`,
    `%%HiResBoundingBox: ${x0} ${y0} ${x1} ${y1}`,
    '%%Creator: ConvertKitty (DCS 2.0 plates combined)',
    '%%EndComments',
    'gsave',
    `${x0} ${y0} translate ${x1 - x0} ${y1 - y0} scale`,
    '/DeviceCMYK setcolorspace',
    `<< /ImageType 1 /Width ${width} /Height ${height} /BitsPerComponent 8 /Decode [0 1 0 1 0 1 0 1]`,
    `   /ImageMatrix [${width} 0 0 -${height} 0 ${height}] /DataSource currentfile /ASCII85Decode filter /FlateDecode filter >> image`,
    '',
  ].join('\n');
  return Buffer.concat([Buffer.from(header, 'latin1'), ascii85(deflateSync(cmyk, { level: 6 })), Buffer.from('\ngrestore\nshowpage\n%%EOF\n', 'latin1')]);
}

/** Copies each plate out of the file into `dir` as its own EPS. */
export async function extractPlates(input: string, layout: DcsLayout, dir: string): Promise<string[]> {
  const fh = await open(input, 'r');
  try {
    const out: string[] = [];
    for (const p of layout.plates) {
      const buf = Buffer.alloc(p.size);
      await fh.read(buf, 0, p.size, p.offset);
      const file = path.join(dir, `plate-${p.name.toLowerCase()}.eps`);
      await writeFile(file, buf);
      out.push(file);
    }
    return out;
  } finally {
    await fh.close();
  }
}

/** The most pixels a combined picture may have (four plates and the CMYK copy are held in memory: about 5 bytes a pixel). */
export const DCS_MAX_PIXELS = 40_000_000;

/**
 * A DCS 2.0 EPS rebuilt from its plates as one CMYK EPS in `dir`, or null when the file is not DCS 2.0 (then it is converted as it
 * is). The plates are drawn at the picture's own resolution (from %ImageData), at most DCS_MAX_PIXELS.
 */
export async function combineDcs(gs: Ghostscript, input: string, dir: string, opts: { timeoutMs: number; maxBytes: number }): Promise<{ path: string; skipped: string[] } | null> {
  // A DOS EPS keeps its PostScript after the preview picture (270 KB in a visitor's file): the comments are read where it starts.
  const fh = await open(input, 'r');
  let head: Buffer;
  let size: number;
  let start: number;
  try {
    size = (await fh.stat()).size;
    const dos = Buffer.alloc(Math.min(size, 30));
    await fh.read(dos, 0, dos.length, 0);
    start = postScriptStart(dos);
    if (start >= size) return null;
    head = Buffer.alloc(Math.min(size - start, DCS_HEAD_BYTES));
    await fh.read(head, 0, head.length, start);
  } finally {
    await fh.close();
  }
  const layout = dcsLayoutAt(head, size);
  if (!layout) return null;
  const [x0, y0, x1, y1] = layout.bbox;
  const inches = { w: (x1 - x0) / 72, h: (y1 - y0) / 72 };
  let dpi = layout.pixels ? layout.pixels.width / inches.w : 300;
  const fit = Math.sqrt(DCS_MAX_PIXELS / (inches.w * dpi * inches.h * dpi));
  if (fit < 1) dpi *= fit;
  dpi = Math.max(36, Math.min(1200, dpi));
  await mkdir(dir, { recursive: true });
  const files = await extractPlates(input, layout, dir);
  const plates = [];
  for (const file of files) {
    const started = Date.now();
    plates.push(readPgm(await gs.drawGray(file, file.replace(/\.eps$/, '.pgm'), { dpi: Math.round(dpi * 1000) / 1000, timeoutMs: opts.timeoutMs, maxBytes: opts.maxBytes })));
    opts.timeoutMs -= Date.now() - started;
  }
  const out = path.join(dir, 'dcs-combined.eps');
  await writeFile(out, compositeEps(plates, layout.bbox));
  return { path: out, skipped: layout.skipped };
}
