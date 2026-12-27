import { LIVE_IMAGE_INPUTS, LIVE_IMAGE_OUTPUT_IDS, isMediaOutput, documentInputsFor, imageInBrowser, imagePair, inputFormat, outputFormat, outputsFor, imageInputsFor } from './catalog.ts';
import { getImageFormat, getImageOutput, IMAGE_GROUP_LABELS, type ImageGroup } from './images.ts';
import { pageHero } from './content-hero.ts';
import { CONTENT_UPDATED, an, freeAnswer, measuredSpeed, size, type ContentLimits, type ContentLink, type PageContent } from './content.ts';
import { converterPath, converterTitle, type ConverterPage } from './pages.ts';
import { FREE_PLAN } from './plan.ts';
import { CLIENT_MAX_BYTES } from './route.ts';

/**
 * The words on the image converter's pages, written to the same shape as the archive pages (see content.ts). Every claim about
 * a format is meant to be checkable; a field is left out rather than guessed. The entry points are called by content.ts.
 */

/** The outputs the picture converter's own pages are about: sound and video outputs have pages of their own (`/to-mp3`). */
const PICTURE_OUTPUT_IDS = LIVE_IMAGE_OUTPUT_IDS.filter((id) => !isMediaOutput(id));

/** True for the image overview and for every page about an image format. */
export function isImagePage(page: ConverterPage): boolean {
  if (page.hub) return page.hub === 'image';
  if (page.extract) return false;
  if (page.from) return inputFormat(page.from)?.category === 'image';
  return !!page.to && outputFormat(page.to)?.category === 'image';
}

/** Facts about a format, for the comparison table. */
interface Facts {
  about: string;
  compression: string;
  transparency: string;
  animation: string;
  created?: string;
  bestFor: string;
}

const RAW_MAKERS: Record<string, string> = {
  '3fr': 'Hasselblad',
  arw: 'Sony',
  cr2: 'Canon',
  cr3: 'Canon',
  crw: 'Canon',
  dcr: 'Kodak',
  erf: 'Epson',
  mos: 'Leaf',
  mrw: 'Minolta',
  nef: 'Nikon',
  orf: 'Olympus',
  pef: 'Pentax',
  raf: 'Fujifilm',
  rw2: 'Panasonic',
  x3f: 'Sigma',
};

const FACTS: Record<string, Facts> = {
  jpg: {
    about: 'JPG (also written JPEG) is the most common photo format. It makes photographs small by discarding detail the eye barely notices, but quality drops a little every time a JPG is saved again.',
    compression: 'Lossy (DCT)',
    transparency: 'No',
    animation: 'No',
    created: 'Joint Photographic Experts Group, 1992',
    bestFor: 'Photos for sharing and the web',
  },
  jpeg: {
    about: 'JPEG is the same format as JPG with a longer extension: both names mean the same lossy photo files, which every device and program opens.',
    compression: 'Lossy (DCT)',
    transparency: 'No',
    animation: 'No',
    created: 'Joint Photographic Experts Group, 1992',
    bestFor: 'Photos for sharing and the web',
  },
  jfif: {
    about: 'JFIF (JPEG File Interchange Format) is the container JPEG pictures are usually stored in. A .jfif file is an ordinary JPEG picture that some programs save with this extension, and some apps refuse to open.',
    compression: 'Lossy (DCT)',
    transparency: 'No',
    animation: 'No',
    created: 'Eric Hamilton (C-Cube Microsystems), 1992',
    bestFor: 'Opening pictures saved with this extension',
  },
  png: {
    about: 'PNG keeps every pixel exactly as it was and supports transparency, which makes it the usual choice for screenshots, logos and graphics. Photos are much larger as PNG than as JPG.',
    compression: 'Lossless (Deflate)',
    transparency: 'Yes',
    animation: 'No',
    created: 'PNG Development Group, 1996',
    bestFor: 'Screenshots, logos and graphics',
  },
  bmp: {
    about: 'BMP is the plain bitmap format of Windows. It usually stores every pixel without compression, so files are large, but every program can read them.',
    compression: 'Usually none',
    transparency: 'Rarely',
    animation: 'No',
    created: 'Microsoft',
    bestFor: 'Simple pictures for old software',
  },
  ico: {
    about: 'ICO is the Windows icon format. One file holds the same picture in several sizes, each at most 256 × 256 pixels; browsers also use it for the small icon on a tab (the favicon).',
    compression: 'Bitmap or PNG',
    transparency: 'Yes',
    animation: 'No',
    created: 'Microsoft',
    bestFor: 'Windows icons and website favicons',
  },
  gif: {
    about: 'GIF is the classic format for short looping animations and simple graphics. A GIF picture has at most 256 colors, so photographs look grainy in it.',
    compression: 'Lossless (LZW), 256 colors',
    transparency: 'On or off',
    animation: 'Yes',
    created: 'CompuServe, 1987',
    bestFor: 'Short animations and simple graphics',
  },
  webp: {
    about: 'WebP is a format from Google for the web. It makes pictures smaller than JPG or PNG, supports transparency and animation, and is read by every current browser.',
    compression: 'Lossy or lossless',
    transparency: 'Yes',
    animation: 'Yes',
    created: 'Google, 2010',
    bestFor: 'Smaller pictures on websites',
  },
  avif: {
    about: 'AVIF is a newer picture format based on the AV1 video codec. It gives smaller files than JPG or WebP at the same quality and supports transparency, but it is slower to create and older software cannot open it.',
    compression: 'Lossy or lossless (AV1)',
    transparency: 'Yes',
    animation: 'Yes',
    created: 'Alliance for Open Media, 2019',
    bestFor: 'The smallest photos on modern websites',
  },
  heic: {
    about: 'HEIC is the format iPhones and iPads save photos in by default. It uses HEVC video compression, so files are smaller than JPG at similar quality, but many Windows programs and websites cannot open it.',
    compression: 'Lossy (HEVC)',
    transparency: 'Yes',
    animation: 'Image sequences',
    created: 'MPEG, standardized 2015',
    bestFor: 'Photos from iPhones',
  },
  heif: {
    about: 'HEIF is the container behind HEIC: it can hold pictures compressed with HEVC (the files iPhones save, usually named .heic) or other codecs. Converting gives a picture every program can open.',
    compression: 'Lossy (usually HEVC)',
    transparency: 'Yes',
    animation: 'Image sequences',
    created: 'MPEG, standardized 2015',
    bestFor: 'Photos from phones and cameras',
  },
  tif: {
    about: 'TIF is the TIFF format with a three-letter extension. TIFF keeps pictures without losing quality, can hold several pages, and is common in scanning, printing and photography.',
    compression: 'Lossless or lossy, by option',
    transparency: 'Yes',
    animation: 'Pages, not animation',
    created: 'Aldus, 1986 (now Adobe)',
    bestFor: 'Scans, print and archives',
  },
  tiff: {
    about: 'TIFF keeps pictures without losing quality, can hold several pages in one file, and is common in scanning, printing and photography. Files are large.',
    compression: 'Lossless or lossy, by option',
    transparency: 'Yes',
    animation: 'Pages, not animation',
    created: 'Aldus, 1986 (now Adobe)',
    bestFor: 'Scans, print and archives',
  },
  tga: {
    about: 'TGA (Targa) is a simple picture format from the 1980s that is still used for game textures and video work because it stores transparency without fuss.',
    compression: 'None or run-length',
    transparency: 'Yes',
    animation: 'No',
    created: 'Truevision, 1984',
    bestFor: 'Game textures and video work',
  },
  ppm: {
    about: 'PPM (Portable Pixmap) is a very simple, uncompressed color picture format from the Netpbm family. Programs that process images use it because it is easy to read and write.',
    compression: 'None',
    transparency: 'No',
    animation: 'No',
    created: 'Netpbm family (Jef Poskanzer), 1980s',
    bestFor: 'Image processing tools and tests',
  },
  psd: {
    about: 'PSD is the working file of Adobe Photoshop. It keeps layers, masks and text, so files are large; converting gives the flattened picture that every program can open.',
    compression: 'Lossless (RLE or ZIP)',
    transparency: 'Yes',
    animation: 'No',
    created: 'Adobe',
    bestFor: 'Editing in Photoshop',
  },
  psb: {
    about: 'PSB is the "large document" version of Photoshop\'s PSD. It allows pictures up to 300,000 pixels on a side (PSD stops at 30,000) and files of any size. Converting gives the flattened picture.',
    compression: 'Lossless (RLE or ZIP)',
    transparency: 'Yes',
    animation: 'No',
    created: 'Adobe',
    bestFor: 'Very large Photoshop documents',
  },
  xcf: {
    about: 'XCF is the native file of GIMP, the free image editor. It keeps layers, channels and paths; converting gives the flattened picture that other programs can open.',
    compression: 'Lossless',
    transparency: 'Yes',
    animation: 'No',
    created: 'GIMP project',
    bestFor: 'Editing in GIMP',
  },
  eps: {
    about: 'EPS (Encapsulated PostScript) is a single-page PostScript graphic that print and design programs place into other documents. It can hold vector shapes and text as well as pictures.',
    compression: 'Usually none',
    transparency: 'No',
    animation: 'No',
    created: 'Adobe, 1987',
    bestFor: 'Print and layout work',
  },
  ps: {
    about: 'PS (PostScript) is the page description language printers understand. A .ps file describes one or more pages of text and graphics, and needs an interpreter such as Ghostscript to be drawn.',
    compression: 'Usually none',
    transparency: 'No',
    animation: 'No',
    created: 'Adobe, 1982',
    bestFor: 'Sending documents to printers',
  },
  icns: {
    about: 'ICNS is the Apple icon format used for app and folder icons on macOS. One file holds the same icon in several sizes, from 16 up to 1024 pixels.',
    compression: 'PNG (older files: run-length coding)',
    transparency: 'Yes',
    animation: 'No',
    created: 'Apple',
    bestFor: 'App icons on macOS',
  },
  odg: {
    about: 'ODG is the drawing file of LibreOffice Draw and other OpenDocument programs: an open format that holds shapes, text and pictures on one or more pages.',
    compression: 'ZIP of XML files',
    transparency: 'Yes',
    animation: 'No',
    created: 'OASIS (OpenDocument standard), 2005',
    bestFor: 'Drawings and diagrams in LibreOffice',
  },
  pub: {
    about: 'PUB is the file of Microsoft Publisher, used for flyers, newsletters and brochures. Only Publisher itself opens it well; converting gives a picture or PDF anyone can open.',
    compression: 'Microsoft compound file',
    transparency: 'Yes',
    animation: 'No',
    created: 'Microsoft',
    bestFor: 'Print layouts made in Publisher',
  },
  xps: {
    about: 'XPS (XML Paper Specification) is a fixed-layout document format from Microsoft, like PDF. Windows opens it with its XPS viewer, and few other programs do.',
    compression: 'ZIP of XML files',
    transparency: 'Yes',
    animation: 'No',
    created: 'Microsoft, 2006',
    bestFor: 'Documents printed to "Microsoft XPS Document Writer"',
  },
  svg: {
    about: 'SVG is a vector picture format made of shapes and paths, so it stays sharp at any size. It opens in every browser and in design programs.',
    compression: 'Text (XML)',
    transparency: 'Yes',
    animation: 'Can be animated',
    created: 'W3C, 2001',
    bestFor: 'Logos, icons and graphics that must scale',
  },
  emf: {
    about: 'EMF (Enhanced Metafile) is a Windows vector picture format that Office programs use for graphics pasted into documents.',
    compression: 'None',
    transparency: 'Yes',
    animation: 'No',
    created: 'Microsoft',
    bestFor: 'Graphics inside Word and PowerPoint documents',
  },
  wmf: {
    about: 'WMF (Windows Metafile) is the older 16-bit Windows vector picture format, still found in Office clip art.',
    compression: 'None',
    transparency: 'Limited',
    animation: 'No',
    created: 'Microsoft, 1990',
    bestFor: 'Old Office clip art',
  },
  dxf: {
    about: 'DXF (Drawing Exchange Format) is the CAD format AutoCAD and many other drawing programs exchange. It holds lines, curves and text of a drawing.',
    compression: 'Text',
    transparency: 'No',
    animation: 'No',
    created: 'Autodesk, 1982',
    bestFor: 'Moving drawings between CAD programs',
  },
  html: {
    about: 'HTML is the language of web pages. Converting a document to HTML gives a web page with its text and layout.',
    compression: 'Text',
    transparency: 'Not applicable',
    animation: 'Not applicable',
    created: 'Tim Berners-Lee, 1991',
    bestFor: 'Showing a document on a website',
  },
  mp4: { about: 'MP4 is the video format every phone, browser and video site plays. Converting a GIF to MP4 makes it far smaller and lets players seek in it.', compression: 'H.264 video', transparency: 'No', animation: 'Video', created: 'MPEG, 2001', bestFor: 'Sharing video anywhere' },
  webm: { about: 'WebM is an open video format for the web, played by every current browser.', compression: 'VP9 video', transparency: 'No', animation: 'Video', created: 'Google, 2010', bestFor: 'Video on websites' },
  mov: { about: 'MOV is the QuickTime video container from Apple, used by Macs, iPhones and video editors.', compression: 'H.264 video', transparency: 'No', animation: 'Video', created: 'Apple, 1991', bestFor: 'Editing on a Mac' },
  mkv: { about: 'MKV (Matroska) is an open video container that holds almost any kind of video and sound.', compression: 'H.264 video', transparency: 'No', animation: 'Video', created: 'Matroska project, 2002', bestFor: 'Keeping video in one flexible file' },
  avi: { about: 'AVI is an old Windows video container, still accepted by many programs and devices.', compression: 'MPEG-4 video', transparency: 'No', animation: 'Video', created: 'Microsoft, 1992', bestFor: 'Old players and software' },
  flv: { about: 'FLV (Flash Video) was the video format of Adobe Flash. It still turns up in older software and archives.', compression: 'H.264 video', transparency: 'No', animation: 'Video', created: 'Macromedia, 2002', bestFor: 'Opening old Flash video' },
  wmv: { about: 'WMV (Windows Media Video) is Microsoft\'s video format for Windows Media Player.', compression: 'WMV2 video', transparency: 'No', animation: 'Video', created: 'Microsoft, 1999', bestFor: 'Windows Media Player' },
  mp3: { about: 'MP3 is the most widely played audio format. A GIF or WebP picture has no sound, so the MP3 made from it is silent and as long as the animation.', compression: 'Lossy (MP3)', transparency: 'Not applicable', animation: 'Not applicable', created: 'Fraunhofer, 1993', bestFor: 'Music on any device' },
  aac: { about: 'AAC is the audio format of iPhones and many streaming services. A GIF or WebP has no sound, so the AAC file is silent and as long as the animation.', compression: 'Lossy (AAC)', transparency: 'Not applicable', animation: 'Not applicable', created: 'MPEG, 1997', bestFor: 'Music on phones' },
  m4a: { about: 'M4A is audio in an MP4 file, used by Apple Music and iTunes. A GIF or WebP has no sound, so the M4A is silent and as long as the animation.', compression: 'Lossy (AAC)', transparency: 'Not applicable', animation: 'Not applicable', created: 'Apple', bestFor: 'Music in iTunes' },
  wav: { about: 'WAV is uncompressed audio from Microsoft and IBM. A GIF or WebP has no sound, so the WAV is silent and as long as the animation.', compression: 'None (PCM)', transparency: 'Not applicable', animation: 'Not applicable', created: 'Microsoft and IBM, 1991', bestFor: 'Audio editing' },
  flac: { about: 'FLAC is audio compressed without losing quality. A GIF or WebP has no sound, so the FLAC is silent and as long as the animation.', compression: 'Lossless (FLAC)', transparency: 'Not applicable', animation: 'Not applicable', created: 'Xiph.Org, 2001', bestFor: 'Keeping music at full quality' },
  aiff: { about: 'AIFF is uncompressed audio from Apple. A GIF or WebP has no sound, so the AIFF is silent and as long as the animation.', compression: 'None (PCM)', transparency: 'Not applicable', animation: 'Not applicable', created: 'Apple, 1988', bestFor: 'Audio editing on a Mac' },
  wma: { about: 'WMA (Windows Media Audio) is Microsoft\'s audio format. A GIF or WebP has no sound, so the WMA is silent and as long as the animation.', compression: 'Lossy (WMA)', transparency: 'Not applicable', animation: 'Not applicable', created: 'Microsoft, 1999', bestFor: 'Windows Media Player' },
  pdf: {
    about: 'PDF is the document format that looks the same on every device. Converting pictures to PDF puts each picture on its own page.',
    compression: 'Depends on the content',
    transparency: 'Yes',
    animation: 'No',
    created: 'Adobe, 1993',
    bestFor: 'Documents to share or print',
  },
};

function facts(id: string): Facts {
  const own = FACTS[id];
  if (own) return own;
  if (id === 'raw') {
    return {
      about: 'RAW is a generic extension several camera makers use for the data straight from the sensor. The layout differs from maker to maker, so a program has to know the camera to turn the file into a picture.',
      compression: 'None, lossless or lossy, by camera',
      transparency: 'No',
      animation: 'No',
      bestFor: 'Editing photos with the most room to adjust',
    };
  }
  if (id === 'dng') {
    return {
      about: 'DNG (Digital Negative) is Adobe\'s open RAW format. Some cameras write it directly; other RAW files can be converted to it. It holds the sensor data before it is turned into a picture.',
      compression: 'None, lossless or lossy',
      transparency: 'No',
      animation: 'No',
      created: 'Adobe, 2004',
      bestFor: 'Editing photos with the most room to adjust',
    };
  }
  const maker = RAW_MAKERS[id];
  if (maker) {
    const F = id.toUpperCase();
    return {
      about: `${F} is a RAW photo format from ${maker}: the data straight from the camera's sensor, before it is turned into a JPG. It keeps more detail to adjust, but needs a RAW converter to be opened.`,
      compression: 'None, lossless or lossy, by camera',
      transparency: 'No',
      animation: 'No',
      created: maker,
      bestFor: 'Editing photos with the most room to adjust',
    };
  }
  const label = id.toUpperCase();
  return { about: `${label} is an image format.`, compression: '—', transparency: '—', animation: '—', bestFor: '—' };
}

const label = (id: string) => inputFormat(id)?.label ?? outputFormat(id)?.label ?? id.toUpperCase();
const cap = (text: string) => text[0]!.toUpperCase() + text.slice(1);
const ext = (id: string) => getImageFormat(id)?.extensions[0] ?? getImageOutput(id)?.extension ?? `.${id}`;
const isRaw = (id: string) => getImageFormat(id)?.group === 'raw';
const isPostScript = (id: string) => id === 'eps' || id === 'ps';
const isDocument = (id: string) => ['eps', 'ps', 'xps', 'odg', 'pub'].includes(id);
const VIDEO = ['mp4', 'webm', 'mov', 'mkv', 'avi', 'flv', 'wmv'];
const AUDIO = ['mp3', 'aac', 'm4a', 'wav', 'flac', 'aiff', 'wma'];
const isVideo = (id: string) => VIDEO.includes(id);
const isMedia = (id: string) => VIDEO.includes(id) || AUDIO.includes(id);
const linksTo = (pages: ConverterPage[]): ContentLink[] => pages.map((p) => ({ label: converterTitle(p) ?? 'Home', path: converterPath(p) }));
const HUB: ConverterPage = { from: null, to: null, hub: 'image' };

/** A paragraph about a format, for the cards under the drop area. */
export function aboutImageFormat(id: string): string {
  return facts(id).about;
}

const POPULAR_INPUTS = ['heic', 'png', 'jpg', 'webp', 'tiff', 'psd', 'avif', 'gif', 'bmp', 'cr2', 'nef', 'eps'];
const POPULAR_OUTPUTS = ['jpg', 'png', 'webp', 'pdf', 'avif', 'gif', 'tiff', 'ico'];

/** The pairs the overview links first. */
export const POPULAR_IMAGE_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ['heic', 'jpg'],
  ['heic', 'png'],
  ['webp', 'png'],
  ['webp', 'jpg'],
  ['png', 'jpg'],
  ['jpg', 'png'],
  ['png', 'webp'],
  ['jpg', 'webp'],
  ['avif', 'jpg'],
  ['avif', 'png'],
  ['png', 'pdf'],
  ['jpg', 'pdf'],
  ['tiff', 'pdf'],
  ['tiff', 'jpg'],
  ['psd', 'png'],
  ['psd', 'jpg'],
  ['cr2', 'jpg'],
  ['nef', 'jpg'],
  ['arw', 'jpg'],
  ['dng', 'jpg'],
  ['gif', 'png'],
  ['png', 'ico'],
  ['eps', 'png'],
  ['bmp', 'png'],
  ['png', 'svg'],
  ['png', 'icns'],
  ['gif', 'mp4'],
  ['xps', 'pdf'],
  ['odg', 'pdf'],
  ['eps', 'svg'],
].filter(([from, to]) => !!imagePair(from!, to!)) as Array<[string, string]>;

export function imageHeroText(page: ConverterPage): { title: string; text: string } {
  const title = converterTitle(page);
  const more = LIVE_IMAGE_INPUTS.length - 6;
  if (page.hub) {
    return {
      title: 'Image Converter',
      text: `Convert pictures online, for free: HEIC, RAW, PSD, TIFF, PNG, JPG and ${more} more formats.`,
    };
  }
  return {
    title: title ?? 'Image Converter',
    text: pageHero(page, 'pictures') ?? `Convert pictures online, for free: HEIC, RAW, PSD, TIFF, PNG, JPG and ${more} more formats.`,
  };
}

/** Why a conversion has to run on the server, in a few words, for the answers about privacy. */
function serverBecause(from: string, to: string): string {
  if (isRaw(from)) return ", because a browser can't develop camera RAW files";
  if (isPostScript(from)) return to === 'svg' || to === 'emf' || to === 'wmf' ? ", because reading PostScript as a drawing needs Inkscape and Ghostscript, which don't run in a browser" : to === 'dxf' ? ", because it needs pstoedit and Ghostscript, which don't run in a browser" : ", because drawing PostScript needs Ghostscript, which doesn't run in a browser";
  if (from === 'xps') return ", because reading XPS needs MuPDF, which doesn't run in a browser";
  if (from === 'odg' || from === 'pub') return ', because opening it needs LibreOffice, which does not run in a browser';
  if (isMedia(to)) return ', because making video and audio needs ffmpeg, which is too large to run in a browser';
  return '';
}

function privacyAnswer(from: string | null, to: string | null): string {
  if (from && to && !imageInBrowser(from, to)) {
    return `This conversion runs on our server${serverBecause(from, to)}. Your file is sent over an encrypted connection, and both it and the result are deleted 72 hours after the conversion.`;
  }
  return `Pictures up to ${size(CLIENT_MAX_BYTES)} never leave your device: ConvertKitty converts them inside your browser, with ImageMagick compiled to WebAssembly. Only larger files, or formats your browser cannot handle (camera RAW, PostScript, XPS, LibreOffice and Publisher files, and video or audio), are sent to our server, over an encrypted connection, and deleted 72 hours after the conversion. The button says "Upload and convert" whenever that happens.`;
}

function sizeAnswer(from: string | null, to: string | null, limits: ContentLimits): string {
  const server = size(limits.maxFileBytes ?? 1024 * 1024 * 1024);
  const browser = size(CLIENT_MAX_BYTES);
  if (from && to && !imageInBrowser(from, to)) return `Up to ${server} per file. This conversion runs on our server, which accepts files up to that size.`;
  return `Files up to ${browser} are converted right in your browser. Larger files, up to ${server}, are converted on our server.`;
}

type Base = { title: string; heroText: string; updated: string };

function card(id: string, linked: boolean): PageContent['formats'][number] {
  return {
    id,
    label: label(id),
    description: inputFormat(id)?.description ?? outputFormat(id)?.description ?? id,
    about: aboutImageFormat(id),
    path: linked && inputFormat(id) ? converterPath({ from: id, to: null }) : null,
  } as PageContent['formats'][number];
}

function compareTable(ids: string[]): PageContent['table'] {
  const f = ids.map(facts);
  return {
    title: ids.length > 1 ? `${ids.map(label).join(' vs ')}: how they compare` : `${label(ids[0]!)} at a glance`,
    head: ['', ...ids.map(label)],
    rows: [
      ['Compression', ...f.map((x) => x.compression)],
      ['Transparency', ...f.map((x) => x.transparency)],
      ['Animation', ...f.map((x) => x.animation)],
      ['Created by', ...f.map((x) => x.created ?? '—')],
      ['Best for', ...f.map((x) => x.bestFor)],
    ],
  };
}

/** What changes in this conversion, for the "Good to know" list. Each line is a fact about the formats, not a promise about the picture. */
function pairNotes(from: string, to: string): string[] {
  const notes: string[] = [];
  const F = label(from);
  const T = label(to);
  const input = getImageFormat(from)!;
  const pair = imagePair(from, to)!;
  const target = getImageOutput(to)!;
  if ((from === 'jpg' || from === 'jpeg' || from === 'jfif') && ['jpg', 'jpeg', 'jfif'].includes(to)) notes.push('These are the same format with different extensions.');
  if (from === 'tif' && to === 'tiff') notes.push('TIF and TIFF are the same format.');
  if (['jpg'].includes(to) && getImageFormat(from) && facts(from).transparency.startsWith('Yes')) notes.push(`JPG can't be see-through, so transparent areas of the ${F} become white.`);
  if (to === 'bmp' && facts(from).transparency.startsWith('Yes')) notes.push('BMP does not keep transparency here, so transparent areas become white.');
  if (to === 'gif') notes.push('A GIF has at most 256 colors, so photographs can look grainy and files can come out larger than the original.');
  if (to === 'ico') notes.push('Icons are small: the picture is shrunk to fit 32 × 32 pixels unless you choose another size in Options (up to 256 × 256).');
  if (to === 'pdf') notes.push('Each picture becomes one page of the PDF.');
  if (to === 'eps' || to === 'ps') notes.push(`The picture is placed in the ${T} file as a bitmap; it is not turned into vector shapes.`);
  if (to === 'psd') notes.push('The Photoshop document has a single layer holding the picture.');
  if (to === 'avif' || to === 'webp' || to === 'jpg') notes.push(`Choose a quality in Options: lower numbers make a smaller ${T} with less detail.`);
  if (input.kind === 'animated' && !target.multi) notes.push(`Only the first frame of the animated ${F} is converted, because ${T} holds a single picture.`);
  if (input.kind === 'animated' && target.multi && (to === 'gif' || to === 'webp')) notes.push(`The animation is kept.`);
  if (pair.multi) notes.push(`${cap(an(F))} file can hold several pages. ${T} holds one picture, so when there is more than one page you get a ZIP with ${an(T)} for each page.`);
  if (input.kind === 'layered') notes.push(`${F} files keep layers; the layers are flattened into one picture, so they are not kept in the ${T}.`);
  if (input.kind === 'icon') notes.push(`${F} files can hold the same icon in several sizes; the largest is converted.`);
  if (isRaw(from)) notes.push(`${F} files are developed on our server with the camera's own white balance, then saved as ${T}. Expect a good-looking picture, not a replacement for your RAW editor.`);
  if (isPostScript(from) && pair.settings.includes('dpi')) notes.push(`${F} pages are drawn at 300 dpi by Ghostscript on our server; choose another resolution in Options.`);
  if (from === 'xps' && pair.settings.includes('dpi')) notes.push('XPS pages are drawn at 96 dots per inch unless you choose another resolution in Options.');
  if (from === 'heic' || from === 'heif') notes.push('Photos from an iPhone keep their orientation: pictures are turned upright as the camera recorded.');
  if (to === 'svg' && !isDocument(from)) notes.push('The picture is traced: ConvertKitty finds the outlines of its colors and draws them as shapes. That is an approximation, best for logos and drawings; photos give large files. Choose a preset in Options.');
  if (to === 'svg' && isPostScript(from)) notes.push('Only the first page is converted. Text stays text, so it needs its fonts; tick "Turn text into shapes" in Options to avoid that.');
  if ((to === 'emf' || to === 'wmf') && isPostScript(from)) notes.push(`Only the first page is converted to ${T}, as vector shapes.`);
  if (to === 'dxf') notes.push('DXF holds lines and curves, not pictures: bitmaps inside the file may be left out, and only the first page is converted.');
  if (from === 'xps' && to === 'html') notes.push('The XPS file becomes a web page with its text and layout; fonts and pictures follow what the XPS holds.');
  if (from === 'xps' && ['svg', 'pdf'].includes(to)) notes.push(`Each page of the XPS is kept as a page of the ${T}${to === 'svg' ? ' (a separate SVG for each, in a ZIP)' : ''}.`);
  if ((from === 'odg' || from === 'pub') && to !== 'pdf') notes.push(`Only the first page of the ${F} file is saved as ${an(T)}. Choose PDF to keep every page.`);
  if (from === 'odg' || from === 'pub') notes.push(`The file is opened by LibreOffice, so fonts it lacks are replaced and the page may look a little different from the original program.`);
  if (to === 'icns') notes.push('The icon file holds the picture at several sizes, up to the size of the picture (at most 512 pixels); smaller pictures give a smaller icon file.');
  if (from === 'icns') notes.push('An ICNS file holds the same icon in several sizes; the largest is converted.');
  if (isMedia(to)) notes.push(isVideo(to) ? `The animation becomes ${an(T)} video of the same length, without sound. Set a size in Options to make it smaller.` : `${cap(an(F))} picture has no sound, so the ${T} is silent: it is as long as the animation and nothing more.`);
  if (pair.settings.includes('strip')) notes.push('Tick Remove metadata in Options to leave out information stored in the picture, such as the camera and the place.');
  return notes;
}

function pairContent(from: string, to: string, limits: ContentLimits, base: Base): PageContent {
  const F = label(from);
  const T = label(to);
  const local = imageInBrowser(from, to);
  // The first lines answer what an assistant was asked (free? how big?) before the instructions, as on the document pages.
  const speed = measuredSpeed(from, to, F, T);
  const answer = `ConvertKitty converts ${F} to ${T} for free, with no sign-up and no watermark, for files up to ${size(limits.maxFileBytes ?? 1024 * 1024 * 1024)}.${speed ? ` ${speed}` : ''}`;
  const lead = `${answer} To convert ${F} to ${T}, select or drop your ${ext(from)} ${from === 'xps' ? 'document' : 'picture'} above, check that ${T} is chosen as the output, and click Convert. ${
    local
      ? `Files up to ${size(CLIENT_MAX_BYTES)} are converted right in your browser, so they never leave your device.`
      : `This conversion runs on our server, and your files are deleted 72 hours later.`
  }`;

  const faq = [
    { q: `Is converting ${F} to ${T} free?`, a: freeAnswer(limits) },
    { q: `Are my ${F} ${from === 'xps' ? 'documents' : 'pictures'} uploaded anywhere?`, a: privacyAnswer(from, to) },
    { q: `How large can the ${F} file be?`, a: sizeAnswer(from, to, limits) },
    { q: `Can I change the size or quality of the ${T}?`, a: `Yes. Click Options next to the file to set a width and height, choose a quality, remove metadata and more. Only the settings that make sense for ${F} to ${T} are shown.` },
    { q: `Can I convert several ${F} files at once?`, a: `Yes. Add as many files as you like; they are converted one after another, and each one gets its own Download button.` },
  ];
  if (speed) faq.push({ q: `How long does converting ${F} to ${T} take?`, a: speed });

  const otherOutputs = outputsFor(from).filter((id) => id !== to);
  const otherInputs = POPULAR_INPUTS.filter((id) => id !== from && imagePair(id, to)).slice(0, 10);
  return {
    ...base,
    breadcrumbs: [
      { label: 'Home', path: '/' },
      { label: 'Image converter', path: converterPath(HUB) },
      { label: `${F} Converter`, path: converterPath({ from, to: null }) },
      { label: `${F} to ${T}`, path: converterPath({ from, to }) },
    ],
    lead,
    formats: [card(from, true), card(to, true)].filter((c, i, all) => all.findIndex((x) => x.id === c.id) === i),
    steps: {
      title: `How to convert ${F} to ${T}`,
      items: [
        `Click Select File, or drop your ${ext(from)} files anywhere on this page. You can add several at once.`,
        `Check that ${T} is chosen as the output format. On this page it is picked for you.`,
        `Click Convert. When a file has to go to our server, the button says Upload and convert instead.`,
        `Click Download next to each file when it's done.`,
      ],
    },
    table: compareTable([from, to]),
    notes: pairNotes(from, to),
    faq,
    links: [
      { title: `Convert ${F} to other formats`, items: linksTo([{ from, to: null }, ...otherOutputs.map((id) => ({ from, to: id }))]) },
      { title: `Convert other pictures to ${T}`, items: linksTo([{ from: null, to }, ...otherInputs.map((id) => ({ from: id, to }))]) },
      { title: 'All image formats', items: linksTo([HUB]) },
    ],
  };
}

function fromContent(from: string, limits: ContentLimits, base: Base): PageContent {
  const F = label(from);
  const outputs = outputsFor(from);
  const local = outputs.filter((to) => imageInBrowser(from, to));
  const lead = `${aboutImageFormat(from)} ${F} files can be saved as ${outputs.map(label).join(', ')}${
    local.length ? ', and most of these conversions run right in your browser, so your pictures stay on your device' : ', on our server'
  }.`;
  return {
    ...base,
    breadcrumbs: [
      { label: 'Home', path: '/' },
      { label: 'Image converter', path: converterPath(HUB) },
      { label: `${F} Converter`, path: converterPath({ from, to: null }) },
    ],
    lead,
    formats: [card(from, false)],
    steps: {
      title: `How to convert ${an(F)} file`,
      items: [
        `Click Select File, or drop your ${ext(from)} files anywhere on this page.`,
        `Pick the format you want next to each file, for example ${label(outputs.includes('jpg') ? 'jpg' : outputs[0]!)}.`,
        `Click Convert, then Download when it's done.`,
      ],
    },
    table: compareTable([from]),
    notes: [],
    faq: [
      { q: `What is ${an(F)} file?`, a: aboutImageFormat(from) },
      { q: `How do I open ${an(F)} file?`, a: openAnswer(from) },
      { q: `Is converting ${F} files free?`, a: freeAnswer(limits) },
      { q: `Are my ${F} files uploaded anywhere?`, a: privacyAnswer(from, local.length ? null : outputs[0]!) },
    ],
    links: [
      { title: `Convert ${F} to`, items: linksTo(outputs.map((to) => ({ from, to }))) },
      { title: 'Other image converters', items: linksTo([HUB, ...POPULAR_INPUTS.filter((id) => id !== from && LIVE_IMAGE_INPUTS.some((f) => f.id === id)).slice(0, 10).map((id) => ({ from: id, to: null }))]) },
    ],
  };
}

/** How to open a file of this format, as an answer to a question people ask. */
function openAnswer(id: string): string {
  const F = label(id);
  if (isRaw(id)) return `${F} files open in photo editors such as Adobe Lightroom or Photoshop, in darktable and RawTherapee (both free), or in the maker's own software. To share the photo, convert it to JPG here.`;
  if (id === 'heic' || id === 'heif') return `Macs, iPhones and recent Windows versions (with the HEIF extension from Microsoft) open ${F} files. To share the photo with anyone, convert it to JPG here.`;
  if (id === 'psd' || id === 'psb') return `Adobe Photoshop opens ${F} files, and so do GIMP and Affinity Photo. To see the picture without them, convert it to PNG or JPG here.`;
  if (id === 'xcf') return `GIMP opens ${F} files. To see the picture without it, convert it to PNG or JPG here.`;
  if (isPostScript(id)) return `${F} files open in Ghostscript, in Adobe Illustrator and in print software, and Preview on a Mac converts them to PDF. To see the pages anywhere, convert them to PNG or PDF here.`;
  if (id === 'tif' || id === 'tiff') return `Most image viewers and editors open ${F} files, but web browsers don't. To use the picture on a website, convert it to JPG or PNG here.`;
  if (id === 'avif') return `Current versions of Chrome, Firefox and Safari open AVIF pictures. Older programs don't; convert to JPG or PNG here to use the picture anywhere.`;
  if (id === 'webp') return `Every current web browser opens WebP pictures. Some older editors and apps do not; convert to JPG or PNG here to use the picture anywhere.`;
  return `Most image viewers and editors open ${F} files. If yours does not, convert the picture to JPG or PNG here.`;
}

function toContent(to: string, limits: ContentLimits, base: Base): PageContent {
  const T = label(to);
  const inputs = imageInputsFor(to).filter((id) => id !== to);
  const famous = POPULAR_INPUTS.filter((id) => id !== to && inputs.includes(id)).slice(0, 4);
  const lead = `${famous.map(label).join(', ')} and ${inputs.length - famous.length} other image formats can be converted to ${T}: drop your pictures above, and ${T} is already chosen as the output. Most conversions run right in your browser, so your pictures stay on your device.`;
  return {
    ...base,
    breadcrumbs: [
      { label: 'Home', path: '/' },
      { label: 'Image converter', path: converterPath(HUB) },
      { label: `Convert to ${T}`, path: converterPath({ from: null, to }) },
    ],
    lead,
    formats: [card(to, false)],
    steps: {
      title: `How to convert pictures to ${T}`,
      items: [
        `Click Select File, or drop your pictures anywhere on this page. Any of the ${inputs.length} supported formats works.`,
        `${T} is already chosen as the output on this page.`,
        `Click Convert, then Download when it's done.`,
      ],
    },
    table: compareTable([to]),
    notes: [],
    faq: [
      { q: `Why convert to ${T}?`, a: `${aboutImageFormat(to)} Best for: ${facts(to).bestFor}.` },
      { q: `Which pictures can be converted to ${T}?`, a: `${inputs.map(label).join(', ')}.` },
      { q: `Is converting to ${T} free?`, a: freeAnswer(limits) },
      { q: 'Are my pictures uploaded anywhere?', a: privacyAnswer(null, null) },
    ],
    links: [
      { title: `Convert to ${T} from`, items: linksTo(inputs.map((from) => ({ from, to }))) },
      ...(documentInputsFor(to).length ? [{ title: `Convert documents to ${T}`, items: linksTo(documentInputsFor(to).map((from) => ({ from, to }))) }] : []),
      { title: 'All image formats', items: linksTo([HUB]) },
    ],
  };
}

function hubContent(limits: ContentLimits, base: Base): PageContent {
  const groups = (Object.keys(IMAGE_GROUP_LABELS) as ImageGroup[])
    .map((group) => ({
      title: `${IMAGE_GROUP_LABELS[group]}: convert from`,
      items: linksTo(LIVE_IMAGE_INPUTS.filter((fmt) => fmt.group === group).map((fmt) => ({ from: fmt.id, to: null }))),
    }))
    .filter((g) => g.items.length);
  return {
    ...base,
    breadcrumbs: [
      { label: 'Home', path: '/' },
      { label: 'Image converter', path: converterPath(HUB) },
    ],
    lead: `ConvertKitty is a free online image converter. It reads ${LIVE_IMAGE_INPUTS.length} picture formats, including HEIC from iPhones, camera RAW files, Photoshop PSD, TIFF, WebP, AVIF, PNG and JPG, and saves them as ${PICTURE_OUTPUT_IDS.map(label).join(', ')}. Most conversions run in your browser, so your pictures stay on your device.`,
    formats: [],
    steps: {
      title: 'How to convert a picture',
      items: [
        'Click Select File, or drop your pictures anywhere on this page.',
        'Pick the format you want next to each file: JPG, PNG, WebP, PDF or another.',
        'Click Convert, then Download when it is done.',
      ],
    },
    table: null,
    notes: [],
    faq: [
      { q: 'Which image formats can I convert?', a: `${LIVE_IMAGE_INPUTS.map((f) => f.label).join(', ')}. They can be saved as ${PICTURE_OUTPUT_IDS.map(label).join(', ')}.` },
      { q: 'Are my pictures uploaded anywhere?', a: privacyAnswer(null, null) },
      { q: 'Is converting pictures free?', a: freeAnswer(limits) },
      { q: 'How large can my pictures be?', a: sizeAnswer(null, null, limits) },
      { q: 'Can I change the size or quality?', a: 'Yes. Click Options next to a file to set a width and height, choose a quality for JPG, WebP and AVIF, remove metadata and more.' },
      { q: 'Does it work on my phone?', a: 'Yes. ConvertKitty runs in any modern web browser, on a computer or a phone, with nothing to install.' },
    ],
    links: [
      { title: 'Popular conversions', items: linksTo(POPULAR_IMAGE_PAIRS.map(([from, to]) => ({ from, to }))) },
      ...groups,
      { title: 'Convert pictures to', items: linksTo(PICTURE_OUTPUT_IDS.map((to) => ({ from: null, to }))) },
      { title: 'Archive converter', items: [{ label: 'ZIP, RAR, 7Z and other archives', path: '/archive-converter' }] },
    ],
  };
}

/** Everything below the drop area for one image page. */
export function imagePageContent(page: ConverterPage, limits: ContentLimits = {}): PageContent {
  const { from, to } = page;
  const hero = imageHeroText(page);
  const base = { title: hero.title, heroText: hero.text, updated: CONTENT_UPDATED };
  if (page.hub) return hubContent(limits, base);
  if (from && to) return pairContent(from, to, limits, base);
  if (from) return fromContent(from, limits, base);
  return toContent(to!, limits, base);
}
