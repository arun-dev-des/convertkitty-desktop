/**
 * What kind of GIMP file (XCF) a file is, from its first 30 bytes: the colour type and the precision. ImageMagick, which reads XCF
 * in the browser, reads only 8-bit RGB and greyscale; GIMP 2.10 and 3 also save 16 and 32 bits (integer or floating point) and
 * indexed colour, which it can't read (ERR-0059). Those go to the server, where GIMP itself reads them.
 */

/** Bytes needed from the start of the file. */
export const XCF_HEAD_BYTES = 30;

export interface XcfKind {
  /** 0 for the original format ("gimp xcf file"), else the number of "gimp xcf v011". */
  version: number;
  color: 'rgb' | 'gray' | 'indexed';
  /** Bits per channel. */
  bits: 8 | 16 | 32 | 64;
  float: boolean;
}

const latin1 = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n));
const u32 = (b: Uint8Array, at: number) => ((b[at]! << 24) | (b[at + 1]! << 16) | (b[at + 2]! << 8) | b[at + 3]!) >>> 0;

/** The precision field (docs: devel-docs/xcf.txt in GIMP), which was numbered three ways as the format grew. */
function precision(version: number, p: number): Pick<XcfKind, 'bits' | 'float'> | null {
  if (version < 4) return { bits: 8, float: false };
  if (version === 4) return ([{ bits: 8, float: false }, { bits: 16, float: false }, { bits: 32, float: false }, { bits: 16, float: true }, { bits: 32, float: true }] as const)[p] ?? null;
  // 100 and 150 are the linear and the gamma 8-bit, 200 and 250 the 16-bit, and so on: the hundred says the depth.
  const table: Record<number, Pick<XcfKind, 'bits' | 'float'>> =
    version <= 6
      ? { 100: { bits: 8, float: false }, 200: { bits: 16, float: false }, 300: { bits: 32, float: false }, 400: { bits: 16, float: true }, 500: { bits: 32, float: true } }
      : { 100: { bits: 8, float: false }, 200: { bits: 16, float: false }, 300: { bits: 32, float: false }, 500: { bits: 16, float: true }, 600: { bits: 32, float: true }, 700: { bits: 64, float: true } };
  return table[Math.floor(p / 100) * 100] ?? null;
}

/** The kind of GIMP file, or null when these bytes are not the start of one (or one this doesn't know). */
export function readXcfKind(head: Uint8Array): XcfKind | null {
  if (head.length < 26 || latin1(head, 0, 9) !== 'gimp xcf ' || head[13] !== 0) return null;
  const tag = latin1(head, 9, 4);
  const version = tag === 'file' ? 0 : /^v\d{3}$/.test(tag) ? Number(tag.slice(1)) : -1;
  if (version < 0) return null;
  const color = (['rgb', 'gray', 'indexed'] as const)[u32(head, 22)];
  if (!color) return null;
  if (version >= 4 && head.length < XCF_HEAD_BYTES) return null;
  const p = precision(version, version >= 4 ? u32(head, 26) : 0);
  return p ? { version, color, ...p } : null;
}

/** Whether the browser's picture engine (ImageMagick) reads this kind: 8-bit RGB or greyscale. */
export const xcfReadsInBrowser = (k: XcfKind): boolean => k.bits === 8 && !k.float && k.color !== 'indexed';

/** "16-bit", "32-bit floating-point", "indexed-colour": how the kind is named to a visitor. */
export function xcfKindLabel(k: XcfKind): string {
  if (k.color === 'indexed') return 'indexed-colour';
  return `${k.bits}-bit${k.float ? ' floating-point' : ''}`;
}

/** Why the browser can't convert this file although it can convert its format, or null. Only GIMP files have such kinds so far. */
export function browserCantRead(from: string | null, head: Uint8Array | undefined): string | null {
  if (from !== 'xcf' || !head) return null;
  const kind = readXcfKind(head);
  return kind && !xcfReadsInBrowser(kind) ? `This is a ${xcfKindLabel(kind)} GIMP file, which your browser can't read, so it will be converted on the server.` : null;
}
