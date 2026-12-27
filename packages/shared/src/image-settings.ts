import { ConvertError } from './types.ts';

/** The settings of an image conversion, the same ones in the browser and on the server. Every field is optional. */
export interface ImageSettings {
  /** Output size in pixels. With only one given, the other follows from the picture's shape. */
  width?: number;
  height?: number;
  /** max: fit inside width × height and never enlarge. crop: fill width × height and cut off the rest. scale: exactly width × height. */
  fit?: ImageFit;
  /** 1 (smallest file) to 100 (best picture), for JPG, WebP and AVIF. */
  quality?: number;
  /** Remove metadata such as the camera, the time and the place. */
  strip?: boolean;
  /** Turn the picture upright as the camera's rotation sensor says. On unless set to false. */
  autoOrient?: boolean;
  /** The resolution (pixels per inch) EPS, PostScript and XPS pages are drawn at. */
  dpi?: number;
  /** Picture to SVG (tracing): a starting point tuned for the kind of picture, how curves are fitted, how small a patch may be (pixels), and how many colors are told apart (bits per channel). */
  tracePreset?: TracePreset;
  traceMode?: TraceMode;
  speckle?: number;
  colorPrecision?: number;
  /** EPS and PostScript to SVG: turn the text into shapes, so it looks right without the fonts. */
  textToPath?: boolean;
  /** Documents: the pages to convert, "1-3,5" (the first page is 1). All pages when absent. */
  pages?: string;
  /** Documents to PDF: make a PDF/A-2b file (for archiving), not an ordinary PDF. */
  pdfA?: boolean;
  // ---- The viewer's adjustments (the View pages; converter pages never send them) ----
  /** Turn the picture clockwise, after it is made upright. */
  rotate?: 0 | 90 | 180 | 270;
  /** Mirror left to right / top to bottom, after turning. */
  flipH?: boolean;
  flipV?: boolean;
  /** Keep only this part, in pixels of the picture as it is shown (upright, turned and mirrored), before any resizing. */
  crop?: { x: number; y: number; width: number; height: number };
  /** The color transparent areas get in outputs that can't be see-through (JPG...), as #rrggbb. White when not given. */
  background?: string;
  /** JPG, WebP and AVIF: the largest file wanted, in bytes; the best quality that fits is chosen (the converter's Quality options and the viewer). */
  targetBytes?: number;
}

export type TracePreset = 'bw' | 'poster' | 'photo';
export const TRACE_PRESETS: readonly TracePreset[] = ['bw', 'poster', 'photo'];
export type TraceMode = 'spline' | 'polygon' | 'pixel';
export const TRACE_MODES: readonly TraceMode[] = ['spline', 'polygon', 'pixel'];

export type ImageFit = 'max' | 'crop' | 'scale';
export const IMAGE_FITS: readonly ImageFit[] = ['max', 'crop', 'scale'];

/** The groups of settings a pair can have: what pairs list in image-pairs.json and the options window shows. */
export type SettingKey = 'size' | 'quality' | 'strip' | 'orient' | 'dpi' | 'trace' | 'text' | 'pages' | 'pdfa' | 'adjust';

export const MAX_IMAGE_SIDE = 16_384;
export const DEFAULT_DPI = 300;

const KEY_FIELDS: Record<SettingKey, ReadonlyArray<keyof ImageSettings>> = {
  size: ['width', 'height', 'fit'],
  // A size to stay under goes with the quality: the converter picks the best quality that fits (JPG, WebP, AVIF).
  quality: ['quality', 'targetBytes'],
  strip: ['strip'],
  orient: ['autoOrient'],
  dpi: ['dpi'],
  trace: ['tracePreset', 'traceMode', 'speckle', 'colorPrecision'],
  text: ['textToPath'],
  pages: ['pages'],
  pdfa: ['pdfA'],
  adjust: ['rotate', 'flipH', 'flipV', 'crop', 'background', 'targetBytes'],
};

const integer = (v: unknown, min: number, max: number): number | undefined => {
  if (v === undefined || v === null || v === '') return undefined;
  const n = typeof v === 'string' ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < min || n > max) return NaN;
  return n;
};

/**
 * Reads settings from what the page or a request sent (an object or its JSON text), refusing anything unknown or out of
 * range. The page and the server both call this, so a request the page would not send is refused the same way.
 */
export function parseImageSettings(raw: unknown): ImageSettings {
  if (raw === undefined || raw === null || raw === '') return {};
  let obj = raw;
  if (typeof raw === 'string') {
    try {
      obj = JSON.parse(raw);
    } catch {
      throw new ConvertError('BAD_REQUEST', 'The settings are not valid JSON.');
    }
  }
  if (typeof obj !== 'object' || obj === null || Array.isArray(obj)) throw new ConvertError('BAD_REQUEST', 'The settings must be an object.');
  const input = obj as Record<string, unknown>;
  const known = new Set(Object.values(KEY_FIELDS).flat() as string[]);
  for (const key of Object.keys(input)) if (!known.has(key)) throw new ConvertError('BAD_REQUEST', `Unknown setting "${key}".`);

  const out: ImageSettings = {};
  const bad = (name: string, rule: string) => new ConvertError('BAD_REQUEST', `The ${name} setting ${rule}.`);
  for (const [name, min, max] of [
    ['width', 1, MAX_IMAGE_SIDE],
    ['height', 1, MAX_IMAGE_SIDE],
    ['quality', 1, 100],
    ['dpi', 10, 1200],
    ['speckle', 0, 128],
    ['colorPrecision', 1, 8],
  ] as const) {
    const n = integer(input[name], min, max);
    if (n === undefined) continue;
    if (Number.isNaN(n)) throw bad(name, `must be a whole number from ${min} to ${max}`);
    out[name] = n;
  }
  if (input.fit !== undefined && input.fit !== null && input.fit !== '') {
    if (!IMAGE_FITS.includes(input.fit as ImageFit)) throw bad('fit', 'must be max, crop or scale');
    out.fit = input.fit as ImageFit;
  }
  for (const [name, allowed] of [['tracePreset', TRACE_PRESETS], ['traceMode', TRACE_MODES]] as const) {
    const v = input[name];
    if (v === undefined || v === null || v === '') continue;
    if (!(allowed as readonly unknown[]).includes(v)) throw bad(name, `must be ${allowed.join(', ')}`);
    (out as Record<string, unknown>)[name] = v;
  }
  if (input.pages !== undefined && input.pages !== null && !(typeof input.pages === 'string' && input.pages.trim() === '')) {
    const ranges = typeof input.pages === 'string' ? parsePageRanges(input.pages) : null;
    if (!ranges) throw bad('pages', 'must be page numbers like 1-3,5');
    out.pages = ranges.map(([a, b]) => (a === b ? String(a) : `${a}-${b}`)).join(',');
  }
  if (input.rotate !== undefined && input.rotate !== null) {
    if (![0, 90, 180, 270].includes(input.rotate as number)) throw bad('rotate', 'must be 0, 90, 180 or 270');
    if (input.rotate) out.rotate = input.rotate as 90 | 180 | 270;
  }
  if (input.crop !== undefined && input.crop !== null) {
    const c = input.crop as Record<string, unknown>;
    const parts = typeof c === 'object' ? (['x', 'y', 'width', 'height'] as const).map((k) => integer(c[k], k === 'x' || k === 'y' ? 0 : 1, 200_000)) : [];
    if (parts.length !== 4 || parts.some((n) => n === undefined || Number.isNaN(n))) throw bad('crop', 'must give x, y, width and height in whole pixels');
    out.crop = { x: parts[0]!, y: parts[1]!, width: parts[2]!, height: parts[3]! };
  }
  if (input.background !== undefined && input.background !== null && input.background !== '') {
    if (typeof input.background !== 'string' || !/^#[0-9a-f]{6}$/i.test(input.background)) throw bad('background', 'must be a color like #ffffff');
    out.background = input.background.toLowerCase();
  }
  {
    const n = integer(input.targetBytes, 1024, 2 ** 31);
    if (Number.isNaN(n)) throw bad('targetBytes', 'must be a whole number of bytes, at least 1024');
    if (n !== undefined) out.targetBytes = n;
  }
  for (const name of ['strip', 'autoOrient', 'textToPath', 'pdfA', 'flipH', 'flipV'] as const) {
    const v = input[name];
    if (v === undefined || v === null || v === '') continue;
    if (typeof v !== 'boolean') throw bad(name, 'must be true or false');
    out[name] = v;
  }
  return out;
}

/**
 * Reads a page list like "1-3, 5" into ranges ([1,3], [5,5]) in the order given, or null when it is not one. Pages count from 1; a
 * range runs upward; at most 50 ranges and page numbers up to 99999.
 */
export function parsePageRanges(text: string): Array<[number, number]> | null {
  const clean = text.replace(/\s+/g, '');
  if (!/^\d{1,5}(-\d{1,5})?(,\d{1,5}(-\d{1,5})?)*$/.test(clean)) return null;
  const parts = clean.split(',');
  if (parts.length > 50) return null;
  const ranges: Array<[number, number]> = [];
  for (const part of parts) {
    const [a, b] = part.split('-').map(Number) as [number, number | undefined];
    const last = b ?? a;
    if (a < 1 || last < a) return null;
    ranges.push([a, last]);
  }
  return ranges;
}

/** Whether page number `n` (from 1) is in a page list; every page is when there is no list. */
export function inPageRanges(ranges: ReadonlyArray<readonly [number, number]> | null | undefined, n: number): boolean {
  return !ranges || ranges.some(([a, b]) => n >= a && n <= b);
}

/** Drops what the pair has no use for (a quality for a PNG, a resolution for a JPG), so the same words are not sent twice. */
export function applicableSettings(settings: ImageSettings, keys: readonly string[]): ImageSettings {
  const out: ImageSettings = {};
  for (const key of keys as SettingKey[]) {
    for (const field of KEY_FIELDS[key] ?? []) {
      if (settings[field] !== undefined) (out as Record<string, unknown>)[field] = settings[field];
    }
  }
  // A size needs a way to fit: "crop" with one side given means nothing.
  if (out.fit && out.width === undefined && out.height === undefined) delete out.fit;
  return out;
}

/** True when nothing differs from the defaults, so a conversion needs no settings at all. */
export const isDefaultSettings = (s: ImageSettings) => Object.keys(s).length === 0;
