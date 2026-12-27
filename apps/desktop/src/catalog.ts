/** Which files the app takes, and what each can become. Used by the window and the main process. */
import { AUDIO, BROWSER_IMAGE_READ, CAPABILITIES, DOCUMENT_PAIRS, IMAGE_PAIRS, VIDEO, detectInput, documentPair, getDocumentFormat, getImageFormat, imageInBrowser, imagePair, mediaInBrowser } from '@converter/shared';
import type { Kind } from './types.ts';

/** ".ogg" is listed with video on the website; on people's disks it is nearly always sound. */
const SOUND = new Set(['ogg']);
/** What 7-Zip reads, and ACE, which a small Python program reads. */
const ARCHIVES: readonly string[] = [...CAPABILITIES.engines.sevenzip.read, 'ace'];

const KIND_OF_GROUP: Record<string, Kind> = { word: 'document', text: 'document', other: 'document', pdf: 'pdf', spreadsheet: 'sheet', presentation: 'slides', ebook: 'ebook', vector: 'design', font: 'font' };

export function identify(name: string): { from: string; kind: Kind } | null {
  const fmt = detectInput(name);
  if (!fmt) return null;
  const { id: from } = fmt;
  if (fmt.category === 'archive') return ARCHIVES.includes(from) ? { from, kind: 'archive' } : null;
  if (fmt.category === 'image') return { from, kind: getImageFormat(from)?.group !== 'page' ? 'picture' : from === 'xps' ? 'pdf' : 'design' };
  const group = getDocumentFormat(from)?.group ?? '';
  if (group === 'video' || group === 'audio') return mediaInBrowser(from, 'mp3') || mediaInBrowser(from, 'wav') ? { from, kind: SOUND.has(from) || group === 'audio' ? 'audio' : 'video' } : null;
  const kind = KIND_OF_GROUP[group];
  return kind ? { from, kind } : null;
}

export interface Choice {
  id: string;
  label: string;
  hint: string;
}
export interface ChoiceGroup {
  title: string;
  choices: Choice[];
}

const LABEL: Record<string, string> = { webm: 'WebM', webp: 'WebP', folder: 'Folder', md: 'Markdown', txt: 'Text', oeb: 'OEB folder', tex: 'LaTeX' };
const c = (id: string, hint: string): Choice => ({ id, label: LABEL[id] ?? id.toUpperCase(), hint });
const SOUND_CHOICES = [
  c('mp3', 'Plays everywhere'),
  c('m4a', 'Good on Apple devices'),
  c('wav', 'Every sample kept, large'),
  c('flac', 'Every sample kept, smaller'),
  c('aac', 'Plain AAC sound'),
  c('aiff', 'For music programs on a Mac'),
  c('wma', 'For old Windows players'),
];
const PAGE_PICTURES = [c('jpg', 'A picture of each page'), c('png', 'Sharp pictures of the pages')];
const BOOKS = [c('epub', 'Apple Books and most readers'), c('azw3', 'Kindle'), c('mobi', 'Old Kindles')];
const OLD_BOOKS = [c('lrf', 'Old Sony readers'), c('pdb', 'Palm'), c('oeb', 'The book’s files')];
const WORD = [c('docx', 'Word'), c('doc', 'Old Word'), c('odt', 'OpenOffice, LibreOffice'), c('rtf', 'Opens in nearly every editor')];
const PLAIN = [c('txt', 'Words only'), c('html', 'Web page'), c('md', 'Words with simple marks')];

export const CHOICES: Record<Kind, ChoiceGroup[]> = {
  video: [
    { title: 'Video', choices: [c('mp4', 'Plays everywhere'), c('mov', 'For iMovie and Final Cut'), c('mkv', 'Keeps most kinds of video'), c('webm', 'For websites, slower to make'), c('avi', 'For old players'), c('wmv', 'For old Windows players'), c('flv', 'For old websites')] },
    { title: 'Sound only', choices: SOUND_CHOICES },
    { title: 'Animation, first 30 seconds', choices: [c('gif', 'For chats and pages'), c('webp', 'Smaller than GIF')] },
  ],
  audio: [{ title: 'Sound', choices: SOUND_CHOICES }],
  picture: [
    { title: 'Everyday', choices: [c('jpg', 'Opens everywhere'), c('png', 'Sharp, keeps see-through parts'), c('webp', 'Small, for websites'), c('avif', 'Smallest, for new browsers'), c('pdf', 'One document for each picture')] },
    { title: 'Print and design', choices: [c('tiff', 'For printing'), c('psd', 'For Photoshop'), c('svg', 'Traced into shapes'), c('eps', 'For print shops'), c('ps', 'PostScript')] },
    { title: 'Icons and others', choices: [c('ico', 'Windows icon'), c('icns', 'Mac icon'), c('gif', 'Few colours, animations'), c('bmp', 'Plain, large')] },
    { title: 'Film of an animation', choices: [c('mp4', 'Animated GIF and WebP only'), c('mov', 'Animated GIF and WebP only'), c('webm', 'Animated GIF and WebP only')] },
  ],
  design: [
    { title: 'Keeps its shapes', choices: [c('pdf', 'Opens everywhere, prints well'), c('svg', 'For websites and editors'), c('eps', 'For print shops'), c('ps', 'PostScript'), c('dxf', 'For CAD and cutting machines'), c('emf', 'For Word and PowerPoint'), c('wmf', 'For old Office versions')] },
    { title: 'Picture', choices: [c('png', 'Sharp, keeps see-through parts'), c('jpg', 'Opens everywhere'), c('webp', 'Small, for websites'), c('avif', 'Smallest, for new browsers'), c('tiff', 'For printing'), c('psd', 'For Photoshop'), c('gif', 'Few colours'), c('bmp', 'Plain, large'), c('ico', 'Windows icon')] },
    { title: 'Font, from an SVG font', choices: [c('ttf', 'TrueType'), c('otf', 'OpenType'), c('woff', 'For websites'), c('woff2', 'For websites, smaller'), c('eot', 'For old Internet Explorer')] },
  ],
  pdf: [
    { title: 'To edit', choices: [c('docx', 'Word'), c('xlsx', 'Excel, the tables'), c('pptx', 'PowerPoint, pages as pictures'), c('rtf', 'Opens in nearly every editor'), c('doc', 'Old Word'), c('xls', 'Old Excel'), c('ppt', 'Old PowerPoint')] },
    { title: 'Pictures of the pages', choices: [...PAGE_PICTURES, c('webp', 'Small, for websites'), c('avif', 'Smallest'), c('tiff', 'For printing'), c('gif', 'Few colours'), c('bmp', 'Plain, large'), c('psd', 'For Photoshop'), c('ico', 'Windows icon')] },
    { title: 'Words', choices: PLAIN },
    { title: 'E-book', choices: [...BOOKS, ...OLD_BOOKS] },
    { title: 'Drawing', choices: [c('svg', 'Shapes, a file for each page'), c('eps', 'For print shops'), c('ps', 'PostScript'), c('dxf', 'For CAD, first page'), c('emf', 'For Office, first page'), c('wmf', 'For old Office, first page')] },
    { title: 'Document', choices: [c('pdf', 'From DjVu and XPS')] },
  ],
  document: [
    { title: 'Document', choices: [c('pdf', 'Looks the same everywhere'), ...WORD] },
    { title: 'Words', choices: [...PLAIN, c('rst', 'reStructuredText'), c('tex', 'For scientific papers')] },
    { title: 'E-book', choices: [...BOOKS, ...OLD_BOOKS] },
    { title: 'Pages', choices: [...PAGE_PICTURES, c('xps', 'Windows’ own kind of PDF')] },
  ],
  sheet: [
    { title: 'Spreadsheet', choices: [c('xlsx', 'Excel'), c('csv', 'Plain values, a file for each sheet'), c('ods', 'OpenOffice, LibreOffice'), c('xls', 'Old Excel')] },
    { title: 'To read and print', choices: [c('pdf', 'Looks the same everywhere'), c('html', 'Web page'), ...PAGE_PICTURES, c('xps', 'Windows’ own kind of PDF')] },
  ],
  slides: [
    { title: 'Presentation', choices: [c('pdf', 'Looks the same everywhere'), c('pptx', 'PowerPoint'), c('ppt', 'Old PowerPoint'), c('odp', 'OpenOffice, LibreOffice')] },
    { title: 'Pictures of the slides', choices: PAGE_PICTURES },
    { title: 'Others', choices: [...PLAIN, c('eps', 'For print shops'), c('emf', 'For Office, first slide'), c('xps', 'Windows’ own kind of PDF')] },
  ],
  ebook: [
    { title: 'E-book', choices: BOOKS },
    { title: 'Document', choices: [c('pdf', 'Looks the same everywhere'), c('txt', 'Words only'), c('rtf', 'Opens in nearly every editor')] },
    { title: 'Others', choices: OLD_BOOKS },
  ],
  font: [{ title: 'Font', choices: [c('ttf', 'Installs everywhere'), c('otf', 'For design programs'), c('woff2', 'For websites, smallest'), c('woff', 'For websites'), c('eot', 'For old Internet Explorer'), c('svg', 'Letters as shapes')] }],
  archive: [
    { title: 'Unpack', choices: [c('folder', 'An ordinary folder with the files')] },
    { title: 'Archive', choices: [c('zip', 'Opens everywhere'), c('7z', 'Smallest'), c('tar', 'One file, not compressed'), c('tar.gz', 'For Linux and servers'), c('tar.bz2', 'Smaller, slower'), c('tar.xz', 'Smallest TAR, slowest')] },
  ],
};

export const KIND_LABEL: Record<Kind, [one: string, many: string]> = {
  video: ['video', 'Videos'],
  audio: ['sound file', 'Sound'],
  picture: ['picture', 'Pictures'],
  design: ['drawing', 'Design files'],
  pdf: ['PDF', 'PDFs'],
  document: ['document', 'Documents'],
  sheet: ['spreadsheet', 'Spreadsheets'],
  slides: ['presentation', 'Presentations'],
  ebook: ['e-book', 'E-books'],
  font: ['font', 'Fonts'],
  archive: ['archive', 'Archives'],
};
export const KINDS = Object.keys(KIND_LABEL) as readonly Kind[];

export const choiceLabel = (id: string): string => LABEL[id] ?? id.toUpperCase();

const SAME: Record<string, string> = { jpeg: 'jpg', jfif: 'jpg', tif: 'tiff', heif: 'heic', aif: 'aiff', aifc: 'aiff', tgz: 'tar.gz', tbz: 'tar.bz2', tbz2: 'tar.bz2', 'tar.bz': 'tar.bz2', m4v: 'mp4' };
/** Whether a file already is what it would be turned into. */
export const alreadyIs = (from: string, to: string) => (SAME[from] ?? from) === to;

/** Whether the app's own picture engine does it; every other picture goes through the programs (camera RAW, layers of GIMP). */
export const pictureInside = (from: string, to: string) => BROWSER_IMAGE_READ.includes(from) && !!imagePair(from, to) && imageInBrowser(from, to);

/** Whether the app can do it. */
export function canConvert(kind: Kind, from: string, to: string): boolean {
  if (alreadyIs(from, to)) return false;
  if (kind === 'archive') return to === 'folder' || CAPABILITIES.engines.sevenzip.write.includes(to);
  if (kind === 'video' || kind === 'audio') return to in AUDIO || (kind === 'video' && to in VIDEO);
  return !!imagePair(from, to) || !!documentPair(from, to);
}
/** Every pair of the kinds that go through the programs, for the tests. */
export const studioPairs = (): Array<{ from: string; to: string; kind: Kind }> =>
  [...DOCUMENT_PAIRS, ...IMAGE_PAIRS].flatMap(({ from, to }) => {
    const kind = identify(`x.${from}`)?.kind;
    return kind && kind !== 'video' && kind !== 'audio' && canConvert(kind, from, to) && !(kind === 'picture' && pictureInside(from, to)) ? [{ from, to, kind }] : [];
  });

/** What a group is turned into when nobody has chosen: the everyday format, or the next one when the files already are that. */
const USUAL: Record<Kind, string[]> = {
  video: ['mp4', 'mp3'], audio: ['mp3', 'wav'], picture: ['jpg', 'png'], design: ['pdf', 'png'], pdf: ['docx', 'pdf'], document: ['pdf', 'docx'], sheet: ['xlsx', 'pdf'], slides: ['pdf', 'pptx'],
  ebook: ['epub', 'pdf'], font: ['ttf', 'woff2'], archive: ['zip', 'folder'],
};
export function suggest(kind: Kind, froms: string[], last?: string): string {
  // One file it helps is enough: among ten MP4 files and a DAT, MP4 is still what is meant, and the ten are left as they are.
  const helps = (to: string) => froms.some((from) => canConvert(kind, from, to));
  return [...(last ? [last] : []), ...USUAL[kind]].find(helps) ?? CHOICES[kind].flatMap((g) => g.choices).find((x) => helps(x.id))?.id ?? USUAL[kind][0]!;
}
