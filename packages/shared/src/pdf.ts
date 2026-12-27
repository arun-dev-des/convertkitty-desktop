/**
 * A PDF of pictures that holds each one exactly as a PNG does: the PNG's own compressed data goes into the PDF as it is, and the PDF's
 * Flate filter with PNG prediction (Predictor 15) reads it. ImageMagick writes the pixels with plain Flate and no prediction, which for
 * a photograph is about 30% larger, and it leaves oxipng's careful work behind. Only pictures PDF can hold in this form qualify:
 * opaque, not interlaced, 8 bits (or palette/gray down to 1 bit). The others go through ImageMagick.
 */

const u32 = (b: Uint8Array, at: number) => ((b[at]! << 24) | (b[at + 1]! << 16) | (b[at + 2]! << 8) | b[at + 3]!) >>> 0;

export interface PdfPicture {
  width: number;
  height: number;
  /** DeviceGray, DeviceRGB or an Indexed palette. */
  colors: 1 | 3;
  bits: number;
  palette?: Uint8Array;
  /** The concatenated IDAT data of the PNG: a zlib stream with PNG filters. */
  data: Uint8Array;
  /** Pixels per metre, when the PNG says (pHYs); the page is sized from it. */
  pixelsPerMetre?: number;
}

/** What a PNG file needs to go into a PDF, or null when it can't go in as it is. */
export function readPngForPdf(png: Uint8Array): PdfPicture | null {
  if (png.length < 33 || png[0] !== 0x89 || png[1] !== 0x50) return null;
  let width = 0;
  let height = 0;
  let depth = 0;
  let type = -1;
  let interlace = 0;
  let palette: Uint8Array | undefined;
  let ppm: number | undefined;
  const idat: Uint8Array[] = [];
  for (let at = 8; at + 8 <= png.length; ) {
    const length = u32(png, at);
    const name = String.fromCharCode(png[at + 4]!, png[at + 5]!, png[at + 6]!, png[at + 7]!);
    const body = png.subarray(at + 8, at + 8 + length);
    if (at + 12 + length > png.length) return null;
    if (name === 'IHDR') {
      width = u32(body, 0);
      height = u32(body, 4);
      depth = body[8]!;
      type = body[9]!;
      interlace = body[12]!;
    } else if (name === 'PLTE') palette = body;
    else if (name === 'tRNS') return null; // transparency: not in this form
    else if (name === 'pHYs' && body[8] === 1) ppm = u32(body, 0);
    else if (name === 'IDAT') idat.push(body);
    else if (name === 'IEND') break;
    at += 12 + length;
  }
  if (!width || !height || interlace !== 0 || idat.length === 0) return null;
  const okDepth = type === 2 ? depth === 8 : type === 0 || type === 3 ? [1, 2, 4, 8].includes(depth) : false;
  if (!okDepth || (type === 3 && (!palette || palette.length === 0))) return null;
  const total = idat.reduce((n, b) => n + b.length, 0);
  const data = new Uint8Array(total);
  let pos = 0;
  for (const b of idat) (data.set(b, pos), (pos += b.length));
  return { width, height, colors: type === 2 ? 3 : 1, bits: depth, palette: type === 3 ? palette : undefined, data, pixelsPerMetre: ppm };
}

const latin1 = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);
const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
const num = (n: number) => String(Math.round(n * 100) / 100);

/** A PDF with one page for each picture, each page the size of the picture at 72 dots per inch (or its own, when the PNG says). */
export function buildPdf(pictures: PdfPicture[]): Uint8Array {
  const parts: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (...chunks: Array<string | Uint8Array>) => {
    for (const c of chunks) {
      const bytes = typeof c === 'string' ? latin1(c) : c;
      parts.push(bytes);
      length += bytes.length;
    }
  };
  const object = (n: number, ...body: Array<string | Uint8Array>) => {
    offsets[n] = length;
    push(`${n} 0 obj\n`, ...body, '\nendobj\n');
  };
  push('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
  // Objects: 1 catalog, 2 page tree, then for picture i: 3+3i page, 4+3i contents, 5+3i image.
  object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  object(2, `<< /Type /Pages /Count ${pictures.length} /Kids [${pictures.map((_, i) => `${3 + 3 * i} 0 R`).join(' ')}] >>`);
  for (const [i, p] of pictures.entries()) {
    const scale = p.pixelsPerMetre && p.pixelsPerMetre > 0 ? 72 / (p.pixelsPerMetre * 0.0254) : 1;
    const w = num(p.width * scale);
    const h = num(p.height * scale);
    const page = 3 + 3 * i;
    const content = `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`;
    object(page, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Contents ${page + 1} 0 R /Resources << /XObject << /Im0 ${page + 2} 0 R >> >> >>`);
    object(page + 1, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    const space = p.palette ? `[/Indexed /DeviceRGB ${p.palette.length / 3 - 1} <${hex(p.palette)}>]` : p.colors === 3 ? '/DeviceRGB' : '/DeviceGray';
    object(
      page + 2,
      `<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace ${space} /BitsPerComponent ${p.bits} /Filter /FlateDecode /DecodeParms << /Predictor 15 /Colors ${p.palette ? 1 : p.colors} /BitsPerComponent ${p.bits} /Columns ${p.width} >> /Length ${p.data.length} >>\nstream\n`,
      p.data,
      '\nendstream',
    );
  }
  const count = 3 + 3 * pictures.length;
  const xref = length;
  push(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let n = 1; n < count; n++) push(`${String(offsets[n]).padStart(10, '0')} 00000 n \n`);
  push(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(length);
  let at = 0;
  for (const part of parts) (out.set(part, at), (at += part.length));
  return out;
}
