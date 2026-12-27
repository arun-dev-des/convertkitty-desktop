/**
 * A minimal ZIP writer for the browser: files stored without compression (the pictures inside are compressed already), names in
 * UTF-8, no ZIP64 (so up to 4 GB in all and 65,535 files, far above what a conversion makes). The archive converter uses 7-Zip
 * for its own ZIPs; this is for the pictures-to-ZIP case, so the picture page does not have to load 7-Zip as well.
 */
export interface ZipFile {
  name: string;
  data: Uint8Array;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Now, in the DOS date and time ZIP stores. */
function dosTime(date: Date): { time: number; date: number } {
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1),
    date: ((Math.max(date.getFullYear(), 1980) - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

/** UTF-8 bytes of a string (this package has no DOM or Node types to take TextEncoder from). */
export function utf8(text: string): Uint8Array {
  const bytes: number[] = [];
  for (const char of text) {
    const c = char.codePointAt(0)!;
    if (c < 0x80) bytes.push(c);
    else if (c < 0x800) bytes.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else bytes.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return Uint8Array.from(bytes);
}

/** Pictures, video and archives are compressed already; compressing them again only costs time. */
const ALREADY_COMPRESSED = /\.(png|jpe?g|jfif|webp|avif|heic|heif|gif|zip|7z|rar|gz|bz2|xz|mp[34]|m4a|aac|webm|mkv|mov|flac|wma|wmv|pdf|icns|ico)$/i;

/** Compresses bytes as raw Deflate (the form a ZIP holds). The browser's CompressionStream is one; Node's zlib is another. */
export type Deflate = (data: Uint8Array) => Promise<Uint8Array>;

/**
 * A ZIP in which the files that compress (text: SVG, HTML, PostScript, DXF) are deflated, and the rest are stored. Without a
 * `deflate` it stores everything, as zipStore does.
 */
export async function zipCompressed(files: ZipFile[], deflate?: Deflate, now = new Date()): Promise<Uint8Array> {
  if (!deflate) return zipStore(files, now);
  const packed = await Promise.all(
    files.map(async (file) => {
      if (ALREADY_COMPRESSED.test(file.name) || file.data.length < 64) return { file, method: 0, data: file.data };
      const small = await deflate(file.data);
      return small.length < file.data.length ? { file, method: 8, data: small } : { file, method: 0, data: file.data };
    }),
  );
  return build(packed, now);
}

export function zipStore(files: ZipFile[], now = new Date()): Uint8Array {
  return build(files.map((file) => ({ file, method: 0, data: file.data })), now);
}

interface Packed {
  file: ZipFile;
  /** 0 stored, 8 deflated. */
  method: number;
  /** The bytes as they go into the ZIP (the file's own, or deflated). */
  data: Uint8Array;
}

function build(files: Packed[], now: Date): Uint8Array {
  if (files.length > 0xffff) throw new RangeError('Too many files for a ZIP.');
  const stamp = dosTime(now);
  const entries = files.map((p) => ({ ...p, name: utf8(p.file.name), crc: crc32(p.file.data) }));
  const total = entries.reduce((n, e) => n + 30 + e.name.length + e.data.length + 46 + e.name.length, 22);
  if (total > 0xffffffff) throw new RangeError('Too much data for a ZIP.');
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  let pos = 0;
  const offsets: number[] = [];
  for (const e of entries) {
    offsets.push(pos);
    view.setUint32(pos, 0x04034b50, true);
    view.setUint16(pos + 4, 20, true); // version needed
    view.setUint16(pos + 6, 0x0800, true); // UTF-8 names
    view.setUint16(pos + 8, e.method, true);
    view.setUint16(pos + 10, stamp.time, true);
    view.setUint16(pos + 12, stamp.date, true);
    view.setUint32(pos + 14, e.crc, true);
    view.setUint32(pos + 18, e.data.length, true);
    view.setUint32(pos + 22, e.file.data.length, true);
    view.setUint16(pos + 26, e.name.length, true);
    view.setUint16(pos + 28, 0, true);
    out.set(e.name, pos + 30);
    out.set(e.data, pos + 30 + e.name.length);
    pos += 30 + e.name.length + e.data.length;
  }
  const centralStart = pos;
  for (const [i, e] of entries.entries()) {
    view.setUint32(pos, 0x02014b50, true);
    view.setUint16(pos + 4, 20, true); // version made by
    view.setUint16(pos + 6, 20, true);
    view.setUint16(pos + 8, 0x0800, true);
    view.setUint16(pos + 10, e.method, true);
    view.setUint16(pos + 12, stamp.time, true);
    view.setUint16(pos + 14, stamp.date, true);
    view.setUint32(pos + 16, e.crc, true);
    view.setUint32(pos + 20, e.data.length, true);
    view.setUint32(pos + 24, e.file.data.length, true);
    view.setUint16(pos + 28, e.name.length, true);
    view.setUint16(pos + 30, 0, true); // extra
    view.setUint16(pos + 32, 0, true); // comment
    view.setUint16(pos + 34, 0, true); // disk
    view.setUint16(pos + 36, 0, true); // internal attributes
    view.setUint32(pos + 38, 0, true); // external attributes
    view.setUint32(pos + 42, offsets[i]!, true);
    out.set(e.name, pos + 46);
    pos += 46 + e.name.length;
  }
  view.setUint32(pos, 0x06054b50, true);
  view.setUint16(pos + 4, 0, true);
  view.setUint16(pos + 6, 0, true);
  view.setUint16(pos + 8, entries.length, true);
  view.setUint16(pos + 10, entries.length, true);
  view.setUint32(pos + 12, pos - centralStart, true);
  view.setUint32(pos + 16, centralStart, true);
  view.setUint16(pos + 20, 0, true);
  return out;
}
