import { CLIENT_CAPABILITY } from './capabilities.ts';
import {
  ALL_OUTPUT_IDS,
  DOCUMENT_ONLY_OUTPUT_IDS,
  LIVE_DOCUMENT_HUBS,
  LIVE_DOCUMENT_INPUTS,
  LIVE_IMAGE_INPUTS,
  LIVE_IMAGE_OUTPUT_IDS,
  documentInBrowser,
  documentInputsFor,
  hubOfLiveOutput,
  inputsFor,
  isMediaOutput,
  imageInBrowser,
  inputFormat,
  isPair,
  outputFormat,
  outputsFor,
} from './catalog.ts';
import { HUB_EXAMPLES, HUB_LABELS, hubOfInput, type DocumentHub } from './documents.ts';
import { FORMATS, OUTPUT_FORMAT_IDS, getFormat } from './formats.ts';
import { VIEWERS, viewerPageOf } from './viewers.ts';
import { viewMeta } from './content-view.ts';
import { browserOutputs, isServerless, pairInBrowser, serverlessMeta } from './serverless.ts';
import { USE_CASES_PATH, useCaseBySlug, useCaseMeta, useCasePage, useCasePages } from './use-cases.ts';

/**
 * A page of the site: a converter page (the input and output formats it is about, either of which can be open), or, with
 * `extract`, an extraction page (`/extract`, `/extract-rar`), which is about an input format only.
 */
export interface ConverterPage {
  from: string | null;
  to: string | null;
  extract?: boolean;
  /**
   * The overview of a category or group (`/image-converter`, `/document-converter`, `/spreadsheet-converter`): every format of it. The archive
   * converter's overview is the page with no format and no hub (`/archive-converter`).
   */
  hub?: 'image' | DocumentHub;
  /** The View section (`/view`, `/view-heic`): open a file, adjust it, download it (content-view.ts, viewers.ts). */
  view?: boolean;
  /** The home page (`/`): every kind of converter. Until 2 Nov 2026 the home page was the archive converter, and AI assistants called ConvertKitty "an archive converter". */
  home?: boolean;
  /**
   * A use-case page (`/use-cases/epub-to-kindle`, use-cases.ts): the slug, or '' for the overview (`/use-cases`). `from` and `to` are the conversion
   * its converter is set to; the address stays the use case's while the visitor picks other formats or drops files.
   */
  useCase?: string;
}

/** The home page: every kind of converter, one click away. */
export const HOME_PAGE: ConverterPage = { from: null, to: null, home: true };
/** The archive converter's overview. */
export const ARCHIVE_HUB: ConverterPage = { from: null, to: null };
export const isHomePage = (page: ConverterPage): boolean => !!page.home;

/** The hub a page belongs to: its own, for an overview; else the hub of the format it is about (null for archives and pictures). */
export function hubOfPage(page: ConverterPage): 'image' | DocumentHub | null {
  if (page.home || page.view || page.useCase === '') return null;
  if (page.hub) return page.hub;
  if (page.extract) return null;
  const id = page.from ?? page.to;
  if (!id) return null;
  const category = (page.from ? inputFormat(id) : outputFormat(id))?.category;
  if (category === 'image') return 'image';
  if (category !== 'document') return null;
  return page.from ? hubOfInput(id) : hubOfLiveOutput(id);
}

const isInput = (id: string) => !!inputFormat(id);
const isOutput = (id: string) => ALL_OUTPUT_IDS.includes(id);

/** The address of a page: `/`, `/archive-converter`, `/7z-converter`, `/to-rar`, `/7z-to-rar`, `/extract`, `/extract-7z` or `/image-converter`. Format ids never contain "-". */
export function converterPath({ from, to, extract, hub, home, view, useCase }: ConverterPage): string {
  if (home) return '/';
  if (useCase !== undefined) return useCase ? `${USE_CASES_PATH}/${useCase}` : USE_CASES_PATH;
  if (view) return from ? `/view-${from}` : '/view';
  if (hub) return `/${hub}-converter`;
  if (extract) return from ? `/extract-${from}` : '/extract';
  if (from && to) return `/${from}-to-${to}`;
  if (from) return `/${from}-converter`;
  if (to) return `/to-${to}`;
  return '/archive-converter';
}

/** Reads a converter page's address, or returns null when the path is not one (unknown formats included). */
export function parseConverterPath(pathname: string): ConverterPage | null {
  const path = decodeURIComponent(pathname).toLowerCase().replace(/\/+$/, '') || '/';
  if (path === '/') return { ...HOME_PAGE };
  if (path === '/archive-converter') return { ...ARCHIVE_HUB };
  if (path === '/view') return { from: null, to: null, view: true };
  if (path === USE_CASES_PATH) return { from: null, to: null, useCase: '' };
  const job = new RegExp(`^${USE_CASES_PATH}/([a-z0-9-]+)$`).exec(path);
  if (job) {
    const u = useCaseBySlug(job[1]!);
    return u ? useCasePage(u) : null;
  }
  const viewing = /^\/view-([a-z0-9.]+)$/.exec(path);
  if (viewing) return viewerPageOf(viewing[1]) && viewing[1] !== 'tif' ? { from: viewing[1]!, to: null, view: true } : null;
  if (path === '/image-converter') return { from: null, to: null, hub: 'image' };
  const hub = /^\/([a-z]+)-converter$/.exec(path)?.[1] as DocumentHub | undefined;
  if (hub && LIVE_DOCUMENT_HUBS.includes(hub)) return { from: null, to: null, hub };
  if (path === '/extract') return { from: null, to: null, extract: true };
  let m = /^\/extract-([a-z0-9.]+)$/.exec(path);
  if (m) return getFormat(m[1]!) ? { from: m[1]!, to: null, extract: true } : null;
  m = /^\/([a-z0-9.]+)-converter$/.exec(path);
  if (m) return isInput(m[1]!) ? { from: m[1]!, to: null } : null;
  m = /^\/to-([a-z0-9.]+)$/.exec(path);
  if (m) return isOutput(m[1]!) ? { from: null, to: m[1]! } : null;
  m = /^\/([a-z0-9.]+)-to-([a-z0-9.]+)$/.exec(path);
  if (m) return isPair(m[1]!, m[2]!) ? { from: m[1]!, to: m[2]! } : null;
  return null;
}

/**
 * The page's heading: "7Z to RAR Converter", "7Z Converter", "Convert to RAR", "Extract 7Z Files", or null for the home page.
 * The output pages don't say "RAR Converter": that is /rar-converter's heading, and two pages with one heading compete in
 * search results.
 */
export function converterTitle({ from, to, extract, hub, home, view, useCase }: ConverterPage): string | null {
  if (home) return null;
  if (useCase !== undefined) return useCase ? (useCaseBySlug(useCase)?.name ?? null) : 'Use cases';
  const label = (id: string) => inputFormat(id)?.label ?? outputFormat(id)?.label ?? id.toUpperCase();
  if (view) return from ? `${label(from)} Viewer` : 'File Viewer';
  if (hub) return `${hub === 'image' ? 'Image' : HUB_LABELS[hub]} Converter`;
  if (extract) return from ? `Extract ${label(from)} Files` : 'Extract Files from Any Archive';
  if (from && to) return `${label(from)} to ${label(to)} Converter`;
  if (from) return `${label(from)} Converter`;
  if (to) return `Convert to ${label(to)}`;
  return 'Archive Converter';
}

/** How many formats ConvertKitty reads, and how many conversions it offers (each pair has its page). */
export const siteCounts = () => {
  const inputs = [...new Set([...FORMATS, ...LIVE_IMAGE_INPUTS, ...LIVE_DOCUMENT_INPUTS].map((f) => f.id))].filter((id) => !isServerless() || browserOutputs(id).length).length;
  const conversions = allConverterPages().filter((p) => p.from && p.to && p.useCase === undefined && (!isServerless() || pairInBrowser(p.from, p.to))).length;
  return { inputs, conversions };
};
/** "1,933": a count as people write it. */
export const thousands = (n: number) => n.toLocaleString('en-US');

/** The home page: what ConvertKitty is, all of it. */
export const HOME_META = {
  title: 'ConvertKitty: Free File Converter for Images, Docs, Video & Audio',
  description:
    'Free online file converter, no sign-up, no watermark: images, documents, spreadsheets, e-books, audio, video, fonts and archives. 1,900+ conversions.',
};

/** The archive converter's overview (the home page's words until 2 Nov 2026). */
export const ARCHIVE_HUB_META = () => ({
  title: `Archive Converter: ZIP, RAR, 7Z and ${FORMATS.length - 3} More | ConvertKitty`,
  description: `Convert ZIP, RAR, 7Z, TAR and ${FORMATS.length - 4} other archive formats online, for free. It runs in your browser whenever possible, so your files stay on your device.`,
});

/** The archive converter's pages: its overview, then each input, each output and each pair, then the extraction pages. */
export function archivePages(): ConverterPage[] {
  const pages: ConverterPage[] = [{ ...ARCHIVE_HUB }];
  for (const f of FORMATS) pages.push({ from: f.id, to: null });
  for (const to of OUTPUT_FORMAT_IDS) pages.push({ from: null, to });
  for (const f of FORMATS) for (const to of OUTPUT_FORMAT_IDS) if (f.id !== to) pages.push({ from: f.id, to });
  pages.push({ from: null, to: null, extract: true });
  for (const f of FORMATS) pages.push({ from: f.id, to: null, extract: true });
  return pages;
}

/** The image converter's pages: the overview, then each input, each output and each pair that is live. */
export function imagePages(): ConverterPage[] {
  const pages: ConverterPage[] = [{ from: null, to: null, hub: 'image' }];
  for (const f of LIVE_IMAGE_INPUTS) pages.push({ from: f.id, to: null });
  for (const to of LIVE_IMAGE_OUTPUT_IDS) if (!isMediaOutput(to)) pages.push({ from: null, to });
  for (const f of LIVE_IMAGE_INPUTS) for (const to of outputsFor(f.id)) pages.push({ from: f.id, to });
  return pages;
}

/**
 * The document converter's pages: the overview, then each input, each output only documents make (`/to-pdf` and `/to-jpg` are the
 * picture converter's pages) and each pair that is live.
 */
export function documentPages(): ConverterPage[] {
  const pages: ConverterPage[] = LIVE_DOCUMENT_HUBS.map((hub) => ({ from: null, to: null, hub }));
  for (const f of LIVE_DOCUMENT_INPUTS) pages.push({ from: f.id, to: null });
  for (const to of DOCUMENT_ONLY_OUTPUT_IDS) pages.push({ from: null, to });
  for (const f of LIVE_DOCUMENT_INPUTS) for (const to of outputsFor(f.id)) pages.push({ from: f.id, to });
  return pages;
}

/** Every page's address: the home page, then archives, pictures and documents. For the sitemap. */
export function allConverterPages(): ConverterPage[] {
  return [HOME_PAGE, ...archivePages(), ...imagePages(), ...documentPages(), ...viewPages(), ...useCasePages()];
}

/** The View section's pages: its overview, then one viewer per format that has a page. */
export function viewPages(): ConverterPage[] {
  return [{ from: null, to: null, view: true }, ...VIEWERS.map((v) => ({ from: v.id, to: null, view: true }))];
}

/** A title that fits a search result (about 60 characters): the words that only pad it are dropped, one at a time, until it does. */
function fitTitle(title: string): string {
  let out = title;
  for (const [long, short] of [[' Files Online |', ' Files |'], [', Free Online |', ' |'], [' Online |', ' |']] as const) {
    if (out.length <= 60) break;
    out = out.replace(long, short);
  }
  return out;
}

/** A description that fits a search result (160 characters): the last sentences go first, then the last words. */
function fitDescription(text: string): string {
  if (text.length <= 160) return text;
  const sentences = text.match(/[^.!?]+[.!?]+(?:\s+|$)/g)?.map((s) => s.trim()) ?? [text];
  while (sentences.length > 1 && sentences.join(' ').length > 160) sentences.pop();
  const kept = sentences.join(' ');
  return kept.length <= 160 ? kept : `${kept.slice(0, 157).replace(/\s+\S*$/, '')}…`;
}

/** The page's title and description for search results and link previews. The page and the server both use it. */
export function converterMeta(page: ConverterPage): { title: string; description: string } {
  const own = rawConverterMeta(page);
  const { title, description } = isServerless() ? serverlessMeta(page, own) : own;
  return { title: fitTitle(title), description: fitDescription(description) };
}

function rawConverterMeta(page: ConverterPage): { title: string; description: string } {
  const { from, to } = page;
  if (page.hub === 'image') return IMAGE_HUB_META();
  if (page.hub) return documentHubMeta(page.hub);
  if (page.home) return isServerless() ? { ...HOME_META, description: HOME_META.description.replace(/[\d,]+\+ conversions/, `${thousands(siteCounts().conversions)} conversions`) } : HOME_META;
  if (page.useCase !== undefined) return useCaseMeta(page);
  if (page.view) return viewMeta(page);
  if (!from && !to && !page.extract) return ARCHIVE_HUB_META();
  if ((from && inputFormat(from)?.category === 'document') || (!from && to && outputFormat(to)?.category === 'document')) return documentMeta(page);
  if ((from && inputFormat(from)?.category === 'image') || (!from && to && outputFormat(to)?.category === 'image')) return imageMeta(page);
  const label = (id: string) => getFormat(id)?.label ?? id.toUpperCase();
  // "ZIP (ZIP archive)" reads badly, so the description is only added when it says something the label doesn't.
  const named = (id: string) => {
    const d = getFormat(id)?.description;
    return d && !d.toLowerCase().startsWith(label(id).toLowerCase()) ? `${label(id)} (${d})` : label(id);
  };

  if (page.extract && from) {
    return {
      title: `Extract ${label(from)} Files Online (Free) | ConvertKitty`,
      description: CLIENT_CAPABILITY.read.includes(from)
        ? `Open ${label(from)} files online: see what's inside, save single files, or get them all as a ZIP. It runs in your browser, so your files stay on your device.`
        : `Get the files out of ${named(from)} files online, for free. Opened on our server and sent back as one ZIP; files are deleted after 72 hours.`,
    };
  }
  if (page.extract) {
    return {
      title: 'Extract Files from Any Archive Online (Free) | ConvertKitty',
      description: `Open ZIP, RAR, 7Z, TAR.GZ and ${FORMATS.length - 4} more archive formats online, for free. See what's inside, save single files, or download them all as a ZIP.`,
    };
  }

  if (from && to) {
    const inBrowser = CLIENT_CAPABILITY.read.includes(from) && CLIENT_CAPABILITY.write.includes(to);
    return {
      title: `${label(from)} to ${label(to)} Converter (Free, Online) | ConvertKitty`,
      description: `Convert ${named(from)} files to ${label(to)} online, for free. ${
        inBrowser ? 'It runs right in your browser, so your files stay on your device.' : 'Converted on our server; files are deleted after 72 hours.'
      }`,
    };
  }
  if (from) {
    const outputs = OUTPUT_FORMAT_IDS.filter((id) => id !== from).slice(0, 3).map(label);
    return {
      title: `${label(from)} Converter: Convert ${label(from)} Files Online | ConvertKitty`,
      description: `Convert ${named(from)} files to ${outputs.join(', ')} and more, online and free. ${
        CLIENT_CAPABILITY.read.includes(from) ? 'Most conversions run in your browser, so files stay on your device.' : 'No software to install.'
      }`,
    };
  }
  const target = to!;
  const famous = ['zip', 'rar', '7z', 'tar.gz'].filter((id) => id !== target);
  const others = FORMATS.filter((f) => f.id !== target && !famous.includes(f.id)).length;
  return {
    title: `Convert Files to ${label(target)} Online (Free) | ConvertKitty`,
    description: `Convert ${famous.map(label).join(', ')} and ${others} other archive formats to ${label(target)} online, for free. ${
      CLIENT_CAPABILITY.write.includes(target) ? 'Most conversions run in your browser, so files stay on your device.' : 'No software to install.'
    }`,
  };
}

const IMAGE_HUB_META = () => ({
  title: `Image Converter: ${LIVE_IMAGE_INPUTS.length} Formats, Free Online | ConvertKitty`,
  description: `Convert HEIC, RAW, PSD, TIFF, PNG, JPG and ${LIVE_IMAGE_INPUTS.length - 6} more image formats online, for free. Most run in your browser, so files stay on your device.`,
});

/** The outputs a description names first, when it can only name a few. */
const POPULAR_IMAGE_OUTPUTS = ['jpg', 'png', 'webp', 'pdf', 'tiff'];
/** The inputs a description names first. */
const POPULAR_IMAGE_INPUTS = ['heic', 'png', 'jpg', 'webp', 'tiff', 'psd'];

/** Titles and descriptions of the image converter's pages (the overview is IMAGE_HUB_META). */
function imageMeta(page: ConverterPage): { title: string; description: string } {
  const { from, to } = page;
  const label = (id: string) => inputFormat(id)?.label ?? outputFormat(id)?.label ?? id.toUpperCase();
  const named = (id: string) => {
    const d = inputFormat(id)?.description;
    return d && !d.toLowerCase().startsWith(label(id).toLowerCase()) ? `${label(id)} (${d})` : label(id);
  };
  if (from && to) {
    return {
      title: `${label(from)} to ${label(to)} Converter (Free, Online) | ConvertKitty`,
      description: `Convert ${named(from)} files to ${label(to)} online, for free. ${
        imageInBrowser(from, to) ? 'It runs right in your browser, so your files stay on your device.' : 'Converted on our server; files are deleted after 72 hours.'
      }`,
    };
  }
  if (from) {
    const outputs = outputsFor(from);
    const picked = [...POPULAR_IMAGE_OUTPUTS.filter((id) => outputs.includes(id)), ...outputs].filter((id, i, all) => all.indexOf(id) === i).slice(0, 3).map(label);
    return {
      title: `${label(from)} Converter: Convert ${label(from)} Files Online | ConvertKitty`,
      description: `Convert ${named(from)} files to ${picked.join(', ')} and more, online and free. ${
        imageInBrowser(from, outputs[0] ?? 'jpg') ? 'Most conversions run in your browser, so files stay on your device.' : 'No software to install.'
      }`,
    };
  }
  const target = to!;
  const sources = POPULAR_IMAGE_INPUTS.filter((id) => id !== target && LIVE_IMAGE_INPUTS.some((fmt) => fmt.id === id));
  const others = LIVE_IMAGE_INPUTS.filter((fmt) => fmt.id !== target && !sources.includes(fmt.id)).length;
  return {
    title: `Convert Images to ${label(target)} Online (Free) | ConvertKitty`,
    description: `Convert ${sources.slice(0, 4).map(label).join(', ')} and ${others + sources.length - 4} other image formats to ${label(target)} online, for free. Most conversions run in your browser, so files stay on your device.`,
  };
}

/** The overview of the document converter or of one of its groups. */
function documentHubMeta(hub: DocumentHub): { title: string; description: string } {
  const formats = LIVE_DOCUMENT_INPUTS.filter((f) => hubOfInput(f.id) === hub).length;
  return {
    title: `${HUB_LABELS[hub]} Converter: ${formats} Formats, Free Online | ConvertKitty`,
    description: `Convert ${HUB_EXAMPLES[hub]} online, for free, between ${formats} formats. No software to install; files are deleted after 72 hours.`,
  };
}

/** The outputs a document description names first, when it can only name a few. */
const POPULAR_DOCUMENT_OUTPUTS = ['pdf', 'docx', 'txt', 'html', 'jpg', 'png'];
/** The inputs a document description names first. */
const POPULAR_DOCUMENT_INPUTS = ['docx', 'pdf', 'doc', 'odt', 'rtf', 'md', 'txt'];
/** The formats a "convert to X" page names first, by the kind of file X is. */
const POPULAR_INPUTS_BY_HUB: Partial<Record<DocumentHub, string[]>> = {
  spreadsheet: ['xlsx', 'xls', 'csv', 'ods'],
  presentation: ['pptx', 'ppt', 'odp', 'pdf'],
  ebook: ['epub', 'mobi', 'azw3', 'pdf', 'docx'],
  audio: ['mp4', 'wav', 'mp3', 'm4a', 'flac', 'mov'],
  video: ['mov', 'mkv', 'avi', 'mp4', 'webm', 'wmv', 'gif'],
  vector: ['svg', 'ai', 'pdf', 'eps'],
  font: ['ttf', 'otf', 'woff', 'woff2'],
};
/** What a "convert to X" page's title and description call the files that go in. */
const TO_PAGE_NOUN: Readonly<Record<DocumentHub, string>> = { document: 'Documents', spreadsheet: 'Spreadsheets', presentation: 'Presentations', ebook: 'E-books', audio: 'Audio and Video', video: 'Video', vector: 'Drawings', font: 'Fonts' };
const TO_PAGE_KIND: Readonly<Record<DocumentHub, string>> = { document: 'document', spreadsheet: 'spreadsheet', presentation: 'presentation', ebook: 'e-book', audio: 'audio and video', video: 'video', vector: 'drawing', font: 'font' };

/** Titles and descriptions of the document converter's pages (the overview is DOCUMENT_HUB_META). */
function documentMeta(page: ConverterPage): { title: string; description: string } {
  const { from, to } = page;
  const label = (id: string) => inputFormat(id)?.label ?? outputFormat(id)?.label ?? id.toUpperCase();
  const named = (id: string) => {
    const d = inputFormat(id)?.description;
    return d && !d.toLowerCase().startsWith(label(id).toLowerCase()) ? `${label(id)} (${d})` : label(id);
  };
  if (from && to) {
    return {
      title: `${label(from)} to ${label(to)} Converter (Free, Online) | ConvertKitty`,
      description: `Convert ${named(from)} files to ${label(to)} online, for free. ${
        documentInBrowser(from, to) ? 'It runs right in your browser, so your files stay on your device.' : 'Converted on our server; files are deleted after 72 hours.'
      }`,
    };
  }
  if (from) {
    const outputs = outputsFor(from);
    const picked = [...POPULAR_DOCUMENT_OUTPUTS.filter((id) => outputs.includes(id)), ...outputs].filter((id, i, all) => all.indexOf(id) === i).slice(0, 3).map(label);
    return {
      title: `${label(from)} Converter: Convert ${label(from)} Files Online | ConvertKitty`,
      description: `Convert ${named(from)} files to ${picked.join(', ')} and more, online and free. No software to install; files are deleted after 72 hours.`,
    };
  }
  const target = to!;
  const hub = hubOfLiveOutput(target);
  const inputs = (isMediaOutput(target) ? inputsFor(target) : documentInputsFor(target)).filter((id) => id !== target);
  const popular = [...(POPULAR_INPUTS_BY_HUB[hub] ?? POPULAR_DOCUMENT_INPUTS), ...POPULAR_DOCUMENT_INPUTS].filter((id, i, all) => inputs.includes(id) && all.indexOf(id) === i);
  const sources = (popular.length >= 4 ? popular : [...popular, ...inputs.filter((id) => !popular.includes(id))]).slice(0, 4);
  const others = inputs.length - sources.length;
  return {
    title: `Convert ${TO_PAGE_NOUN[hub]} to ${label(target)} Online (Free) | ConvertKitty`,
    description: `Convert ${sources.map(label).join(', ')} and ${others} other ${TO_PAGE_KIND[hub]} ${others === 1 ? 'format' : 'formats'} to ${label(target)} online, for free. No software to install; files are deleted after 72 hours.`,
  };
}
