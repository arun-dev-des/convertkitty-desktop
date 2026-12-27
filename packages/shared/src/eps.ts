/**
 * EPS with a preview picture (ERR-0062, 2026-11-09). Most apps today can't run PostScript: LibreOffice, Word, macOS Preview and most
 * viewers show an EPS only through a preview stored with it, and otherwise draw a grey box with the file's header lines ("Creator: cairo
 * 1.16.0"). A visitor reported exactly that box for seven Illustrator → EPS results. Every EPS ConvertKitty hands over now carries a TIFF
 * preview, in the DOS EPS layout that Illustrator and every Windows design app write: a 30-byte header, the PostScript unchanged, the TIFF.
 */

/** The DOS EPS header's first four bytes. */
export const DOS_EPS_MAGIC = [0xc5, 0xd0, 0xd3, 0xc6] as const;
/** The preview's long side at most, in pixels (Illustrator's own preview is drawn at 72 dpi; a large drawing is drawn smaller). */
export const EPS_PREVIEW_MAX_SIDE = 1000;

export const isDosEps = (b: Uint8Array) => b.length >= 30 && DOS_EPS_MAGIC.every((v, i) => b[i] === v);

/** The PostScript and a TIFF picture of it as one DOS EPS file. */
export function wrapDosEps(ps: Uint8Array, tiff: Uint8Array): Uint8Array {
  const out = new Uint8Array(30 + ps.length + tiff.length);
  const view = new DataView(out.buffer);
  out.set(DOS_EPS_MAGIC, 0);
  view.setUint32(4, 30, true); // the PostScript: where and how long
  view.setUint32(8, ps.length, true);
  view.setUint32(12, 0, true); // no WMF preview
  view.setUint32(16, 0, true);
  view.setUint32(20, 30 + ps.length, true); // the TIFF preview
  view.setUint32(24, tiff.length, true);
  view.setUint16(28, 0xffff, true); // "no checksum", as the format allows
  out.set(ps, 30);
  out.set(tiff, 30 + ps.length);
  return out;
}

/** The parts of a DOS EPS file, or null when it isn't one (or its offsets don't fit the file). */
export function readDosEps(b: Uint8Array): { ps: Uint8Array; tiff: Uint8Array | null } | null {
  if (!isDosEps(b)) return null;
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const [psAt, psLength, tiffAt, tiffLength] = [view.getUint32(4, true), view.getUint32(8, true), view.getUint32(20, true), view.getUint32(24, true)];
  if (psAt + psLength > b.length || tiffAt + tiffLength > b.length) return null;
  return { ps: b.subarray(psAt, psAt + psLength), tiff: tiffLength ? b.subarray(tiffAt, tiffAt + tiffLength) : null };
}

/** The resolution that draws a page of this size (in points, from %%BoundingBox) at 72 dpi, or smaller so its long side fits the preview. */
export function epsPreviewDpi(widthPt: number, heightPt: number): number {
  const longest = Math.max(widthPt, heightPt);
  if (!(longest > 0)) return 72;
  return Math.max(1, Math.min(72, Math.floor(((EPS_PREVIEW_MAX_SIDE * 72) / longest) * 100) / 100));
}

/** The %%BoundingBox of an EPS (from its first bytes): width and height in points, or null when it is missing or "(atend)". */
export function epsBoundingBox(head: string): { width: number; height: number } | null {
  const m = /%%BoundingBox:\s*(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)/.exec(head);
  if (!m) return null;
  const [x1, y1, x2, y2] = m.slice(1).map(Number) as [number, number, number, number];
  const width = x2 - x1;
  const height = y2 - y1;
  return width > 0 && height > 0 ? { width, height } : null;
}
