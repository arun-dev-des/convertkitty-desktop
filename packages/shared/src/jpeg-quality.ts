/** Works out how a JPEG was saved, so it can be saved again without growing. */

/** The luminance quantization table of the Independent JPEG Group's encoder at quality 50: every table is this scaled. */
const STANDARD_LUMINANCE = [
  16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62, 18, 22, 37, 56, 68, 109, 103,
  77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99,
];

/**
 * The quality (1 to 100) a JPEG was saved at, worked out from its quantization table; 0 when it can't be told. A picture saved at
 * 70 is converted again at 70, not at a higher quality that would only make the file larger.
 */
export function estimateJpegQuality(jpeg: Uint8Array): number {
  if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8) return 0;
  let at = 2;
  while (at + 4 < jpeg.length) {
    if (jpeg[at] !== 0xff) return 0;
    const marker = jpeg[at + 1]!;
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      at += 2;
      continue;
    }
    const length = (jpeg[at + 2]! << 8) | jpeg[at + 3]!;
    if (marker === 0xda || marker === 0xd9) return 0; // the picture data starts without a table
    if (marker === 0xdb) {
      // A table: a byte of precision and id, then 64 values in zigzag order (the standard table is in natural order, so the values are
      // compared as a whole: their average ratio does not depend on the order).
      const precision = jpeg[at + 4]! >> 4;
      const start = at + 5;
      if (precision !== 0 || start + 64 > jpeg.length) return 0;
      let sum = 0;
      for (let i = 0; i < 64; i++) sum += jpeg[start + i]!;
      const standard = STANDARD_LUMINANCE.reduce((a, b) => a + b, 0);
      const scale = (sum / standard) * 100;
      const quality = scale <= 100 ? (200 - scale) / 2 : 5000 / scale;
      return Math.max(1, Math.min(100, Math.round(quality)));
    }
    at += 2 + length;
  }
  return 0;
}
