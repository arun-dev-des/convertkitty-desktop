import { enginePlan } from './browser-engines.ts';
import { CAPABILITIES, CLIENT_CAPABILITY } from './capabilities.ts';
import { clientMaxBytes, documentInBrowser, imageInBrowser, inputFormat, inputsFor, mediaInBrowser, outputFormat, outputsFor } from './catalog.ts';
import type { ContentSection, PageContent } from './content.ts';
import { getDocumentFormat } from './documents.ts';
import { FORMATS, OUTPUT_FORMAT_IDS, getFormat } from './formats.ts';
import type { ConverterPage } from './pages.ts';
import { viewerPageOf } from './viewers.ts';

/**
 * The site without a server (STATIC_SITE=1, CK-112): which pages still convert, and the pages' words with everything about the server taken out.
 * What needed the server is gone until there is a desktop app, and those pages say so.
 */
let serverless = false;
/** Turned on once, before any page is drawn: by the static build's app and by scripts/build-static.ts. */
export const setServerless = (on: boolean) => void (serverless = on);
export const isServerless = () => serverless;

/** What a page says when its conversion went with the server (the owner's words, 2026-12-26), until the desktop app is out. */
export const DISCONTINUED = 'Service discontinued due to server cost. Desktop app coming soon.';
let appOut = false;
/** Turned on with setServerless when the site is built with DESKTOP_URL: the banner shows, and pages stop saying "coming soon". */
export const setAppOut = (on: boolean) => void (appOut = on);
export const isAppOut = () => appOut;
/** The same once the app is out: a page names the app only where the app does what the page is about. */
export const discontinued = (page: ConverterPage): string =>
  !appOut ? DISCONTINUED : pageInApp(page) ? 'This conversion is in the ConvertKitty desktop app.' : 'Service discontinued due to server cost.';

const label = (id: string) => inputFormat(id)?.label ?? outputFormat(id)?.label ?? id.toUpperCase();

/** Whether the static site converts the pair, on a browser that has what its engines need. */
export function pairInBrowser(from: string, to: string): boolean {
  if (getFormat(from)) return CLIENT_CAPABILITY.read.includes(from) && CLIENT_CAPABILITY.write.includes(to);
  return imageInBrowser(from, to) || documentInBrowser(from, to) || !!enginePlan(from, to);
}

/** The same inside a sentence. */
const gone = (page: ConverterPage) => discontinued(page).replace(/^[ST]/, (c) => c.toLowerCase());

/** What a format still becomes on the static site. */
export const browserOutputs = (from: string): string[] => (getFormat(from) ? OUTPUT_FORMAT_IDS.filter((to) => to !== from) : outputsFor(from)).filter((to) => pairInBrowser(from, to));

/** Whether a page still does what it says: a page about one format does when any of its conversions works. */
export function pageInBrowser({ from, to, view, extract }: ConverterPage): boolean {
  if (view) return !from || viewerPageOf(from)?.where !== 'server' || pairInBrowser(from, 'png');
  if (extract) return !from || CLIENT_CAPABILITY.read.includes(from);
  if (from && to) return pairInBrowser(from, to);
  if (from) return browserOutputs(from).length > 0;
  if (to) return [...FORMATS.map((f) => f.id), ...inputsFor(to)].some((id) => id !== to && pairInBrowser(id, to));
  return true;
}

/** What the desktop app leaves out: archives 7-Zip can't read, Flash films, and making RAR files, which needs a paid licence. Its own list is apps/desktop/src/catalog.ts. */
const appReads = (from: string): boolean => {
  if (getFormat(from)) return from === 'ace' || CAPABILITIES.engines.sevenzip.read.includes(from);
  const group = getDocumentFormat(from)?.group;
  return group === 'video' || group === 'audio' ? mediaInBrowser(from, 'mp3') || mediaInBrowser(from, 'wav') : true;
};
const appMakes = (to: string): boolean => (getFormat(to) ? CAPABILITIES.engines.sevenzip.write.includes(to) : true);

/** Whether the desktop app does what a page is about, so that its banner never sells what the app can't do. */
export function pageInApp({ from, to }: ConverterPage): boolean {
  if (from && !appReads(from)) return false;
  if (to && !appMakes(to)) return false;
  return !from || !to || !!getFormat(from) || outputsFor(from).includes(to);
}

/** What a page that needs the desktop app is about: "PAGES to PDF", "Making RAR files". */
export function desktopSubject({ from, to, view, extract }: ConverterPage): string {
  if (from && to) return `${label(from)} to ${label(to)}`;
  if (from) return view ? `Viewing ${label(from)} files` : extract ? `Extracting ${label(from)} files` : `Converting ${label(from)} files`;
  return `Making ${label(to ?? '')} files`;
}

export interface DesktopPitch {
  /** The page's conversion is only in the app: the offer is the page. */
  only: boolean;
  title: string;
  text: string;
}
/** What the desktop app's offer says on a page (DesktopOffer.tsx). It promises a conversion only where the app does it. */
export function desktopPitch(page: ConverterPage): DesktopPitch {
  const { from, to, view, extract } = page;
  const inApp = pageInApp(page);
  if (!pageInBrowser(page) && inApp) {
    const title = from && to ? `Convert ${label(from)} to ${label(to)}` : from ? (view ? `Turn ${label(from)} photos into JPG` : `${extract ? 'Open' : 'Convert'} ${label(from)} files`) : `Make ${label(to ?? '')} files`;
    return { only: true, title: `${title} on your computer`, text: 'This one doesn’t run in a browser. The free ConvertKitty app does it, one file or a whole folder at a time.' };
  }
  return { only: false, title: from && to && inApp && from !== to ? `A whole folder of ${label(from)} files?` : 'A whole folder to convert?', text: 'The free ConvertKitty app does it in one go, and saves the results next to your files.' };
}

const ABOUT_SERVER = /\bservers?\b|72 hours|encrypted connection|when a file (has to go|needs)|\buploads? and (convert|extract|open)|\bthe upload\b|uploading (the|it|comes)|fair-use|up to 1 GB (each )?are accepted/i;
/** The sentences that are still true without a server. */
export function withoutServer(text: string): string {
  const kept = text
    .replace(/ \(or Upload and convert, when a file needs our server\)|, or Upload and convert, when a file needs our server/g, '')
    .replace(/Upload and (convert|extract)/g, (_m, verb: string) => verb[0]!.toUpperCase() + verb.slice(1))
    .split(/(?<=[.!?](?:\*\*)?)\s+(?=[A-Z0-9*[“"(])/)
    .filter((s) => !ABOUT_SERVER.test(s));
  return kept.join(' ');
}

const sectionWithoutServer = (s: ContentSection): ContentSection | null => {
  const paragraphs = s.paragraphs?.map(withoutServer).filter(Boolean);
  const items = s.list?.items.map(withoutServer).filter(Boolean);
  const table = s.table && !s.table.head.some((h) => ABOUT_SERVER.test(h)) ? { ...s.table, rows: s.table.rows.filter((r) => !r.some((c) => ABOUT_SERVER.test(c))) } : undefined;
  const tip = s.tip && withoutServer(s.tip);
  const out: ContentSection = {
    id: s.id,
    title: s.title,
    ...(paragraphs?.length ? { paragraphs } : {}),
    ...(items?.length ? { list: { ...s.list, items } } : {}),
    ...(table?.rows.length ? { table } : {}),
    ...(tip ? { tip } : {}),
    ...(s.figure ? { figure: { ...s.figure, caption: withoutServer(s.figure.caption) } } : {}),
  };
  return Object.keys(out).length > 2 ? out : null;
};

const PRIVATE = 'No. Everything runs inside your browser, so your files never leave your device. We never receive them, nor their names.';

/** What the site stands for (owner, 2026-12-26): said on every page that converts. */
export const LOCAL = 'Your files never leave your device.';
const SAYS_LOCAL = /never leaves? (your|this) (device|computer)|(nothing|never|not) (is |are )?uploaded/i;
/** The sentence that says so, added unless the text already does. */
const andLocal = (text: string) => (SAYS_LOCAL.test(text) ? text : `${text} ${LOCAL}`.trim());

/** The questions of the home page that only a site without uploads can answer this way. */
const LOCAL_FAQ = [
  {
    q: 'How can I check that nothing is uploaded?',
    a: 'Open your browser’s developer tools (F12 on most computers), choose the Network tab and convert a file. You will see the page fetch its converter, and nothing that carries your file.',
  },
  {
    q: 'What does ConvertKitty record?',
    a: 'Only visits: which page was opened, which site led there, the country and city, and the kind of device and browser. Never a file, its name or anything in it. The privacy policy has the details.',
  },
];

/** The hero's sentence on the static site. */
export function serverlessHero(page: ConverterPage, text: string): string {
  if (page.home) return `${LOCAL} ConvertKitty turns pictures, documents, spreadsheets, e-books, audio, video, fonts and archives into the format you need, right in your browser. Free, with no sign-up and no watermark.`;
  if (pageInBrowser(page)) return andLocal(withoutServer(text) || 'It runs right in your browser, for free, with nothing to install.');
  return discontinued(page);
}

/** A page's words on the static site. */
export function serverlessContent(page: ConverterPage, c: PageContent): PageContent {
  const works = pageInBrowser(page);
  const subject = desktopSubject(page);
  const { from, to } = page;
  const size = `${Math.round((from && to ? clientMaxBytes(from, to) : clientMaxBytes('zip', '7z')) / 1024 / 1024).toLocaleString('en-US')} MB`;
  // The server took files up to 1 GB; Word is something the site makes PDFs of, not the other way round.
  const trueHere = (text: string) => text.replace(/,? for files up to 1 GB/g, from && to ? `, for files up to ${size}` : '').replace(/PDF to Word/g, 'Word to PDF').replace(', ODS and Numbers', ' and ODS');
  const faq = c.faq.flatMap(({ q, a }) => {
    if (/uploaded|files kept|photos kept|safe to/i.test(q) && ABOUT_SERVER.test(a)) return works ? { q, a: PRIVATE } : [];
    if (/^how (large|big)|size limit/i.test(q)) return works ? { q, a: `Up to ${size} per file. Your own device does the work, so a very large file can take a while, or need more memory than a phone has.` } : [];
    if (!works) return [];
    const answer = withoutServer(a);
    return answer ? { q, a: trueHere(answer) } : [];
  });
  if (page.home) faq.splice(faq.findIndex((f) => f.a === PRIVATE) + 1, 0, ...LOCAL_FAQ);
  const lead = trueHere(withoutServer(c.lead));
  const others = !works && from && !page.view && !page.extract ? browserOutputs(from) : [];
  return {
    ...c,
    heroText: serverlessHero(page, c.heroText),
    lead: !works
      ? `${subject}: ${gone(page)}${others.length ? ` ${label(from!)} files still convert to ${others.map(label).join(', ')}, for free.` : ''}`
      : from && to && !/browser/i.test(lead)
        ? `${lead} It runs in your browser, so your file never leaves your device.`.trim()
        : lead || 'It runs in your browser, so your files never leave your device.',
    steps: works && c.steps ? { ...c.steps, items: c.steps.items.map(withoutServer).filter(Boolean) } : null,
    table: c.table && { ...c.table, rows: c.table.rows.filter((r) => !r.some((x) => ABOUT_SERVER.test(x))) },
    notes: works ? c.notes.map(withoutServer).filter(Boolean) : [],
    faq,
    // A guide's steps would send people to a converter that is gone: only its parts about other ways stay.
    ...(c.sections ? { sections: c.sections.map(sectionWithoutServer).filter((s): s is ContentSection => s !== null && (works || !/ConvertKitty|this page|Drop the/.test(JSON.stringify(s)))) } : {}),
  };
}

/** A page's title and description for search results, on the static site. */
export function serverlessMeta(page: ConverterPage, meta: { title: string; description: string }): { title: string; description: string } {
  if (!pageInBrowser(page)) {
    const subject = desktopSubject(page);
    return { title: page.useCase === undefined ? `${subject} | ConvertKitty` : meta.title, description: `${subject}: ${gone(page)} Other conversions run free in your browser.` };
  }
  if (page.home) return { title: 'Private File Converter: Free, No Uploads | ConvertKitty', description: `Convert files without uploading them: images, documents, e-books, audio, video and archives, right in your browser. ${LOCAL} Free, no sign-up.` };
  if (page.useCase !== undefined) return { title: meta.title, description: withoutServer(meta.description) || LOCAL };
  const title = meta.title.replace(/\(Free, Online\)|Online \(Free\)/, '(Free, No Upload)').replace('Free Online', 'Free, No Upload').replace(/ Files Online \|/, ' Files, No Upload |');
  // The old promise, worded several ways, makes room for the plain one; a description that would grow past what results show keeps its own words.
  const about = withoutServer(meta.description)
    .split(/(?<=[.!?])\s+(?=[A-Z])/)
    .filter((s) => !/(stay|stays) on your device/i.test(s))
    .join(' ');
  if (!about && page.view && page.from) return { title, description: `Open ${label(page.from)} files right in your browser, for free: see them at once, then rotate, crop, resize or save them. ${LOCAL}` };
  const description = [andLocal(about), `${about} No upload.`.trim(), withoutServer(meta.description)].find((d) => d && d.length <= 160) ?? LOCAL;
  return { title: title.length <= 60 ? title : meta.title, description };
}
