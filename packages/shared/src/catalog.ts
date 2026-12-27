import documentPairsData from './document-pairs.json' with { type: 'json' };
import pairsData from './image-pairs.json' with { type: 'json' };
import { DOCUMENT_FORMATS, HUB_LABELS, getDocumentFormat, getDocumentOnlyOutput, hubOfGroup, hubOfOutput, type DocumentFormat, type DocumentHub } from './documents.ts';
import { FORMATS, OUTPUT_FORMAT_IDS, getFormat } from './formats.ts';
import { AUDIO, VIDEO } from './media.ts';
import { FREE_PLAN } from './plan.ts';
import { CLIENT_MAX_BYTES } from './route.ts';
import { detectDocumentFormat, detectFormat, detectImageFormat } from './names.ts';
import { IMAGE_FORMATS, IMAGE_OUTPUTS, getImageFormat, getImageOutput, type ImageFormat } from './images.ts';

/**
 * One list of formats across the categories (archives, images), so pages, pickers and the server ask one place.
 * Format ids never collide between categories, because a page's address is made of them (`/heic-to-jpg`); a test checks it.
 */
export type Category = 'archive' | 'image' | 'document';

/** One conversion CloudConvert offers from an image format, and what we do with it. */
export interface ImagePair {
  from: string;
  to: string;
  /** 1: shipped now. 2: needs a tool of its own, shipped when the server has it. 0: not planned. */
  wave: 0 | 1 | 2;
  /** The input may hold several pages and the output holds one picture each: the pages come back as a ZIP. */
  multi: boolean;
  /** The groups of settings that apply (see image-settings.ts). */
  settings: string[];
  engine: string;
}

export const IMAGE_PAIRS: readonly ImagePair[] = pairsData as ImagePair[];

/** One conversion CloudConvert offers from a document format. `wave` is 1 when we build it, 0 when no tool is known (or it is no conversion). */
export type DocumentPair = ImagePair;

export const DOCUMENT_PAIRS: readonly DocumentPair[] = documentPairsData as DocumentPair[];

const DOCUMENT_PAIR_BY_KEY = new Map(DOCUMENT_PAIRS.map((p) => [`${p.from}>${p.to}`, p]));

/** The pair, when it exists, is built and moves between two different formats. */
export function documentPair(from: string, to: string): DocumentPair | undefined {
  const pair = DOCUMENT_PAIR_BY_KEY.get(`${from}>${to}`);
  return pair && pair.wave === 1 && pair.from !== pair.to ? pair : undefined;
}

/** The settings and shape of a live pair of either kind of file that has them (pictures and documents). */
export function pairOf(from: string, to: string): ImagePair | undefined {
  return imagePair(from, to) ?? documentPair(from, to);
}

/** Waves live on the website. A pair whose tool the server doesn't have is greyed out and refused there, so a wave can be live before every deployment has its tools. */
export const LIVE_WAVE = 2;

const PAIR_BY_KEY = new Map(IMAGE_PAIRS.map((p) => [`${p.from}>${p.to}`, p]));

/** The pair, when it exists, is live and moves between two different formats. */
export function imagePair(from: string, to: string): ImagePair | undefined {
  const pair = PAIR_BY_KEY.get(`${from}>${to}`);
  return pair && pair.wave >= 1 && pair.wave <= LIVE_WAVE && pair.from !== pair.to ? pair : undefined;
}

export interface CatalogFormat {
  id: string;
  label: string;
  description: string;
  category: Category;
  /** Lowercase, leading dot. The first is used when naming files. */
  extensions: string[];
}

export const LIVE_IMAGE_INPUTS: readonly ImageFormat[] = IMAGE_FORMATS.filter((fmt) => IMAGE_PAIRS.some((p) => p.from === fmt.id && imagePair(p.from, p.to)));

/** Output ids that have at least one live pair: the pages `/to-webp` exist for these. */
export const LIVE_IMAGE_OUTPUT_IDS: readonly string[] = IMAGE_OUTPUTS.filter((out) => IMAGE_PAIRS.some((p) => p.to === out.id && imagePair(p.from, p.to))).map((out) => out.id);

export const LIVE_DOCUMENT_INPUTS: readonly DocumentFormat[] = DOCUMENT_FORMATS.filter((fmt) => DOCUMENT_PAIRS.some((p) => p.from === fmt.id && documentPair(p.from, p.to)));

/** The hubs that have at least one live input, the document hub first. */
export const LIVE_DOCUMENT_HUBS: readonly DocumentHub[] = (Object.keys(HUB_LABELS) as DocumentHub[]).filter((hub) => hub === 'document' || LIVE_DOCUMENT_INPUTS.some((fmt) => hubOfGroup(fmt.group) === hub));
/** Sound and video outputs: the pages `/to-mp3` and `/to-mp4` are about audio and video files, though pictures (GIF, WebP) can be saved as them too. */
export const isMediaOutput = (id: string): boolean => ['audio', 'video'].includes(hubOfOutput(id));
/** The hub of an output, or the document hub while the output's own hub has no live format yet. */
export const hubOfLiveOutput = (id: string): DocumentHub => {
  const hub = hubOfOutput(id);
  return LIVE_DOCUMENT_HUBS.includes(hub) ? hub : 'document';
};
/** The live input formats of one hub. */
export const documentInputsOfHub = (hub: DocumentHub): DocumentFormat[] => LIVE_DOCUMENT_INPUTS.filter((fmt) => hubOfGroup(fmt.group) === hub);

/** Every output id with a live document pair, those pictures also make included (PDF, JPG…). */
export const LIVE_DOCUMENT_OUTPUT_IDS: readonly string[] = [...new Set(DOCUMENT_PAIRS.filter((p) => documentPair(p.from, p.to)).map((p) => p.to))];

/** Outputs only documents make: the pages `/to-docx` exist for these as document pages (`/to-pdf` and `/to-jpg` stay picture pages). */
export const DOCUMENT_ONLY_OUTPUT_IDS: readonly string[] = LIVE_DOCUMENT_OUTPUT_IDS.filter((id) => !LIVE_IMAGE_OUTPUT_IDS.includes(id) || isMediaOutput(id));

export function categoryOf(id: string): Category | undefined {
  if (getFormat(id)) return 'archive';
  if (LIVE_IMAGE_INPUTS.some((fmt) => fmt.id === id)) return 'image';
  if (LIVE_DOCUMENT_INPUTS.some((fmt) => fmt.id === id)) return 'document';
  return undefined;
}

/** An input format of any category. */
export function inputFormat(id: string): CatalogFormat | undefined {
  const archive = getFormat(id);
  if (archive) return { id: archive.id, label: archive.label, description: archive.description, category: 'archive', extensions: archive.extensions };
  const image = LIVE_IMAGE_INPUTS.find((fmt) => fmt.id === id);
  if (image) return { id: image.id, label: image.label, description: image.description, category: 'image', extensions: image.extensions };
  const document = LIVE_DOCUMENT_INPUTS.find((fmt) => fmt.id === id);
  return document && { id: document.id, label: document.label, description: document.description, category: 'document', extensions: document.extensions };
}

/** An output format of any category. */
export function outputFormat(id: string): CatalogFormat | undefined {
  if (OUTPUT_FORMAT_IDS.includes(id)) {
    const archive = getFormat(id);
    return { id, label: id.toUpperCase(), description: archive?.description ?? `${id.toUpperCase()} archive`, category: 'archive', extensions: archive?.extensions ?? [`.${id}`] };
  }
  const out = LIVE_IMAGE_OUTPUT_IDS.includes(id) ? getImageOutput(id) : undefined;
  if (out) return { id: out.id, label: out.label, description: out.description, category: isMediaOutput(id) ? 'document' : 'image', extensions: [out.extension] };
  const doc = DOCUMENT_ONLY_OUTPUT_IDS.includes(id) ? getDocumentOnlyOutput(id) : undefined;
  return doc && { id: doc.id, label: doc.label, description: doc.description, category: 'document', extensions: [doc.extension] };
}

/** Every output id of any category (an id both pictures and documents make is listed once). */
export const ALL_OUTPUT_IDS: readonly string[] = [...new Set([...OUTPUT_FORMAT_IDS, ...LIVE_IMAGE_OUTPUT_IDS, ...DOCUMENT_ONLY_OUTPUT_IDS])];

/** Whether the catalog has a conversion from one format to the other. (Whether an engine can do it is up to the engines.) */
export function isPair(from: string, to: string): boolean {
  if (getFormat(from)) return OUTPUT_FORMAT_IDS.includes(to) && from !== to;
  return !!pairOf(from, to);
}

/** The outputs the catalog has for an input format. */
export function outputsFor(from: string): string[] {
  if (getFormat(from)) return OUTPUT_FORMAT_IDS.filter((id) => id !== from);
  return [...IMAGE_PAIRS, ...DOCUMENT_PAIRS].filter((p) => p.from === from && pairOf(p.from, p.to)).map((p) => p.to);
}

/** The picture inputs the catalog has for an output format. */
export const imageInputsFor = (to: string): string[] => inputsFor(to).filter((id) => categoryOf(id) === 'image');
/** The document inputs the catalog has for an output format. */
export const documentInputsFor = (to: string): string[] => inputsFor(to).filter((id) => categoryOf(id) === 'document');

/** The inputs the catalog has for an output format. */
export function inputsFor(to: string): string[] {
  if (OUTPUT_FORMAT_IDS.includes(to)) return FORMATS.map((fmt) => fmt.id).filter((id) => id !== to);
  return [...IMAGE_PAIRS, ...DOCUMENT_PAIRS].filter((p) => p.to === to && pairOf(p.from, p.to)).map((p) => p.from);
}

/** Archive formats and image formats side by side, for code that needs the file's name and extensions. */
export function extensionsOf(id: string): string[] {
  return getFormat(id)?.extensions ?? getImageFormat(id)?.extensions ?? getDocumentFormat(id)?.extensions ?? [`.${id}`];
}

/**
 * What the in-browser image engine is built to read and write. Pages say "in your browser" only for pairs inside these lists; the
 * page still checks at run time that this browser really can, and the server does the rest. (Camera RAW needs LibRaw, PostScript
 * needs Ghostscript, XPS needs MuPDF and ODG/PUB need LibreOffice; none of them runs in a browser.)
 */
export const BROWSER_IMAGE_READ: readonly string[] = IMAGE_FORMATS.filter((fmt) => fmt.group !== 'raw' && !['eps', 'ps', 'xps', 'odd', 'odg', 'pub'].includes(fmt.id)).map((fmt) => fmt.id);
export const BROWSER_IMAGE_WRITE: readonly string[] = ['avif', 'bmp', 'eps', 'gif', 'icns', 'ico', 'jpg', 'pdf', 'png', 'ps', 'psd', 'svg', 'tiff', 'webp'];

/** Whether the browser engine is built to do this image pair (see above). */
/** Raster pictures can be traced into SVG in the browser; the vector and document inputs can't (they are not in BROWSER_IMAGE_READ). */
export const imageInBrowser = (from: string, to: string) => BROWSER_IMAGE_READ.includes(from) && BROWSER_IMAGE_WRITE.includes(to);

/**
 * Document pairs the browser engine does (the page still checks at run time that this browser really can, and the server does the
 * rest): see lib/document-browser in the web app. Pages say "in your browser" only for these.
 */
export const BROWSER_DOCUMENT_PAIRS: ReadonlySet<string> = new Set<string>([
  'txt>html', 'txt>md', 'txt>docx',
  'md>html', 'md>txt', 'md>docx',
  'html>md', 'html>txt', 'html>docx',
  'docx>html', 'docx>md', 'docx>txt', 'docm>html', 'docm>md', 'docm>txt', 'dotx>html', 'dotx>txt',
  'pdf>txt', 'pdf>png', 'pdf>jpg', 'pdf>webp', 'pdf>avif', 'pdf>bmp', 'pdf>gif', 'pdf>ico', 'pdf>psd', 'pdf>tiff',
]);

/**
 * Video and sound pairs that ffmpeg does in the browser (worker/media.worker.ts in the web app), of the pairs the server's ffmpeg does. Flash is
 * left out: its files are looked into before ffmpeg gets them, and that code is the server's. CAVS, DSS and WTV are left out because there is no
 * sample to test them with; every other pair was converted in Chrome and its result decoded (533 pairs, 2026-12-26).
 */
const SERVER_ONLY_MEDIA = ['swf', 'cavs', 'dss', 'wtv'];
export const BROWSER_MEDIA_PAIRS: ReadonlySet<string> = new Set(
  DOCUMENT_PAIRS.filter((p) => p.engine === 'ffmpeg' && !SERVER_ONLY_MEDIA.includes(p.from) && (AUDIO[p.to] || VIDEO[p.to])).map((p) => `${p.from}>${p.to}`),
);
export const mediaInBrowser = (from: string, to: string) => BROWSER_MEDIA_PAIRS.has(`${from}>${to}`);

/** Every pair of the document catalog that runs in the browser, whichever engine does it: what the routing rules go by. */
export const BROWSER_CATALOG_PAIRS: ReadonlySet<string> = new Set([...BROWSER_DOCUMENT_PAIRS, ...BROWSER_MEDIA_PAIRS]);

/** Whether a browser engine is built to do this document, video or audio pair (see above). */
export const documentInBrowser = (from: string, to: string) => BROWSER_CATALOG_PAIRS.has(`${from}>${to}`);

/** The largest file converted in the browser: video and sound are read piece by piece, everything else is held in memory whole. */
export const clientMaxBytes = (from: string, to: string) => (mediaInBrowser(from, to) ? FREE_PLAN.maxFileBytes : CLIENT_MAX_BYTES);

/** The input format a file name says it is, of any category (an archive extension wins over an image one, an image one over a document one). */
export function detectInput(filename: string): CatalogFormat | undefined {
  const archive = detectFormat(filename);
  if (archive) return inputFormat(archive.id);
  const image = detectImageFormat(filename);
  if (image) return inputFormat(image);
  const document = detectDocumentFormat(filename);
  return document ? inputFormat(document) : undefined;
}
