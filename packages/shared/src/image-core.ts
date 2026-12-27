/**
 * The picture conversion itself, with ImageMagick compiled to WebAssembly (@imagemagick/magick-wasm). The same code runs in the
 * browser's worker and in the server's conversion process; each passes in the initialised module, so this file imports the
 * library for its types only and the browser never downloads it on pages that don't convert pictures.
 *
 * Steps: refuse a file that is plainly something else → read its size without decoding it (refuse picture bombs) → decode →
 * choose the pictures to convert (the first frame, every page, the flattened layers, the largest icon) → turn upright, resize,
 * strip → write. The result is one file, or a file per page when the output holds a single picture.
 */
import type * as Magick from '@imagemagick/magick-wasm';
import { IMAGE_FAMILY_LABEL, IMAGE_MAGIC_BYTES, imageMagicMismatch } from './image-magic.ts';
import type { ImageSettings, TracePreset } from './image-settings.ts';
import { QUALITY_NOTES, type QualityCode } from './quality.ts';
import { ICNS_SIZES, buildIcns, largestIcnsPicture } from './icns.ts';
import { getImageFormat, getImageOutput, type ImageKind } from './images.ts';
import { outputName } from './names.ts';
import { jobPngLevel, pngLevel } from './optimizers.ts';
import { buildPdf, readPngForPdf, type PdfPicture } from './pdf.ts';
import { EPS_PREVIEW_MAX_SIDE, wrapDosEps } from './eps.ts';
import { utf8 } from './zip.ts';
import { ConvertError } from './types.ts';

export type MagickLib = typeof Magick;

/** Largest picture, in pixels, one conversion decodes. Bigger ones are refused (the browser then tries the server). */
export const CLIENT_MAX_PIXELS = 64_000_000;
export const SERVER_MAX_PIXELS = 150_000_000;
/** Most pages one conversion makes. */
export const MAX_PAGES = 500;

export interface ImageSource {
  /** The picture file, or one page already drawn as a PNG (PostScript and XPS pages are drawn by Ghostscript and MuPDF, on the server). */
  bytes: Uint8Array;
  /** Set for the pre-drawn pages, which are PNG whatever the input format is; or 'rgba': raw pixels, with their size. */
  format?: 'png' | 'rgba';
  width?: number;
  height?: number;
}

/** Encoders that make files smaller without changing the picture (see optimizers.ts). Either may be missing: the file is then a little larger. */
export interface Optimizers {
  /** The same PNG, recompressed: every pixel exactly as it was. `level` is how hard to try (1 to 6). */
  png?: (png: Uint8Array, level: number) => Uint8Array;
}

/** How much the brightness of a picture varies (the standard deviation of its grey levels, 0 to 255), from about 10,000 of its pixels. */
export function greySpread(rgba: Uint8Array): number {
  const pixels = Math.floor(rgba.length / 4);
  if (pixels === 0) return 0;
  const step = Math.max(1, Math.floor(pixels / 10_000));
  let n = 0, sum = 0, sq = 0;
  for (let i = 0; i < pixels; i += step) {
    const o = i * 4;
    const grey = (rgba[o]! * 299 + rgba[o + 1]! * 587 + rgba[o + 2]! * 114) / 1000;
    sum += grey;
    sq += grey * grey;
    n++;
  }
  const mean = sum / n;
  return Math.sqrt(Math.max(0, sq / n - mean * mean));
}

/** Turns pixels (red, green, blue, alpha; a byte each) into SVG. The vtracer WebAssembly module, supplied by the page's worker or the server's process. */
export type Tracer = (rgba: Uint8Array, width: number, height: number, settings: ImageSettings) => string;

/** The settings of vtracer a preset stands for (the same ones vtracer's own presets use). */
export function traceConfig(settings: ImageSettings) {
  const preset: TracePreset | undefined = settings.tracePreset;
  const base = {
    binary: preset === 'bw',
    hierarchical: 'stacked',
    mode: 'spline',
    filterSpeckle: 4,
    colorPrecision: preset === 'poster' || preset === 'photo' ? 7 : 6,
    layerDifference: preset === 'photo' ? 48 : 16,
    cornerThreshold: preset === 'photo' ? 180 : 60,
    lengthThreshold: 4,
    maxIterations: 10,
    spliceThreshold: 45,
    pathPrecision: 2,
  };
  if (preset === 'photo') base.filterSpeckle = 10;
  const bits = Math.min(Math.max(Math.round(settings.colorPrecision ?? base.colorPrecision), 1), 8);
  const speckle = Math.max(Math.round(settings.speckle ?? base.filterSpeckle), 0);
  return {
    ...base,
    mode: settings.traceMode ?? base.mode,
    // vtracer-wasm hands these two to visioncortex as they are, where vtracer's own program converts them first: the speckle size is compared
    // with a patch's area (vtracer squares it), and the colour precision is the bits to drop, not to keep (vtracer passes 8 - bits). Passing
    // our bits straight through dropped 6 of every 8 and traced every picture as one or two blobs of its average colour (found 2026-11-08).
    filterSpeckle: speckle * speckle,
    colorPrecision: 8 - bits,
  };
}

export interface ImageJob {
  from: string;
  to: string;
  /** The file; for PostScript, the pages already drawn, in order. */
  sources: ImageSource[];
  inputName: string;
  settings?: ImageSettings;
  maxPixels?: number;
  /** Needed when the output is SVG. */
  trace?: Tracer;
  /** Smaller PNG files. */
  optimize?: Optimizers;
  onProgress?: (percent: number) => void;
  /** The pages of a document, drawn as pictures: GIF and WebP get a file for each page, not an animation of them. */
  perPage?: boolean;
  /**
   * The highest oxipng level for this job (jobPngLevel), when the job is one part of a larger one (a long PDF's pages converted in
   * groups at once): the whole conversion's pixels decide it, not this part's.
   */
  pngLevelCap?: number;
}

export interface ImageFile {
  name: string;
  data: Uint8Array;
}

type Pending = Uint8Array;
interface PendingFile {
  name: string;
  data: Pending;
}

/** What the conversion knows after reading: the quality the input JPEG was saved at. */
interface Context {
  /** The JPEG quality to write at when none was asked for. */
  jpegQuality: number;
  /** Where writing adds its warnings (a target size that could not be reached). */
  warnings: string[];
  /** What looked wrong in a result that was made anyway (quality.ts). */
  quality: QualityCode[];
  /** The highest oxipng level for this job's PNGs (jobPngLevel); set once the pictures are read. */
  pngCap?: number;
}

/** A JPEG saved at a quality above this is written again at this one: more only adds size. */
const JPEG_QUALITY_CAP = 90;
/** The usual choice for a picture that does not come from a JPEG: indistinguishable to the eye, a third of the size of 95. */
const JPEG_QUALITY_DEFAULT = 85;

export interface ImageResult {
  /** One file, or one per page (the caller packs those into a ZIP). */
  files: ImageFile[];
  warnings: string[];
  /** What looked wrong in a result that was made anyway (quality.ts codes): the caller counts it in its analytics. */
  quality?: QualityCode[];
  /** How many pictures went in, and how long decoding and writing took. */
  pages: number;
  decodeMs: number;
  encodeMs: number;
}

/** The coders ImageMagick reads each of our formats with. It is always named, so ImageMagick never guesses from the bytes. */
const READ_AS: Record<string, keyof typeof Magick.MagickFormat> = {
  jpg: 'Jpeg', jpeg: 'Jpeg', jfif: 'Jpeg', png: 'Png', bmp: 'Bmp', ico: 'Ico', gif: 'Gif', webp: 'WebP', avif: 'Avif',
  heic: 'Heic', heif: 'Heic', tif: 'Tiff', tiff: 'Tiff', tga: 'Tga', ppm: 'Ppm', psd: 'Psd', psb: 'Psb', xcf: 'Xcf',
};

const WRITE_AS: Record<string, keyof typeof Magick.MagickFormat> = {
  jpg: 'Jpeg', png: 'Png', bmp: 'Bmp', ico: 'Ico', gif: 'Gif', webp: 'WebP', avif: 'Avif', tiff: 'Tiff', psd: 'Psd', pdf: 'Pdf',
  // PostScript level 3 compresses the picture (Flate); the plain kind writes it as text, three times the size.
  eps: 'Eps3', ps: 'Ps3',
};

/** Outputs that cannot hold transparency: the picture is laid on white. */
const OPAQUE_OUTPUTS = new Set(['jpg', 'bmp', 'eps', 'ps']);
const QUALITY_OUTPUTS = new Set(['jpg', 'webp', 'avif']);
/** Outputs that keep the frames of an animation (the others get the first frame). */
const ANIMATED_OUTPUTS = new Set(['gif', 'webp']);
const ICON_MAX_SIDE = 256;
const ICON_DEFAULT_SIDE = 32;

/** Whether this engine reads / writes the format itself. SVG needs a tracer to be passed in. (Camera RAW, PostScript, XPS and the office formats need other tools.) */
export const coreReads = (id: string) => id in READ_AS || id === 'icns';
export const coreWrites = (id: string) => id in WRITE_AS || id === 'icns' || id === 'svg';

/** What the viewer shows about a picture, read from its header without decoding the pixels. */
export interface PictureDetails {
  /** The size as shown: upright, as the camera's rotation sensor says. */
  width: number;
  height: number;
  camera: string | null;
  /** "2026:10:31 14:05:09" as the camera wrote it. */
  taken: string | null;
  /** Where the photo was taken, in decimal degrees, when the file records it. */
  location: { lat: number; lon: number } | null;
  /** Whether the file carries camera data (EXIF): "Remove location and camera data" has something to remove. */
  hasExif: boolean;
}

/** "51/1,30/1,252/100" (degrees, minutes, seconds) and "N" to 51.5007. */
function gpsDegrees(value: string | null, ref: string | null): number | null {
  if (!value) return null;
  const parts = value.split(',').map((p) => {
    const [n, d] = p.trim().split('/').map(Number);
    return d ? n! / d : Number(n);
  });
  if (parts.length < 1 || parts.some((n) => !Number.isFinite(n))) return null;
  const deg = (parts[0] ?? 0) + (parts[1] ?? 0) / 60 + (parts[2] ?? 0) / 3600;
  return ref === 'S' || ref === 'W' ? -deg : deg;
}

/** A picture's size, camera, date and place, from its header only (ImageMagick's ping): quick even for a large photo. */
export function pictureDetails(lib: MagickLib, bytes: Uint8Array, from: string): PictureDetails {
  let coder = READ_AS[from];
  // ImageMagick has no ICNS reader: an icon file's details are those of its largest picture, as in convertImage.
  if (from === 'icns') {
    const picture = largestIcnsPicture(bytes);
    if (!picture) throw new ConvertError('CORRUPT', 'The icon file could not be read: it is damaged, or holds only pictures this engine does not read.');
    if (picture.kind !== 'png') return { width: picture.width, height: picture.height, camera: null, taken: null, location: null, hasExif: false };
    bytes = picture.bytes;
    coder = 'Png';
  }
  const image = lib.MagickImage.create();
  try {
    const read = new lib.MagickReadSettings();
    if (coder) read.format = lib.MagickFormat[coder];
    image.ping(bytes, read);
    const get = (name: string) => {
      const v = image.getAttribute(name);
      return v && v.trim() ? v.trim().replace(/[^\p{L}\p{N} .:,/()_-]/gu, '').slice(0, 60) : null;
    };
    const make = get('exif:Make');
    const model = get('exif:Model');
    const camera = make && model ? (model.toLowerCase().startsWith(make.toLowerCase()) ? model : `${make} ${model}`) : (model ?? make);
    const lat = gpsDegrees(get('exif:GPSLatitude'), get('exif:GPSLatitudeRef'));
    const lon = gpsDegrees(get('exif:GPSLongitude'), get('exif:GPSLongitudeRef'));
    const turned = [5, 6, 7, 8].includes(Number(image.orientation));
    return {
      width: turned ? image.height : image.width,
      height: turned ? image.width : image.height,
      camera,
      taken: get('exif:DateTimeOriginal') ?? get('exif:DateTime'),
      location: lat !== null && lon !== null && (lat !== 0 || lon !== 0) ? { lat, lon } : null,
      hasExif: image.attributeNames.some((n) => n.startsWith('exif:')),
    };
  } catch (err) {
    return fail(err);
  } finally {
    image.dispose();
  }
}

/** Sets the limits ImageMagick works within. */
function configure(lib: MagickLib, maxPixels: number) {
  lib.ResourceLimits.memory = BigInt(1536 * 1024 * 1024);
  lib.ResourceLimits.width = BigInt(100_000);
  lib.ResourceLimits.height = BigInt(100_000);
  lib.ResourceLimits.listLength = BigInt(MAX_PAGES);
  lib.ResourceLimits.area = BigInt(maxPixels) * BigInt(8); // bytes the pixel cache may hold: eight a pixel, with room for a second copy
}

function fail(err: unknown): never {
  if (err instanceof ConvertError) throw err;
  const text = String((err as Error)?.message ?? err);
  if (/memory|allocation|cache resources exhausted|resource limit|ListLength/i.test(text)) throw new ConvertError('OUT_OF_MEMORY');
  if (/NoDecodeDelegate|CorruptImage|MissingRequired|UnableToOpen|improper image header|Premature|Bad value|truncated|ImproperImageHeader|Unsupported|insufficient image data|not a PNG|Not a/i.test(text)) {
    throw new ConvertError('CORRUPT', 'The file could not be read: it is damaged, or not the kind of picture its name says.');
  }
  throw new ConvertError('ENGINE_FAILED', `The picture engine failed: ${text.slice(0, 200)}`);
}

/** Converts one picture file (or the drawn pages of a document). Throws ConvertError. */
export async function convertImage(lib: MagickLib, job: ImageJob): Promise<ImageResult> {
  const input = getImageFormat(job.from);
  const output = getImageOutput(job.to);
  if (!input || !output || !coreWrites(job.to) || (job.to === 'svg' && !job.trace)) throw new ConvertError('UNSUPPORTED_CONVERSION');
  const maxPixels = job.maxPixels ?? CLIENT_MAX_PIXELS;
  const settings = job.settings ?? {};
  const warnings: string[] = [];
  const progress = job.onProgress ?? (() => {});

  const first = job.sources[0];
  if (!first || first.bytes.length === 0) throw new ConvertError('EMPTY_FILE');
  if (job.sources.length > MAX_PAGES) throw new ConvertError('TOO_LARGE', `The file has more than ${MAX_PAGES} pages.`);
  if (!first.format) {
    const mismatch = imageMagicMismatch(input, first.bytes.subarray(0, IMAGE_MAGIC_BYTES));
    if (mismatch) throw new ConvertError('FORMAT_MISMATCH', `This file looks like ${IMAGE_FAMILY_LABEL[mismatch]} data, not ${input.label}.`);
  }

  // An ICNS file holds PNG pictures (or, in old ones, plain pixels): the largest is converted.
  let sources = job.sources;
  if (job.from === 'icns') {
    const picture = largestIcnsPicture(first.bytes);
    if (!picture) throw new ConvertError('CORRUPT', 'The icon file could not be read: it is damaged, or holds only pictures this engine does not read.');
    sources = [picture.kind === 'png' ? { bytes: picture.bytes, format: 'png' } : { bytes: picture.bytes, format: 'rgba', width: picture.width, height: picture.height }];
  }

  configure(lib, maxPixels);
  const collection = lib.MagickImageCollection.create();
  try {
    progress(10);
    const decoding = Date.now();
    let pixels = 0;
    const context: Context = { jpegQuality: JPEG_QUALITY_DEFAULT, warnings, quality: [] };
    for (const source of sources) {
      const coder = source.format === 'rgba' ? lib.MagickFormat.Rgba : source.format ? lib.MagickFormat.Png : lib.MagickFormat[READ_AS[job.from] ?? 'Unknown'];
      if (!coder || (!source.format && !coreReads(job.from))) throw new ConvertError('UNSUPPORTED_FORMAT', `This engine can't read ${input.label} files.`);
      const read = new lib.MagickReadSettings();
      read.format = coder;
      if (source.format === 'rgba') {
        read.width = source.width;
        read.height = source.height;
        read.depth = 8;
      }
      // Read the header first: a small file can declare a picture of billions of pixels.
      const info = lib.MagickImageInfo.create(source.bytes, read);
      pixels += info.width * info.height;
      // A JPEG picture is written again at the quality it was saved at (never higher than 90): a higher one only adds size.
      if (input.magic === 'jpeg' && !source.format && info.quality >= 30 && info.quality <= 100) context.jpegQuality = Math.min(info.quality, JPEG_QUALITY_CAP);
      if (info.width * info.height > maxPixels || pixels > maxPixels * 4) {
        throw new ConvertError('TOO_LARGE', `This picture is ${info.width} × ${info.height} pixels, more than can be converted here.`);
      }
      try {
        appendRead(lib, collection, source.bytes, read);
      } catch (err) {
        // ImageMagick fails on some layers it should read (run-length rows longer than the picture is wide, as in detailed photos saved
        // by Photoshop or macOS). Only the flattened picture stored after the layers is converted, so it is read without them.
        const flat = !source.format && (job.from === 'psd' || job.from === 'psb') ? withoutPsdLayers(source.bytes) : null;
        if (!flat) throw err;
        appendRead(lib, collection, flat, read);
        warnings.push("The file's layers could not be read; the flattened picture saved with them was used.");
      }
      if (collection.length > MAX_PAGES) throw new ConvertError('TOO_LARGE', `The file has more than ${MAX_PAGES} pages.`);
    }
    if (collection.length === 0) throw new ConvertError('CORRUPT', 'The file holds no picture.');
    context.pngCap = job.pngLevelCap ?? jobPngLevel(pixels);
    const decodeMs = Date.now() - decoding;
    progress(60);

    const encoding = Date.now();
    const kind: ImageKind = sources.length > 1 ? 'pages' : input.kind;
    const pages = collection.length;
    const pending = produce(lib, collection, kind, job, settings, warnings, context);
    const files: ImageFile[] = pending;
    progress(95);
    return { files, warnings, ...(context.quality.length ? { quality: [...new Set(context.quality)] } : {}), pages, decodeMs, encodeMs: Date.now() - encoding };
  } catch (err) {
    return fail(err);
  } finally {
    collection.dispose();
  }
}

/**
 * A PSD or PSB with its layer section emptied, leaving the flattened picture stored after it; null when the file's sections don't add
 * up (then the original error stands).
 */
export function withoutPsdLayers(bytes: Uint8Array): Uint8Array | null {
  if (bytes.length < 34) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const version = view.getUint16(4);
  if (view.getUint32(0) !== 0x38425053 || (version !== 1 && version !== 2)) return null; // "8BPS"
  let at = 26;
  for (let i = 0; i < 2; i++) {
    if (at + 4 > bytes.length) return null;
    at += 4 + view.getUint32(at); // color mode data, image resources
  }
  const field = version === 2 ? 8 : 4; // PSB keeps the layer section's length in 8 bytes
  if (at + field > bytes.length) return null;
  const length = version === 2 ? Number(view.getBigUint64(at)) : view.getUint32(at);
  const rest = at + field + length;
  if (length === 0 || rest + 2 > bytes.length) return null;
  const out = new Uint8Array(at + field + (bytes.length - rest));
  out.set(bytes.subarray(0, at)); // the length field stays zero: no layers
  out.set(bytes.subarray(rest), at + field);
  return out;
}

/**
 * Reads a file's pictures onto the end of the collection. (The library's own read() replaces what the collection holds, so each
 * file is read into a collection of its own and its pictures are moved over.)
 */
function appendRead(lib: MagickLib, collection: Magick.IMagickImageCollection, bytes: Uint8Array, settings: Magick.MagickReadSettings) {
  const part = lib.MagickImageCollection.create();
  try {
    part.read(bytes, settings);
    for (const image of part) collection.push(image);
    part.length = 0; // the pictures belong to `collection` now; disposing `part` must not free them
  } finally {
    part.dispose();
  }
}

/** Chooses the pictures by how the input holds them, then writes them. */
function produce(lib: MagickLib, collection: Magick.IMagickImageCollection, kind: ImageKind, job: ImageJob, settings: ImageSettings, warnings: string[], context: Context): PendingFile[] {
  const to = job.to;
  const outputMulti = getImageOutput(to)!.multi;
  const file = (data: Pending, name = outputName(job.inputName, job.from, to)): PendingFile => ({ name, data });
  const keepOnly = (keep: Magick.IMagickImage) => {
    const all = Array.from(collection);
    collection.length = 0;
    collection.push(keep);
    for (const image of all) if (image !== keep) image.dispose();
  };

  if (kind === 'single') {
    // A HEIC holds the picture and then a smaller copy of it.
    keepOnly(collection[0]!);
  } else if (kind === 'icon') {
    keepOnly(Array.from(collection).reduce((best, image) => (image.width * image.height > best.width * best.height ? image : best)));
  } else if (kind === 'animated') {
    if (collection.length > 1 && ANIMATED_OUTPUTS.has(to)) collection.coalesce();
    else {
      if (collection.length > 1) warnings.push('The file is animated; only its first frame is converted.');
      keepOnly(collection[0]!);
    }
  } else if (kind === 'layered') {
    // PSD and PSB hold the flattened picture first and then the layers; XCF holds only layers, which are merged.
    if (collection.length > 1 && String(collection[0]!.format).toLowerCase() === 'xcf') {
      // ImageMagick's XCF reader gives the layers without their positions, so they are stacked on the first one's canvas.
      return collection.flatten((merged) => {
        prepare(lib, merged, to, settings, context);
        return [file(writeOne(lib, merged, job, settings, context))];
      });
    }
    keepOnly(collection[0]!);
  }

  for (const image of collection) prepare(lib, image, to, settings, context);

  // A PDF of pictures that hold every pixel (not a JPEG, which ImageMagick passes through as it is): the optimised PNG data goes in as it is.
  if (to === 'pdf' && getImageFormat(job.from)?.magic !== 'jpeg') {
    const pictures: PdfPicture[] = [];
    for (const image of collection) {
      const png = smallerPng(image.write(lib.MagickFormat.Png, (bytes) => bytes.slice()), image.width * image.height, job.optimize ?? {}, context.pngCap);
      const picture = readPngForPdf(png);
      if (!picture) break;
      pictures.push(picture);
    }
    if (pictures.length === collection.length) return [file(buildPdf(pictures))];
  }

  if (collection.length === 1) return [file(writeOne(lib, collection[0]!, job, settings, context))];
  if (outputMulti && !(job.perPage && (to === 'gif' || to === 'webp'))) {
    // An animated GIF stores only what changes from one frame to the next.
    if (to === 'gif') {
      collection.optimize();
      collection.optimizeTransparency();
    }
    return [file(collection.write(lib.MagickFormat[WRITE_AS[to]!], (bytes) => bytes.slice()))];
  }

  // The output holds one picture: one file per page, name-1.png, name-2.png…
  const base = outputName(job.inputName, job.from, to);
  const dot = base.lastIndexOf('.');
  const digits = String(collection.length).length;
  warnings.push(`The file has ${collection.length} pages; each one is saved as its own ${to.toUpperCase()}, together in a ZIP.`);
  return Array.from(collection).map((image, i) => file(writeOne(lib, image, job, settings, context), `${base.slice(0, dot)}-${String(i + 1).padStart(digits, '0')}${base.slice(dot)}`));
}

/** One picture in the output format: ImageMagick writes most; SVG is traced; an icon file is built from PNG pictures of several sizes. */
function writeOne(lib: MagickLib, image: Magick.IMagickImage, job: ImageJob, settings: ImageSettings, context: Context): Pending {
  const to = job.to;
  const optimize = job.optimize ?? {};
  if (to === 'svg') {
    const { width, height } = image;
    const rgba = image.write(lib.MagickFormat.Rgba, (bytes) => bytes.slice());
    const svg = job.trace!(rgba, width, height, settings);
    // A picture with detail that comes back as one or two shapes is what the broken tracer did to every picture until 8 November 2026.
    if ((svg.match(/<path\b/g) ?? []).length <= 2 && greySpread(rgba) > 24) {
      context.quality.push('trace-blob');
      context.warnings.push(QUALITY_NOTES['trace-blob']);
    }
    return utf8(svg);
  }
  if (to === 'icns') {
    const longest = Math.max(image.width, image.height);
    const entries: Array<{ type: string; png: Uint8Array }> = [];
    // Sizes up to the picture's own (never enlarged), and at least the smallest; the picture is fitted into a square, with room around it.
    for (const [type, size] of ICNS_SIZES) {
      if (size > longest && entries.length > 0) break;
      const png = image.clone((copy) => {
        copy.resize(new lib.MagickGeometry(size, size));
        copy.backgroundColor = lib.MagickColors.Transparent;
        copy.extent(new lib.MagickGeometry(size, size), lib.Gravity.Center, lib.MagickColors.Transparent);
        return copy.write(lib.MagickFormat.Png, (bytes) => bytes.slice());
      });
      entries.push({ type, png: smallerPng(png, size * size, optimize) });
    }
    return buildIcns(entries);
  }
  if (to === 'png') return smallerPng(image.write(lib.MagickFormat.Png, (bytes) => bytes.slice()), image.width * image.height, optimize, context.pngCap);
  if (settings.targetBytes && QUALITY_OUTPUTS.has(to)) return writeWithin(lib, image, to, settings.targetBytes, settings, context, context.warnings);
  if (to === 'jpg') return writeJpeg(lib, image, settings, context);
  if (to === 'psd') {
    // A transparent picture with a palette (an optimized PNG, a GIF) would be written as an indexed PSD with its transparency as a
    // second channel: a kind Photoshop's format doesn't have, which ImageMagick can't open again. Full color is written instead.
    if (image.classType === lib.ClassType.Pseudo && image.hasAlpha) image.colorType = lib.ColorType.TrueColorAlpha;
    // A picture of one or two colors can end up 1 bit deep: the writer then packs 8 pixels in a byte while the file says 8 bits each,
    // and every other reader sees a broken picture (macOS shows it empty).
    if (image.depth < 8) image.depth = 8;
    // Run-length, as Photoshop itself saves: macOS (Preview, Quick Look, Photos) can't open a PSD whose picture is ZIP-compressed,
    // though ZIP is often smaller, so that is never written.
    image.settings.compression = lib.CompressionMethod.RLE;
    return image.write(lib.MagickFormat.Psd, (bytes) => bytes.slice());
  }
  if (to === 'eps') {
    // With a TIFF preview: most apps show an EPS only through one, and draw a grey placeholder box otherwise (ERR-0062, eps.ts).
    const ps = image.write(lib.MagickFormat.Eps3, (bytes) => bytes.slice());
    try {
      const tiff = image.clone((copy) => {
        if (Math.max(copy.width, copy.height) > EPS_PREVIEW_MAX_SIDE) copy.resize(new lib.MagickGeometry(EPS_PREVIEW_MAX_SIDE, EPS_PREVIEW_MAX_SIDE));
        if (copy.depth > 8) copy.depth = 8;
        copy.settings.compression = lib.CompressionMethod.LZW;
        return copy.write(lib.MagickFormat.Tiff, (bytes) => bytes.slice());
      });
      return wrapDosEps(ps, tiff);
    } catch {
      return ps; // the preview is a help, not the result
    }
  }
  return image.write(lib.MagickFormat[WRITE_AS[to]!], (bytes) => bytes.slice());
}

/** The PNG recompressed with oxipng when that is possible and quick, and when it helps; `cap` is the job's own limit (jobPngLevel). */
function smallerPng(png: Uint8Array, pixels: number, optimize: Optimizers, cap = 2): Uint8Array {
  const level = Math.min(pngLevel(pixels), cap);
  if (!optimize.png || level === 0) return png;
  try {
    const smaller = optimize.png(png, level);
    return smaller.length < png.length ? smaller : png;
  } catch {
    return png; // a PNG that oxipng can't improve is still a good PNG
  }
}

/** A JPEG, progressive and with optimised tables (a little smaller, and it shows up gradually). */
function writeJpeg(lib: MagickLib, image: Magick.IMagickImage, settings: ImageSettings, context: Context): Uint8Array {
  image.quality = settings.quality ?? context.jpegQuality;
  image.settings.interlace = lib.Interlace.Plane;
  return image.write(lib.MagickFormat.Jpeg, (bytes) => bytes.slice());
}

/**
 * JPG, WebP or AVIF no larger than `targetBytes`: the highest quality that fits, found in a few tries (quality from 15 to 95). When even the
 * lowest quality is too big, the picture is made smaller (in proportion to how far it is over, a few times at most) until it fits, with a
 * note saying so: online forms ask for "under 50 KB", and a full-size phone photo can't get there by quality alone (a 12-megapixel iPhone
 * photo stays near 470 KB at quality 15; found 2026-11-08). Only when even a tiny picture is too big is the smallest file returned with a warning.
 */
function writeWithin(lib: MagickLib, image: Magick.IMagickImage, to: string, targetBytes: number, settings: ImageSettings, context: Context, warnings: string[]): Uint8Array {
  const at = (quality: number) =>
    to === 'jpg'
      ? writeJpeg(lib, image, { ...settings, quality }, context)
      : ((image.quality = quality), image.write(lib.MagickFormat[WRITE_AS[to]!], (bytes) => bytes.slice()));
  const search = (): { best: Uint8Array | null; smallest: Uint8Array } => {
    let low = 15;
    let high = 95;
    let best: Uint8Array | null = null;
    let smallest: Uint8Array | null = null;
    while (low <= high) {
      const mid = Math.round((low + high) / 2);
      const bytes = at(mid);
      if (!smallest || bytes.length < smallest.length) smallest = bytes;
      if (bytes.length <= targetBytes) {
        best = bytes;
        low = mid + 1;
      } else high = mid - 1;
    }
    const lowest = at(15);
    return { best, smallest: lowest.length < smallest!.length ? lowest : smallest! };
  };
  const kb = Math.round(targetBytes / 1024);
  const original = { width: image.width, height: image.height };
  let { best, smallest } = search();
  for (let tries = 0; !best && tries < 6 && Math.max(image.width, image.height) > 32; tries++) {
    // The file size follows the number of pixels, so each side shrinks by the square root of how far over it is (and a little more).
    const scale = Math.min(0.9, Math.sqrt(targetBytes / smallest.length) * 0.95);
    image.resize(new lib.MagickGeometry(Math.max(16, Math.round(image.width * scale)), Math.max(16, Math.round(image.height * scale))));
    ({ best, smallest } = search());
  }
  if (best) {
    if (image.width !== original.width) warnings.push(`To fit under ${kb} KB, the picture was made smaller: ${original.width} × ${original.height} became ${image.width} × ${image.height} pixels.`);
    return best;
  }
  warnings.push(`Even at the lowest quality the file is ${Math.ceil(smallest.length / 1024)} KB, more than the ${kb} KB asked for.`);
  return smallest;
}

/** Settings applied to one picture: upright, size, metadata, and what the output cannot hold. */
function prepare(lib: MagickLib, image: Magick.IMagickImage, to: string, settings: ImageSettings, context: Context) {
  if (settings.autoOrient !== false) image.autoOrient();
  fitColorProfile(image);
  // The viewer's adjustments, in the order the visitor saw them: turned, mirrored, then cut.
  if (settings.rotate) image.rotate(settings.rotate);
  if (settings.flipH) image.flop();
  if (settings.flipV) image.flip();
  if (settings.crop) {
    const c = settings.crop;
    const x = Math.min(c.x, Math.max(0, image.width - 1));
    const y = Math.min(c.y, Math.max(0, image.height - 1));
    const w = Math.min(c.width, image.width - x);
    const h = Math.min(c.height, image.height - y);
    if (w > 0 && h > 0 && (w < image.width || h < image.height)) {
      image.crop(new lib.MagickGeometry(x, y, w, h));
      image.resetPage();
    }
  }

  let { width, height } = settings;
  let fit = settings.fit ?? 'max';
  if (to === 'ico' && width === undefined && height === undefined) {
    // CloudConvert makes icons 32 pixels by default.
    width = ICON_DEFAULT_SIDE;
    height = ICON_DEFAULT_SIDE;
    fit = 'max';
  }
  if (width !== undefined || height !== undefined) resize(lib, image, width, height, fit);
  // An icon is at most 256 pixels on a side, whatever was asked.
  if (to === 'ico' && (image.width > ICON_MAX_SIDE || image.height > ICON_MAX_SIDE)) resize(lib, image, ICON_MAX_SIDE, ICON_MAX_SIDE, 'max');

  if (settings.strip) image.strip();
  if (OPAQUE_OUTPUTS.has(to)) {
    image.backgroundColor = new lib.MagickColor(settings.background ?? '#ffffff');
    image.alpha(lib.AlphaAction.Remove);
  }
  if (QUALITY_OUTPUTS.has(to) && settings.quality !== undefined) image.quality = settings.quality;
  void context;

  // Smaller files that hold exactly the same picture.
  if (to === 'tiff') image.settings.compression = lib.CompressionMethod.Zip; // uncompressed by default: a photo takes 40% less
  if (to === 'tiff' || to === 'bmp' || to === 'psd') image.colorType = lib.ColorType.Optimize; // gray or 256-color pictures are stored as such, not as 24 bits
  if (to === 'webp' && image.width * image.height <= 8_000_000) image.settings.setDefine(lib.MagickFormat.WebP, 'method', '6'); // slowest, smallest
}

/**
 * A colour profile carried with a few bytes more than its own size field says (the Samsung Galaxy S26 camera's Display P3 profile
 * comes with 2 bytes of padding) is cut to its stated size: the PNG writer refuses it otherwise ("Incorrect data in iCCP"), and the
 * bytes past the stated size are not part of the profile. One that says it is longer than it is, or too short to be one, is dropped.
 */
function fitColorProfile(image: Magick.IMagickImage) {
  const icc = image.getProfile('icc');
  if (!icc) return;
  const data = icc.data;
  const stated = data.length >= 4 ? ((data[0]! << 24) | (data[1]! << 16) | (data[2]! << 8) | data[3]!) >>> 0 : 0;
  if (stated === data.length) return;
  if (stated >= 132 && stated < data.length) image.setProfile('icc', data.slice(0, stated));
  else image.removeProfile('icc');
}

function resize(lib: MagickLib, image: Magick.IMagickImage, width: number | undefined, height: number | undefined, fit: 'max' | 'crop' | 'scale') {
  const w = width ?? Math.max(1, Math.round((image.width * (height as number)) / image.height));
  const h = height ?? Math.max(1, Math.round((image.height * (width as number)) / image.width));
  const geometry = new lib.MagickGeometry(w, h);
  if (fit === 'max') {
    geometry.greater = true; // shrink only, never enlarge
    image.resize(geometry);
  } else if (fit === 'scale') {
    geometry.ignoreAspectRatio = true;
    image.resize(geometry);
  } else {
    geometry.fillArea = true;
    image.resize(geometry);
    image.crop(w, h, lib.Gravity.Center);
    image.resetPage();
  }
}

/** Reads the picture's size without decoding it. Undefined when it cannot be read. */
export function pictureSize(lib: MagickLib, bytes: Uint8Array, from: string): { width: number; height: number } | undefined {
  const coder = READ_AS[from];
  if (!coder) return undefined;
  try {
    const settings = new lib.MagickReadSettings();
    settings.format = lib.MagickFormat[coder];
    const info = lib.MagickImageInfo.create(bytes, settings);
    return { width: info.width, height: info.height };
  } catch {
    return undefined;
  }
}

export interface Frame {
  /** The frame as a PNG. */
  png: Uint8Array;
  /** How long it is shown, in milliseconds (at least 20, as browsers show it). */
  delayMs: number;
}

/**
 * The frames of an animated picture (every frame of a GIF or WebP, or the one picture of anything else) as PNGs with their times,
 * for turning into a video. ffmpeg is given these and never the user's file, so it only ever parses what we made.
 */
export function extractFrames(lib: MagickLib, bytes: Uint8Array, from: string, { maxPixels = SERVER_MAX_PIXELS, opaque = false }: { maxPixels?: number; opaque?: boolean } = {}): Frame[] {
  const input = getImageFormat(from);
  const coder = READ_AS[from];
  if (!input || !coder) throw new ConvertError('UNSUPPORTED_FORMAT');
  const first = bytes.subarray(0, IMAGE_MAGIC_BYTES);
  const mismatch = imageMagicMismatch(input, first);
  if (mismatch) throw new ConvertError('FORMAT_MISMATCH', `This file looks like ${IMAGE_FAMILY_LABEL[mismatch]} data, not ${input.label}.`);
  configure(lib, maxPixels);
  const collection = lib.MagickImageCollection.create();
  try {
    const read = new lib.MagickReadSettings();
    read.format = lib.MagickFormat[coder];
    const info = lib.MagickImageInfo.create(bytes, read);
    if (info.width * info.height > maxPixels) throw new ConvertError('TOO_LARGE', `This picture is ${info.width} × ${info.height} pixels, more than can be converted here.`);
    collection.read(bytes, read);
    if (collection.length > MAX_FRAMES) throw new ConvertError('TOO_LARGE', `The animation has more than ${MAX_FRAMES} frames.`);
    if (collection.length > 1) collection.coalesce();
    return Array.from(collection).map((image) => {
      if (opaque) {
        // Video has no transparency: lay each frame on white.
        image.backgroundColor = new lib.MagickColor('#ffffff');
        image.alpha(lib.AlphaAction.Remove);
      }
      return {
      png: image.write(lib.MagickFormat.Png, (data) => data.slice()),
      delayMs: Math.max(20, Math.round((image.animationDelay * 1000) / (image.animationTicksPerSecond || 100))) || 100,
      };
    });
  } catch (err) {
    return fail(err);
  } finally {
    collection.dispose();
  }
}

/** Most frames of an animation that become a video. */
export const MAX_FRAMES = 2000;
