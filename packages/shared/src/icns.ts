/**
 * Apple icon files (ICNS): a header, then entries of a four-letter type and their data. Modern icons keep a PNG in each entry; old
 * ones (Mac OS X 10.0 to 10.6) keep run-length-coded red, green and blue planes and a separate mask. Reading finds the largest picture;
 * writing makes the PNG entries Finder and every current system read.
 */

const ascii = (b: Uint8Array, at: number, n = 4) => String.fromCharCode(...b.subarray(at, at + n));
const u32 = (b: Uint8Array, at: number) => ((b[at]! << 24) | (b[at + 1]! << 16) | (b[at + 2]! << 8) | b[at + 3]!) >>> 0;
const isPng = (b: Uint8Array) => b.length > 24 && b[0] === 0x89 && ascii(b, 1, 3) === 'PNG';

export type IcnsPicture = { kind: 'png'; bytes: Uint8Array; width: number; height: number } | { kind: 'rgba'; bytes: Uint8Array; width: number; height: number };

/** Entries of the old kind: [red-green-blue type, mask type, size in pixels, extra bytes before the planes]. */
const LEGACY: Array<[string, string, number, number]> = [
  ['is32', 's8mk', 16, 0],
  ['il32', 'l8mk', 32, 0],
  ['ih32', 'h8mk', 48, 0],
  ['it32', 't8mk', 128, 4],
];

/** Decodes one run-length-coded plane of size × size bytes. */
function unpackPlane(data: Uint8Array, at: number, count: number): { plane: Uint8Array; next: number } {
  const plane = new Uint8Array(count);
  let out = 0;
  let i = at;
  while (out < count && i < data.length) {
    const b = data[i++]!;
    if (b < 128) {
      const n = b + 1;
      for (let k = 0; k < n && out < count; k++) plane[out++] = data[i++] ?? 0;
    } else {
      const n = b - 125;
      const v = data[i++] ?? 0;
      for (let k = 0; k < n && out < count; k++) plane[out++] = v;
    }
  }
  return { plane, next: i };
}

/** Every picture in the file, or null when it isn't an ICNS file. Pictures in JPEG 2000 (some old 256 and 512 pixel entries) are not read. */
export function readIcns(file: Uint8Array): IcnsPicture[] | null {
  if (file.length < 16 || ascii(file, 0) !== 'icns') return null;
  const total = Math.min(u32(file, 4), file.length);
  const entries = new Map<string, Uint8Array>();
  const pictures: IcnsPicture[] = [];
  for (let at = 8; at + 8 <= total; ) {
    const type = ascii(file, at);
    const len = u32(file, at + 4);
    if (len < 8 || at + len > total) break;
    const data = file.subarray(at + 8, at + len);
    entries.set(type, data);
    if (isPng(data)) pictures.push({ kind: 'png', bytes: data, width: u32(data, 16), height: u32(data, 20) });
    at += len;
  }
  for (const [rgbType, maskType, size, skip] of LEGACY) {
    const rgb = entries.get(rgbType);
    if (!rgb) continue;
    const count = size * size;
    let at = skip;
    const planes: Uint8Array[] = [];
    for (let c = 0; c < 3; c++) {
      const { plane, next } = unpackPlane(rgb, at, count);
      planes.push(plane);
      at = next;
    }
    const mask = entries.get(maskType);
    const bytes = new Uint8Array(count * 4);
    for (let i = 0; i < count; i++) {
      bytes[i * 4] = planes[0]![i]!;
      bytes[i * 4 + 1] = planes[1]![i]!;
      bytes[i * 4 + 2] = planes[2]![i]!;
      bytes[i * 4 + 3] = mask && mask.length >= count ? mask[i]! : 255;
    }
    pictures.push({ kind: 'rgba', bytes, width: size, height: size });
  }
  return pictures;
}

/** The largest picture of an ICNS file. */
export function largestIcnsPicture(file: Uint8Array): IcnsPicture | null {
  const all = readIcns(file);
  if (!all || all.length === 0) return null;
  return all.reduce((best, p) => (p.width * p.height > best.width * best.height ? p : best));
}

/** The sizes written, with the entry type each is stored under. Entries for 1024 pixels need a 1024 pixel picture, so they are used only then. */
export const ICNS_SIZES: ReadonlyArray<readonly [type: string, size: number]> = [
  ['icp4', 16],
  ['icp5', 32],
  ['icp6', 64],
  ['ic07', 128],
  ['ic08', 256],
  ['ic09', 512],
  ['ic10', 1024],
];

/** An ICNS file around PNG pictures, one per entry type. */
export function buildIcns(entries: Array<{ type: string; png: Uint8Array }>): Uint8Array {
  const total = 8 + entries.reduce((n, e) => n + 8 + e.png.length, 0);
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  out.set([0x69, 0x63, 0x6e, 0x73], 0);
  view.setUint32(4, total);
  let at = 8;
  for (const e of entries) {
    for (let i = 0; i < 4; i++) out[at + i] = e.type.charCodeAt(i);
    view.setUint32(at + 4, 8 + e.png.length);
    out.set(e.png, at + 8);
    at += 8 + e.png.length;
  }
  return out;
}
