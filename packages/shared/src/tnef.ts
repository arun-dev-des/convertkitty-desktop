/**
 * winmail.dat: Outlook's TNEF ("Transport Neutral Encapsulation Format", [MS-OXTNEF]). When Outlook sends mail in its own rich
 * format to someone who doesn't use Outlook, the attachments (and often the message text) arrive packed in one file called
 * winmail.dat (or ATT00001.dat, or .tnef). 7-Zip can't read it, so this reads it in plain TypeScript: in the browser, nothing is
 * uploaded.
 *
 * What comes out: every attached file, under its long name when the file has one; an attached e-mail (itself TNEF inside) as a
 * folder of its own attachments; and the message text, as message.html, message.rtf (the compressed RTF Outlook keeps) or
 * message.txt, whichever it holds (the first of those it finds).
 */

// This package is compiled without the DOM or Node typings; both exist in the page, its workers and Node (as document-text.ts).
declare const TextDecoder: new (label?: string) => { decode(input?: Uint8Array): string };
declare const TextEncoder: new () => { encode(input?: string): Uint8Array };

/** The bytes a TNEF stream starts with (0x223E9F78, little-endian). */
export function isTnef(head: Uint8Array): boolean {
  return head.length >= 4 && head[0] === 0x78 && head[1] === 0x9f && head[2] === 0x3e && head[3] === 0x22;
}

export interface TnefFile {
  /** Path in the listing, "/" between folders (only an attached e-mail makes a folder). */
  path: string;
  data: Uint8Array;
}

// TNEF attributes, by number (the low 16 bits; older writers put other type codes in the high 16). Level 1 = the message,
// 2 = an attachment.
const ATT_BODY = 0x800c;
const ATT_MSG_PROPS = 0x9003;
const ATT_ATTACH_REND_DATA = 0x9002; // starts each attachment
const ATT_ATTACH_TITLE = 0x8010;
const ATT_ATTACH_DATA = 0x800f;
const ATT_ATTACHMENT = 0x9005; // the attachment's MAPI properties

// MAPI properties.
const PR_ATTACH_DATA = 0x3701; // PT_BINARY: the file; PT_OBJECT: an attached message (TNEF inside)
const PR_ATTACH_LONG_FILENAME = 0x3707;
const PR_ATTACH_FILENAME = 0x3704;
const PR_DISPLAY_NAME = 0x3001;
const PR_RTF_COMPRESSED = 0x1009;
const PR_HTML = 0x1013;
const PR_BODY = 0x1000;

const PT_STRING8 = 0x001e;
const PT_UNICODE = 0x001f;
const PT_BINARY = 0x0102;
const PT_OBJECT = 0x000d;
const MV_FLAG = 0x1000;

/** Size of a fixed-length MAPI value; undefined for the variable-length ones (strings, binary, objects). */
function fixedSize(type: number): number | undefined {
  switch (type) {
    case 0x0001: // PT_NULL
    case 0x0002: // PT_SHORT (stored in 4)
    case 0x0003: // PT_LONG
    case 0x0004: // PT_FLOAT
    case 0x000a: // PT_ERROR
    case 0x000b: // PT_BOOLEAN (stored in 4)
      return 4;
    case 0x0005: // PT_DOUBLE
    case 0x0006: // PT_CURRENCY
    case 0x0007: // PT_APPTIME
    case 0x0014: // PT_I8
    case 0x0040: // PT_SYSTIME
      return 8;
    case 0x0048: // PT_CLSID
      return 16;
    default:
      return undefined;
  }
}

interface Prop {
  id: number;
  type: number;
  values: Uint8Array[];
}

class Reader {
  pos = 0;
  readonly b: Uint8Array;
  constructor(b: Uint8Array) {
    this.b = b;
  }
  get left() {
    return this.b.length - this.pos;
  }
  need(n: number) {
    if (n < 0 || this.pos + n > this.b.length) throw new Error('TNEF: truncated');
  }
  u16() {
    this.need(2);
    const v = this.b[this.pos]! | (this.b[this.pos + 1]! << 8);
    this.pos += 2;
    return v;
  }
  u32() {
    this.need(4);
    const v = (this.b[this.pos]! | (this.b[this.pos + 1]! << 8) | (this.b[this.pos + 2]! << 16) | (this.b[this.pos + 3]! << 24)) >>> 0;
    this.pos += 4;
    return v;
  }
  bytes(n: number) {
    this.need(n);
    const v = this.b.subarray(this.pos, this.pos + n);
    this.pos += n;
    return v;
  }
  pad4(n: number) {
    const p = (4 - (n % 4)) % 4;
    this.pos = Math.min(this.b.length, this.pos + p);
  }
}

/** A MAPI property block (attMsgProps, attAttachment): [MS-OXTNEF] 2.1.3.4. */
function readProps(data: Uint8Array): Prop[] {
  const r = new Reader(data);
  const count = r.u32();
  const props: Prop[] = [];
  for (let i = 0; i < count && r.left > 0; i++) {
    const type = r.u16();
    const id = r.u16();
    if (id >= 0x8000) {
      // A named property: its GUID, then a number or a name; the value follows as usual.
      r.bytes(16);
      const kind = r.u32();
      if (kind === 0) r.u32();
      else {
        const len = r.u32();
        r.bytes(len);
        r.pad4(len);
      }
    }
    const base = type & ~MV_FLAG;
    const multi = (type & MV_FLAG) !== 0;
    const fixed = fixedSize(base);
    const values: Uint8Array[] = [];
    if (fixed !== undefined) {
      const n = multi ? r.u32() : 1;
      for (let k = 0; k < n; k++) values.push(r.bytes(fixed));
    } else if (base === PT_STRING8 || base === PT_UNICODE || base === PT_BINARY || base === PT_OBJECT) {
      const n = r.u32();
      for (let k = 0; k < n; k++) {
        const len = r.u32();
        values.push(r.bytes(len));
        r.pad4(len);
      }
    } else {
      break; // a type we can't size: the rest can't be read reliably
    }
    props.push({ id, type: base, values });
  }
  return props;
}

const latin1 = (b: Uint8Array) => {
  try {
    return new TextDecoder('windows-1252').decode(b);
  } catch {
    return String.fromCharCode(...b);
  }
};
const utf16 = (b: Uint8Array) => new TextDecoder('utf-16le').decode(b);
const zstr = (s: string) => s.replace(/\0[\s\S]*$/, '').trim();

function propString(p: Prop | undefined): string | undefined {
  const v = p?.values[0];
  if (!v) return undefined;
  if (p.type === PT_UNICODE) return zstr(utf16(v));
  if (p.type === PT_STRING8) return zstr(latin1(v));
  return undefined;
}

/** A file name without folders or characters Windows refuses. */
function safeName(name: string | undefined, fallback: string): string {
  const base = (name ?? '').split(/[\\/]/).pop()!.replace(/[:*?"<>|\u0000-\u001f]/g, '_').replace(/^\.+/, '').trim();
  return base || fallback;
}

/** "a.pdf" twice in one folder becomes "a.pdf" and "a (2).pdf". */
function uniquePath(seen: Map<string, number>, path: string): string {
  const key = path.toLowerCase();
  const n = (seen.get(key) ?? 0) + 1;
  seen.set(key, n);
  if (n === 1) return path;
  const dot = path.lastIndexOf('.');
  const slash = path.lastIndexOf('/');
  return dot > slash + 1 ? `${path.slice(0, dot)} (${n})${path.slice(dot)}` : `${path} (${n})`;
}

interface Attachment {
  title?: string;
  data?: Uint8Array;
  props: Prop[];
}

/**
 * The files packed in a winmail.dat. Throws when the bytes aren't TNEF or are cut short before anything could be read;
 * a stream cut short later gives what came before the cut.
 */
export function readTnef(bytes: Uint8Array, depth = 0): TnefFile[] {
  if (!isTnef(bytes)) throw new Error('This is not a winmail.dat (TNEF) file.');
  const r = new Reader(bytes);
  r.pos = 6; // signature + key
  const attachments: Attachment[] = [];
  let body: Uint8Array | undefined;
  let msgProps: Prop[] = [];
  let current: Attachment | undefined;

  while (r.left >= 9) {
    let level: number, id: number, data: Uint8Array;
    try {
      level = r.bytes(1)[0]!;
      id = r.u32() & 0xffff;
      const len = r.u32();
      data = r.bytes(len);
      r.u16(); // checksum
    } catch {
      break; // cut short: keep what was read
    }
    if (level === 1) {
      if (id === ATT_BODY) body = data;
      else if (id === ATT_MSG_PROPS) msgProps = safeProps(data);
    } else if (level === 2) {
      if (id === ATT_ATTACH_REND_DATA || !current) attachments.push((current = { props: [] }));
      if (id === ATT_ATTACH_TITLE) current.title = zstr(latin1(data));
      else if (id === ATT_ATTACH_DATA) current.data = data;
      else if (id === ATT_ATTACHMENT) current.props = safeProps(data);
    }
  }

  const out: TnefFile[] = [];
  const seen = new Map<string, number>();
  attachments.forEach((a, i) => {
    const prop = (pid: number) => a.props.find((p) => p.id === pid);
    const name = safeName(propString(prop(PR_ATTACH_LONG_FILENAME)) ?? propString(prop(PR_ATTACH_FILENAME)) ?? a.title ?? propString(prop(PR_DISPLAY_NAME)), `attachment-${i + 1}`);
    const dataProp = prop(PR_ATTACH_DATA);
    // An attached e-mail: its own TNEF stream, after a 16-byte interface id. Its attachments go in a folder named after it.
    // Any other attached object (an OLE object) is given as it is, without the interface id.
    const object = dataProp?.type === PT_OBJECT && dataProp.values[0] ? dataProp.values[0].subarray(16) : undefined;
    if (object && depth < 3) {
      const inner = object;
      if (isTnef(inner)) {
        let files: TnefFile[] = [];
        try {
          files = readTnef(inner, depth + 1);
        } catch {
          files = [];
        }
        const folder = safeName(name.replace(/\.(msg|eml)$/i, ''), `message-${i + 1}`);
        for (const f of files) out.push({ path: uniquePath(seen, `${folder}/${f.path}`), data: f.data });
        return;
      }
    }
    const data = a.data ?? (dataProp?.type === PT_BINARY ? dataProp.values[0] : object);
    if (data) out.push({ path: uniquePath(seen, name), data }); // an empty attachment is still one the e-mail had
  });

  // The message text: HTML when Outlook kept it, else its compressed RTF, else plain text.
  const mprop = (pid: number) => msgProps.find((p) => p.id === pid);
  const html = mprop(PR_HTML)?.values[0];
  const rtf = mprop(PR_RTF_COMPRESSED)?.values[0];
  const plain = body ?? (mprop(PR_BODY) ? new TextEncoder().encode(propString(mprop(PR_BODY))) : undefined);
  let text: TnefFile | undefined;
  if (html?.length) text = { path: 'message.html', data: html };
  else if (rtf?.length) {
    const decoded = decompressRtf(rtf);
    let n = decoded?.length ?? 0;
    while (n > 0 && decoded![n - 1] === 0) n--; // Outlook ends it with a NUL
    if (n) text = { path: 'message.rtf', data: decoded!.subarray(0, n) };
  }
  if (!text && plain?.length) text = { path: 'message.txt', data: plain };
  if (text) out.push({ path: uniquePath(seen, text.path), data: text.data });
  return out;
}

function safeProps(data: Uint8Array): Prop[] {
  try {
    return readProps(data);
  } catch {
    return [];
  }
}

/** The dictionary every compressed RTF starts from ([MS-OXRTFCP] 2.1.2.1). */
const RTF_PREBUF =
  '{\\rtf1\\ansi\\mac\\deff0\\deftab720{\\fonttbl;}{\\f0\\fnil \\froman \\fswiss \\fmodern \\fscript \\fdecor MS Sans SerifSymbolArialTimes New RomanCourier{\\colortbl\\red0\\green0\\blue0\r\n\\par \\pard\\plain\\f0\\fs20\\b\\i\\u\\tab\\tx';

/** Outlook's compressed RTF (LZFu, [MS-OXRTFCP]); "MELA" is stored uncompressed. Undefined when the data is not either. */
export function decompressRtf(src: Uint8Array): Uint8Array | undefined {
  if (src.length < 16) return undefined;
  const r = new Reader(src);
  const compSize = r.u32();
  const rawSize = r.u32();
  const type = r.u32();
  r.u32(); // CRC
  const end = Math.min(src.length, 4 + compSize);
  if (type === 0x414c454d) return src.slice(16, Math.min(end, 16 + rawSize)); // "MELA": not compressed
  if (type !== 0x75465a4c) return undefined; // not "LZFu"
  const dict = new Uint8Array(4096);
  for (let i = 0; i < RTF_PREBUF.length; i++) dict[i] = RTF_PREBUF.charCodeAt(i);
  let w = RTF_PREBUF.length;
  const out = new Uint8Array(rawSize);
  let o = 0;
  let p = 16;
  while (p < end && o < rawSize) {
    const control = src[p++]!;
    for (let bit = 0; bit < 8 && p < end && o < rawSize; bit++) {
      if (control & (1 << bit)) {
        if (p + 1 >= src.length) return out.subarray(0, o);
        const ref = (src[p]! << 8) | src[p + 1]!;
        p += 2;
        const offset = ref >> 4;
        const length = (ref & 0x0f) + 2;
        if (offset === w) return out.subarray(0, o); // the end marker
        for (let k = 0; k < length && o < rawSize; k++) {
          const c = dict[(offset + k) % 4096]!;
          out[o++] = c;
          dict[w] = c;
          w = (w + 1) % 4096;
        }
      } else {
        const c = src[p++]!;
        out[o++] = c;
        dict[w] = c;
        w = (w + 1) % 4096;
      }
    }
  }
  return out.subarray(0, o);
}
