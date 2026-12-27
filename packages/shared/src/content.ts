import { CLIENT_CAPABILITY } from './capabilities.ts';
import { LIVE_DOCUMENT_HUBS, LIVE_DOCUMENT_INPUTS, LIVE_IMAGE_INPUTS, documentInputsOfHub } from './catalog.ts';
import { FORMATS, OUTPUT_FORMAT_IDS, RAR_OUTPUT, getFormat } from './formats.ts';
import { ARCHIVE_HUB, converterPath, converterTitle, siteCounts, thousands, type ConverterPage } from './pages.ts';
import { isServerless, serverlessContent, serverlessHero } from './serverless.ts';
import { HUB_EXAMPLES, HUB_LABELS } from './documents.ts';
import { FREE_PLAN } from './plan.ts';
import { CLIENT_MAX_BYTES } from './route.ts';
import { formatBytes } from './safety.ts';
import { POPULAR_DOCUMENT_PAIRS, documentHeroText, documentPageContent, isDocumentPage } from './content-documents.ts';
import { pageHero } from './content-hero.ts';
import { viewHeroText, viewPageContent, viewerLinkFor } from './content-view.ts';
import { useCaseHeroText, useCaseLinksFor, useCasePageContent } from './use-cases.ts';
import { POPULAR_IMAGE_PAIRS, imageHeroText, imagePageContent, isImagePage } from './content-images.ts';

/**
 * The words on each converter page below the drop area: what the formats are, how they compare, how to convert, answers
 * to common questions, and links to related converters. The server puts the same HTML into the page it sends (so search
 * engines and AI assistants that don't run JavaScript read it), and the page shows it once it has started.
 */

/** When the page text was last reviewed (2026-11-21: answer-first leads on every pair and format page, CK-9); shown on every page and given to search engines as the sitemap's lastmod. */
export const CONTENT_UPDATED = '2026-11-21';
/** When the home page became about every converter, and the archive converter moved to its own page. */
export const HOME_UPDATED = '2026-11-02';

/** Facts about a format, for the comparison table. Every claim here should be checkable; leave a field out rather than guess. */
interface FormatFacts {
  /** One or two sentences: what the format is and where it is used. */
  about: string;
  compression: string;
  encryption: string;
  /** Who made it, and when. */
  created?: string;
  bestFor: string;
}

const STREAMS: Record<string, FormatFacts> = {
  gz: {
    about: 'GZ is a single file compressed with gzip. It holds exactly one file, which is why folders are usually put into a TAR first.',
    compression: 'Deflate',
    encryption: 'None',
    created: 'Jean-loup Gailly and Mark Adler, 1992',
    bestFor: 'Compressing one file, logs and web content',
  },
  bz: {
    about: 'BZ is a single file compressed with bzip, the short-lived predecessor of bzip2. Few programs still create it.',
    compression: 'Burrows–Wheeler with arithmetic coding',
    encryption: 'None',
    created: 'Julian Seward, 1996',
    bestFor: 'Opening old files',
  },
  bz2: {
    about: 'BZ2 is a single file compressed with bzip2: slower than gzip, but usually smaller.',
    compression: 'Burrows–Wheeler (bzip2)',
    encryption: 'None',
    created: 'Julian Seward, 1996',
    bestFor: 'Smaller single files than gzip',
  },
  xz: {
    about: 'XZ is a single file compressed with LZMA2. It gives some of the smallest files of the common formats and is standard on Linux.',
    compression: 'LZMA2',
    encryption: 'None',
    created: 'XZ Utils (Lasse Collin), 2009',
    bestFor: 'The smallest single files on Linux',
  },
  lz: {
    about: 'LZ is a single file compressed with lzip, an LZMA format designed for long-term archiving with integrity checks.',
    compression: 'LZMA',
    encryption: 'None',
    created: 'Antonio Diaz Diaz, 2008',
    bestFor: 'Long-term archiving of single files',
  },
  lzma: {
    about: 'LZMA is a single file compressed with the original LZMA "alone" format from the 7-Zip project, since replaced by XZ.',
    compression: 'LZMA',
    encryption: 'None',
    bestFor: 'Opening older LZMA files',
  },
  lzo: {
    about: 'LZO is a single file compressed with lzop, which trades compression for speed: it is very fast, but files stay larger.',
    compression: 'LZO',
    encryption: 'None',
    bestFor: 'Very fast compression',
  },
  rz: {
    about: 'RZ is a single file compressed with rzip, which finds repeats far apart in large files before compressing with bzip2.',
    compression: 'Long-range matching plus bzip2',
    encryption: 'None',
    created: 'Andrew Tridgell, 1998',
    bestFor: 'Very large files with repeated data',
  },
  z: {
    about: 'Z is a single file compressed with the classic Unix compress program. It has mostly been replaced by gzip.',
    compression: 'LZW',
    encryption: 'None',
    created: 'Unix compress, 1984',
    bestFor: 'Opening old Unix files',
  },
};

const CONTAINERS: Record<string, FormatFacts> = {
  zip: {
    about: 'ZIP is the most widely supported archive format: every operating system opens it without extra software. It compresses each file separately, usually with Deflate, so single files can be pulled out quickly.',
    compression: 'Deflate',
    encryption: 'AES-256, or the weak legacy ZipCrypto',
    created: 'Phil Katz (PKWARE), 1989',
    bestFor: 'Sharing files with anyone',
  },
  '7z': {
    about: '7Z is the native format of the open-source 7-Zip. It packs files tighter than ZIP, mostly thanks to LZMA2 compression, and supports AES-256 encryption of both contents and file names.',
    compression: 'LZMA2 (also LZMA, PPMd, BZip2)',
    encryption: 'AES-256, file names too',
    created: 'Igor Pavlov (7-Zip), 1999',
    bestFor: 'Small archives with strong encryption',
  },
  rar: {
    about: 'RAR is a proprietary archive format from RarLab, popular for large downloads because of its strong compression and recovery records. Opening it is free; creating it needs the licensed WinRAR tools.',
    compression: 'RAR (proprietary)',
    encryption: 'AES-256 (RAR5), AES-128 (RAR4)',
    created: 'Eugene Roshal, 1993',
    bestFor: 'Large downloads split into parts',
  },
  tar: {
    about: 'TAR bundles files and folders into one archive without compressing them, keeping Unix permissions and timestamps. It is usually paired with a compressor such as gzip or xz.',
    compression: 'None',
    encryption: 'None',
    created: 'Unix, 1979',
    bestFor: 'Bundling folders on Linux and macOS',
  },
  iso: {
    about: 'ISO is an exact image of an optical disc, such as an installer DVD. Converting it gives you its files in a regular archive.',
    compression: 'None',
    encryption: 'None',
    created: 'ISO 9660 standard, 1988',
    bestFor: 'Copies of CDs, DVDs and installers',
  },
  img: {
    about: 'IMG is a raw copy of a disk or floppy, sector by sector. Converting it gives you the files stored on it.',
    compression: 'None',
    encryption: 'None',
    bestFor: 'Copies of disks and floppies',
  },
  dmg: {
    about: 'DMG is the Apple disk image format used to distribute macOS apps. Converting it gives you its files on any system.',
    compression: 'zlib, bzip2, LZFSE or none',
    encryption: 'AES-128 or AES-256',
    created: 'Apple',
    bestFor: 'Distributing macOS apps',
  },
  cab: {
    about: 'CAB (Cabinet) is the archive format Microsoft uses for Windows installers, updates and drivers.',
    compression: 'MSZIP, LZX or Quantum',
    encryption: 'None',
    created: 'Microsoft, 1990s',
    bestFor: 'Windows installers and drivers',
  },
  cpio: {
    about: 'CPIO is an old Unix archive format that is still used inside RPM packages and for the Linux boot ramdisk (initramfs).',
    compression: 'None',
    encryption: 'None',
    created: 'Unix, 1970s',
    bestFor: 'Linux packages and boot images',
  },
  deb: {
    about: 'DEB is the package format of Debian and Ubuntu: an archive holding the program files and their install instructions.',
    compression: 'gzip, xz or zstd inside',
    encryption: 'None',
    created: 'Debian project',
    bestFor: 'Installing software on Debian and Ubuntu',
  },
  rpm: {
    about: 'RPM is the package format of Red Hat, Fedora and SUSE Linux. Inside is a compressed CPIO archive with the program files.',
    compression: 'gzip, xz or zstd inside',
    encryption: 'None',
    created: 'Red Hat, 1997',
    bestFor: 'Installing software on Fedora and Red Hat',
  },
  jar: {
    about: 'JAR is a Java application packaged as a ZIP archive, with an added manifest in its META-INF folder.',
    compression: 'Deflate (it is a ZIP)',
    encryption: 'None',
    created: 'Sun Microsystems (Java), 1997',
    bestFor: 'Shipping Java programs and libraries',
  },
  lha: {
    about: 'LHA (or LZH) is an archive format from Japan that was popular on DOS and the Amiga and is still seen in Japanese software.',
    compression: 'LZSS with Huffman coding',
    encryption: 'None',
    created: 'Haruyasu Yoshizaki (LHarc), 1988',
    bestFor: 'Opening Japanese and Amiga archives',
  },
  ace: {
    about: 'ACE is a proprietary archive format from WinAce. It is no longer maintained, and most current archive programs have dropped it.',
    compression: 'ACE (proprietary)',
    encryption: 'Password protection',
    created: 'Marcel Lemke (WinAce), 1998',
    bestFor: 'Opening old archives',
  },
  alz: {
    about: 'ALZ is the archive format of ALZip, an archive program from South Korea. Programs outside Korea rarely open it.',
    compression: 'ALZip (proprietary)',
    encryption: 'Password protection',
    created: 'ESTsoft (ALZip)',
    bestFor: 'Opening Korean archives',
  },
  arc: {
    about: 'ARC is one of the first archive formats for DOS. It was replaced by ZIP in the late 1980s.',
    compression: 'LZW variants',
    encryption: 'None',
    created: 'System Enhancement Associates, 1985',
    bestFor: 'Opening very old DOS archives',
  },
  arj: {
    about: 'ARJ is a DOS-era archive format that was popular for splitting files across floppy disks.',
    compression: 'LZ77 with Huffman coding',
    encryption: 'Password protection',
    created: 'Robert K. Jung, early 1990s',
    bestFor: 'Opening old DOS archives',
  },
};

/** Compound formats: a TAR inside one of the single-file compressors (or 7Z). The second item is the compressor. */
const COMPOUNDS: Record<string, string> = {
  'tar.gz': 'gz',
  tgz: 'gz',
  'tar.bz': 'bz',
  tbz: 'bz',
  'tar.bz2': 'bz2',
  tbz2: 'bz2',
  'tar.xz': 'xz',
  'tar.lzo': 'lzo',
  tzo: 'lzo',
  'tar.z': 'z',
  tz: 'z',
  'tar.7z': '7z',
};

/** Short extensions that are the same format as a longer one, so renaming the file is all it takes. */
const ALIASES: Record<string, string> = { tgz: 'tar.gz', tbz: 'tar.bz', tbz2: 'tar.bz2', tzo: 'tar.lzo', tz: 'tar.z' };

const COMPRESSOR_NAME: Record<string, string> = { gz: 'gzip', bz: 'bzip', bz2: 'bzip2', xz: 'xz', lzo: 'lzop', z: 'compress', '7z': '7-Zip' };

/** Old formats that today's computers rarely open by themselves. */
const LEGACY = ['ace', 'alz', 'arc', 'arj', 'lha', 'z', 'bz', 'lzma'];

// What people landing on an extract page for these formats usually want, when it differs from "get the files out" (CK-46).
// A JAR is mostly opened by people who want to run it, read its code or get a mod's textures and configs: the page says
// what it does for each, so those visitors know whether to drop the file here.
const EXTRACT_EXTRA: Record<string, { hero: string; notes: string[]; faq: { q: string; a: string }[] }> = {
  jar: {
    hero: "Open a JAR file and see what's inside: its classes, images, sounds, config files and manifest. Save just the files you need, or download everything as a ZIP.",
    notes: [
      'META-INF/MANIFEST.MF is a plain text file that names the class Java starts the program with, and the libraries it needs. Save it and open it in any text editor.',
      'Mods and plugins keep their textures, sounds, models and language files as ordinary files inside the JAR, usually under assets/. Save them here to look at them or reuse them.',
    ],
    faq: [
      {
        q: 'Can I run a JAR file here?',
        a: 'No: running a JAR needs Java on your computer. Install Java (for example the free Temurin build from adoptium.net), then double-click the JAR, or type java -jar followed by its file name in a terminal. This page opens the JAR to show and save the files inside, which is handy to check what it contains before you run it.',
      },
      {
        q: 'Can I see the Java source code in a JAR?',
        a: 'Usually not directly. The .class files in a JAR are compiled Java, not source code. Save them here and open them in a Java decompiler (IntelliJ IDEA has one built in) to read code close to the original. JARs whose name ends in -sources.jar hold the .java source files themselves, which open in any text editor.',
      },
    ],
  },
};

const label = (id: string) => getFormat(id)?.label ?? id.toUpperCase();
/** "200 MB", "1 GB" (not "1.0 GB"). */
export const size = (bytes: number) => formatBytes(bytes).replace('.0 ', ' ');

function facts(id: string): FormatFacts {
  const own = CONTAINERS[id] ?? STREAMS[id];
  if (own) return own;
  const inner = COMPOUNDS[id];
  if (inner) {
    const c = CONTAINERS[inner] ?? STREAMS[inner]!;
    const alias = ALIASES[id];
    return {
      about: `${label(id)} is a TAR archive compressed with ${COMPRESSOR_NAME[inner]}${alias ? `, the same format as ${label(alias)} with a shorter extension` : ''}. The TAR keeps folders and Unix permissions; ${COMPRESSOR_NAME[inner]} makes it smaller.`,
      compression: c.compression,
      encryption: inner === '7z' ? 'AES-256 (7-Zip)' : 'None',
      bestFor: inner === 'gz' ? 'Shipping software and backups on Linux and macOS' : `Compressed folders on Linux (${COMPRESSOR_NAME[inner]})`,
    };
  }
  return { about: `${label(id)} is an archive format.`, compression: '—', encryption: '—', bestFor: '—' };
}

/** A paragraph about a format, for the cards under the drop area. */
export function aboutFormat(id: string): string {
  return facts(id).about;
}

const kindOf = (id: string) => getFormat(id)?.kind ?? 'container';
const holdsOneFile = (id: string) => kindOf(id) === 'stream';
const typeText = (id: string) =>
  kindOf(id) === 'stream' ? 'Compressed single file' : kindOf(id) === 'compound' ? 'Compressed TAR archive' : 'Archive';
const encrypts = (id: string) => !/^(None|—)$/.test(facts(id).encryption);
const inBrowser = (from: string, to: string) => CLIENT_CAPABILITY.read.includes(from) && CLIENT_CAPABILITY.write.includes(to);
const ext = (id: string) => getFormat(id)?.extensions[0] ?? `.${id}`;
/** "a ZIP", "an ISO": by how the label is read out (RAR and TAR are said as words, XZ and RPM letter by letter). */
export const an = (word: string) => (AN_EXCEPTIONS[word] ?? (/^[AEILOX]|^R(?!AR)/.test(word) ? 'an' : 'a')) + ` ${word}`;
/** Image labels the rule above gets wrong: RAW is a word, while MRW, NEF, SVG and the like are read out letter by letter. */
const AN_EXCEPTIONS: Readonly<Record<string, 'a' | 'an'>> = { RAW: 'a', MRW: 'an', NEF: 'an', SVG: 'an', FLV: 'an', MKV: 'an', MP3: 'an', MP4: 'an', M4A: 'an', HTML: 'an', MD: 'an', HWP: 'an' };

/** Formats people look for most; used to pick links. */
const POPULAR = ['zip', 'rar', '7z', 'tar.gz', 'tar', 'iso', 'gz', 'tgz', 'tar.xz', 'cab', 'jar', 'tar.bz2', 'xz', 'bz2', 'dmg', 'deb'];

/** The pairs linked from the home page. */
export const POPULAR_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ['rar', 'zip'],
  ['7z', 'zip'],
  ['zip', 'rar'],
  ['zip', '7z'],
  ['tar.gz', 'zip'],
  ['tgz', 'zip'],
  ['rar', '7z'],
  ['iso', 'zip'],
  ['zip', 'tar.gz'],
  ['7z', 'rar'],
  ['gz', 'zip'],
  ['tar', 'zip'],
  ['dmg', 'zip'],
  ['cab', 'zip'],
  ['jar', 'zip'],
  ['tar.xz', 'zip'],
];

/** The visitor's limits, which come from the server's settings. Missing fields fall back to the Free plan's defaults. */
export interface ContentLimits {
  /** Free credits a day; 0 means conversions aren't counted. */
  dailyCredits?: number;
  /** Largest file the server accepts. */
  maxFileBytes?: number;
  /** Whether conversions in the browser use credits too. */
  browserCredits?: boolean;
}

export interface ContentLink {
  label: string;
  path: string;
}

/**
 * A part of a long page (the use-case pages): a heading with paragraphs, a list, a table and a tip. Text may hold `**bold**` and
 * `[links](/path)` (to this site, or https:// addresses); everything else is escaped.
 */
export interface ContentSection {
  /** The heading's anchor, for the table of contents. */
  id: string;
  title: string;
  paragraphs?: string[];
  list?: { ordered?: boolean; items: string[] };
  table?: { head: string[]; rows: string[][] };
  tip?: string;
  /** A picture from the site (an address starting with /), after the paragraphs. */
  figure?: { src: string; alt: string; width: number; height: number; caption: string };
}

/** A page the words are based on, listed under "Sources". */
export interface ContentSource {
  label: string;
  url: string;
  publisher: string;
}

export interface PageContent {
  /** The page's main heading, as the hero shows it. */
  title: string;
  /** The hero's paragraph under the heading. */
  heroText: string;
  /** Home first, this page last. Empty on the home page. */
  breadcrumbs: ContentLink[];
  /** A self-contained answer to "what does this page do", for readers and for AI answers. */
  lead: string;
  /** Format cards: the formats this page is about. */
  formats: { id: string; label: string; description: string; about: string; path: string | null }[];
  steps: { title: string; items: string[] } | null;
  table: { title: string; head: string[]; rows: string[][] } | null;
  notes: string[];
  faq: { q: string; a: string }[];
  links: { title: string; items: ContentLink[] }[];
  updated: string;
  /** Long pages only: their parts, shown after the lead with a table of contents. */
  sections?: ContentSection[];
  sources?: ContentSource[];
}

/** The heading and paragraph at the top of the page. */
export function heroText(page: ConverterPage): { title: string; text: string } {
  const hero = ownHeroText(page);
  return isServerless() ? { title: page.home ? 'Convert Files Without Uploading Them' : hero.title, text: serverlessHero(page, hero.text) } : hero;
}

function ownHeroText(page: ConverterPage): { title: string; text: string } {
  if (page.useCase !== undefined) return useCaseHeroText(page);
  if (page.view) return viewHeroText(page);
  if (page.home) {
    return {
      title: 'Convert Any File, Free',
      text: `Free, with no sign-up and no watermark. Drop a file and pick what to turn it into: pictures, documents, spreadsheets, presentations, e-books, audio, video, vector graphics, fonts and archives, ${thousands(siteCounts().conversions)} conversions in all.`,
    };
  }
  if (isImagePage(page)) return imageHeroText(page);
  if (isDocumentPage(page)) return documentHeroText(page);
  const title = converterTitle(page);
  const more = FORMATS.length - 4;
  if (page.extract && page.from) {
    const F = label(page.from);
    return {
      title: title!,
      text: EXTRACT_EXTRA[page.from]?.hero ?? (CLIENT_CAPABILITY.read.includes(page.from)
        ? `Open ${an(F)} file and see what's inside. Save just the files you need, or download everything as a ZIP.`
        : `Get the files out of ${an(F)} file, free and with nothing to install, and download everything inside as one ZIP.`),
    };
  }
  if (page.extract) {
    return {
      title: title!,
      text: `Drop an archive to see what's inside, then save single files or download them all as a ZIP.`,
    };
  }
  return {
    title: title ?? 'Archive Converter',
    text: pageHero(page, 'archives') ?? `Drop an archive and pick what to turn it into: ZIP, RAR, 7Z, TAR.GZ and ${more} more formats.`,
  };
}

/**
 * "Is it free?": yes, plainly. The daily credits are a fair-use limit that almost nobody reaches (250 since 2026-12-13), so the
 * words sell the site as free and name the limit once, as conversions, without credit arithmetic.
 */
export function freeAnswer(limits: ContentLimits): string {
  const credits = limits.dailyCredits ?? FREE_PLAN.dailyCredits;
  if (credits <= 0) return 'Yes, completely free: no account, no sign-up and no watermark, with no daily limit.';
  return `Yes, completely free: no account, no sign-up and no watermark. ${fairUse(credits)}`;
}

/** The one sentence about the limit, for the free answers. */
export function fairUse(credits: number): string {
  return `A fair-use limit of ${credits} conversions a day keeps the servers quick for everyone; almost nobody reaches it.`;
}

function sizeAnswer(from: string | null, to: string | null, limits: ContentLimits): string {
  const server = size(limits.maxFileBytes ?? FREE_PLAN.maxFileBytes);
  const browser = size(CLIENT_MAX_BYTES);
  if (from && to && !inBrowser(from, to)) return `Up to ${server} per file. This conversion runs on our server, which accepts files up to that size.`;
  return `Files up to ${browser} are converted right in your browser. Larger files, up to ${server}, are converted on our server.`;
}

function privacyAnswer(from: string | null, to: string | null): string {
  if (from && to && !inBrowser(from, to)) {
    return to === RAR_OUTPUT
      ? `This conversion runs on our server, because creating RAR files needs RarLab's licensed rar program. Your file is sent over an encrypted connection, and both it and the result are deleted 72 hours after the conversion.`
      : `This conversion runs on our server. Your file is sent over an encrypted connection, and both it and the result are deleted 72 hours after the conversion.`;
  }
  return `Files up to ${size(CLIENT_MAX_BYTES)} never leave your device: ConvertKitty runs 7-Zip inside your browser. Only larger files, or formats your browser cannot handle, are sent to our server, over an encrypted connection, and deleted 72 hours after the conversion. The button says "Upload and convert" whenever that happens.`;
}

/** Opening an archive is free. */
function extractFreeAnswer(limits: ContentLimits): string {
  const credits = limits.dailyCredits ?? FREE_PLAN.dailyCredits;
  if (credits <= 0) return 'Yes, completely free: opening archives and saving the files needs no account and has no daily limit.';
  return `Yes, completely free: opening archives and saving the files needs no account and no sign-up. ${fairUse(credits)}`;
}

/** Where an archive is opened: in the browser when it can read the format, otherwise (or when the file is too big) on the server. */
function extractPrivacyAnswer(from: string | null): string {
  const server = 'sent over an encrypted connection, made into one ZIP, and deleted 72 hours later';
  if (from && !CLIENT_CAPABILITY.read.includes(from)) return `Yes: your browser can't open ${label(from)} files, so they are ${server}.`;
  return `Archives up to ${size(CLIENT_MAX_BYTES)} never leave your device: ConvertKitty runs 7-Zip inside your browser to list and unpack them. Larger archives, and formats your browser can't open, are ${server}. The button says "Upload and extract" whenever that happens.`;
}

function linksTo(pages: ConverterPage[]): ContentLink[] {
  return pages.map((p) => ({ label: converterTitle(p) ?? 'Home', path: converterPath(p) }));
}

const isPair = (from: string, to: string) => from !== to && FORMATS.some((f) => f.id === from) && OUTPUT_FORMAT_IDS.includes(to);

/** Everything below the drop area for one converter page. A page about a format that has a viewer also links to it. */
export function pageContent(page: ConverterPage, limits: ContentLimits = {}): PageContent {
  const content = linkedContent(page, limits);
  return isServerless() ? serverlessContent(page, content) : content;
}

function linkedContent(page: ConverterPage, limits: ContentLimits): PageContent {
  if (page.useCase !== undefined) return useCasePageContent(page, limits);
  const content = ownContent(page, limits);
  // A converter page points to the step-by-step guides about what it converts, and to the viewer of its format.
  const extra = [viewerLinkFor(page), useCaseLinksFor(page)].filter((x) => x !== null);
  return extra.length ? { ...content, links: [...extra, ...content.links] } : content;
}

function ownContent(page: ConverterPage, limits: ContentLimits): PageContent {
  if (page.view) return viewPageContent(page, limits);
  if (page.home) return siteHomeContent(limits);
  if (isImagePage(page)) return imagePageContent(page, limits);
  if (isDocumentPage(page)) return documentPageContent(page, limits);
  const { from, to } = page;
  const hero = heroText(page);
  const base = { title: hero.title, heroText: hero.text, updated: CONTENT_UPDATED };
  const card = (id: string, linked: boolean) => ({
    id,
    label: label(id),
    description: getFormat(id)?.description ?? id,
    about: aboutFormat(id),
    path: linked ? converterPath({ from: id, to: null }) : null,
  });

  if (page.extract) return from ? extractContent(from, limits, base, card) : extractHubContent(limits, base);
  if (from && to) return pairContent(from, to, limits, base, card);
  if (from) return fromContent(from, limits, base, card);
  if (to) return toContent(to, limits, base, card);
  return archiveHubContent(limits, base);
}

const HOME_CRUMB: ContentLink = { label: 'Home', path: '/' };
/** Home, the archive converter, then the given pages. */
const archiveCrumbs = (pages: ConverterPage[]): ContentLink[] => [HOME_CRUMB, ...linksTo([ARCHIVE_HUB, ...pages])];

type Base = { title: string; heroText: string; updated: string };
type Card = (id: string, linked: boolean) => PageContent['formats'][number];

function compareTable(ids: string[]): PageContent['table'] {
  const f = ids.map(facts);
  return {
    title: ids.length > 1 ? `${ids.map(label).join(' vs ')}: how they compare` : `${label(ids[0]!)} at a glance`,
    head: ['', ...ids.map(label)],
    rows: [
      ['Type', ...ids.map(typeText)],
      ['Holds', ...ids.map((id) => (holdsOneFile(id) ? 'One file' : 'Many files and folders'))],
      ['Compression', ...f.map((x) => x.compression)],
      ['Encryption', ...f.map((x) => x.encryption)],
      ['Created by', ...f.map((x) => x.created ?? '—')],
      ['Best for', ...f.map((x) => x.bestFor)],
    ],
  };
}

function pairNotes(from: string, to: string): string[] {
  const notes: string[] = [];
  const F = label(from);
  const T = label(to);
  if (ALIASES[from] === to) notes.push(`${F} and ${T} are the same format with different extensions. Renaming file${ext(from)} to file${ext(to)} is enough; converting here gives the same result.`);
  if (from === 'jar' && to === 'zip') notes.push('A JAR already is a ZIP archive with a Java manifest, so renaming .jar to .zip also works. Converting gives a plain ZIP with the same files, META-INF folder included.');
  if (from === 'tar' && kindOf(to) === 'compound') notes.push(`${T} is a TAR compressed with ${COMPRESSOR_NAME[COMPOUNDS[to]!]}, so this only adds compression: the files inside stay exactly the same.`);
  if (kindOf(from) === 'compound' && to === 'tar') notes.push(`${F} is a TAR with ${COMPRESSOR_NAME[COMPOUNDS[from]!]} compression around it. Converting to TAR removes the compression, so the file gets bigger, but the files inside stay the same.`);
  if (kindOf(from) === 'compound' && kindOf(to) === 'compound' && ALIASES[from] !== to) notes.push(`Both are TAR archives, so the files and folders inside stay the same; only the compression around them changes, from ${COMPRESSOR_NAME[COMPOUNDS[from]!]} to ${COMPRESSOR_NAME[COMPOUNDS[to]!]}.`);
  if (holdsOneFile(from)) notes.push(`${an(F)} file holds a single compressed file, so the result is ${an(T)} archive with that one file in it.`);
  if (to === 'tar' && !['cpio', 'iso', 'img'].includes(from) && kindOf(from) !== 'compound') notes.push(`TAR doesn't compress, so the TAR is usually bigger than the ${F} it came from. Pick TAR.GZ or TAR.XZ for a smaller file.`);
  if (['deb', 'rpm'].includes(from)) notes.push(`The result holds the package's contents; it is no longer a package that can be installed.`);
  if (['iso', 'img', 'dmg'].includes(from)) notes.push(`The result holds the files from the disk image; it can no longer be mounted or burned as a disc.`);
  if (LEGACY.includes(from)) notes.push(`${F} is an old format that today's computers rarely open by themselves. ${T} files are much easier to open, share and keep.`);
  if (to === RAR_OUTPUT) notes.push(`Creating RAR files needs RarLab's licensed rar program, so RAR files are made on our server, never in your browser.`);
  notes.push('Symbolic links, hard links and special files (such as devices) are left out of the result for safety; the page tells you when it does this.');
  return notes;
}

function pairContent(from: string, to: string, limits: ContentLimits, base: Base, card: Card): PageContent {
  const F = label(from);
  const T = label(to);
  const local = inBrowser(from, to);
  const lead = `To convert ${F} to ${T}, select or drop your ${ext(from)} file above, check that ${T} is chosen as the output, and click Convert. ${
    local
      ? `Files up to ${size(CLIENT_MAX_BYTES)} are converted right in your browser, so they never leave your device.`
      : `This conversion runs on our server, and your files are deleted 72 hours later.`
  }`;

  const faq = [
    { q: `Is converting ${F} to ${T} free?`, a: freeAnswer(limits) },
    { q: `Are my ${F} files uploaded anywhere?`, a: privacyAnswer(from, to) },
    ...(encrypts(from)
      ? [{ q: `Can I convert a password-protected ${F} file?`, a: `Yes. Click Options next to the file and enter its password. The ${T} you get back is not password-protected.` }]
      : []),
    { q: `How large can the ${F} file be?`, a: sizeAnswer(from, to, limits) },
    {
      q: `Will the folders inside my ${F} be kept?`,
      a: holdsOneFile(from)
        ? `${an(F)} file holds just one file, so there are no folders to keep: the ${T} will contain that one file.`
        : `Yes. The ${T} has the same folders and file names as the ${F}. Only links and special files are left out, and the page tells you if it did that.`,
    },
    { q: `Can I convert several ${F} files at once?`, a: `Yes. Add as many files as you like; they are converted one after another, and each one gets its own Download button.` },
  ];

  const otherOutputs = OUTPUT_FORMAT_IDS.filter((id) => id !== to && id !== from).map((id) => ({ from, to: id }));
  const otherInputs = POPULAR.filter((id) => id !== from && isPair(id, to)).slice(0, 10).map((id) => ({ from: id, to }));
  return {
    ...base,
    breadcrumbs: archiveCrumbs([{ from, to: null }, { from, to }]).map((l, i) => (i === 3 ? { ...l, label: `${F} to ${T}` } : l)),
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
      { title: `Convert ${F} to other formats`, items: linksTo([{ from, to: null }, ...otherOutputs]) },
      { title: `Convert other files to ${T}`, items: linksTo([{ from: null, to }, ...otherInputs]) },
      { title: `Just need the files inside?`, items: linksTo([{ from, to: null, extract: true }]) },
    ],
  };
}

function fromContent(from: string, limits: ContentLimits, base: Base, card: Card): PageContent {
  const F = label(from);
  const outputs = OUTPUT_FORMAT_IDS.filter((id) => id !== from);
  const local = outputs.filter((to) => inBrowser(from, to));
  const lead = `${aboutFormat(from)} ${F} files can be saved as ${outputs.map(label).join(', ')}${
    local.length ? ', and most of these conversions run right in your browser, so your files stay on your device' : ''
  }.`;
  return {
    ...base,
    breadcrumbs: archiveCrumbs([{ from, to: null }]),
    lead,
    formats: [card(from, false)],
    steps: {
      title: `How to convert ${an(F)} file`,
      items: [
        `Click Select File, or drop your ${ext(from)} files anywhere on this page.`,
        `Pick the format you want next to each file, for example ZIP.`,
        `Click Convert, then Download when it's done.`,
      ],
    },
    table: compareTable([from]),
    notes: [],
    faq: [
      { q: `What is ${an(F)} file?`, a: aboutFormat(from) },
      {
        q: `How do I open ${an(F)} file?`,
        a: from === 'zip'
          ? 'Windows, macOS and most Linux desktops open ZIP files by themselves: double-click the file. To get a smaller archive, convert it to 7Z here.'
          : `Archive programs such as 7-Zip open many formats. Without one, open it on our Extract ${F} Files page to see what's inside and save the files you need, or convert it to ZIP here: Windows, macOS and Linux all open ZIP files by themselves.`,
      },
      { q: `Is converting ${F} files free?`, a: freeAnswer(limits) },
      { q: `Are my ${F} files uploaded anywhere?`, a: privacyAnswer(null, null) },
    ],
    links: [
      { title: `Convert ${F} to`, items: linksTo(outputs.map((to) => ({ from, to }))) },
      { title: `Just need the files inside?`, items: linksTo([{ from, to: null, extract: true }]) },
      { title: 'Other converters', items: linksTo(POPULAR.filter((id) => id !== from).slice(0, 10).map((id) => ({ from: id, to: null }))) },
    ],
  };
}

function toContent(to: string, limits: ContentLimits, base: Base, card: Card): PageContent {
  const T = label(to);
  const inputs = FORMATS.filter((f) => f.id !== to).map((f) => f.id);
  const famous = ['zip', 'rar', '7z', 'tar.gz'].filter((id) => id !== to).slice(0, 3);
  const lead = `${famous.map(label).join(', ')} and ${inputs.length - famous.length} other archive formats can be converted to ${T}: drop your files above, and ${T} is already chosen as the output. ${
    to === RAR_OUTPUT
      ? "RAR files are created on our server with RarLab's licensed rar program, and your files are deleted 72 hours after the conversion."
      : 'Most conversions run right in your browser, so your files stay on your device.'
  }`;
  return {
    ...base,
    breadcrumbs: archiveCrumbs([{ from: null, to }]),
    lead,
    formats: [card(to, true)],
    steps: {
      title: `How to convert files to ${T}`,
      items: [
        `Click Select File, or drop your archives anywhere on this page. Any of the ${inputs.length} supported formats works.`,
        `${T} is already chosen as the output on this page.`,
        `Click Convert, then Download when it's done.`,
      ],
    },
    table: compareTable([to]),
    notes: [],
    faq: [
      { q: `Why convert to ${T}?`, a: `${aboutFormat(to)} Best for: ${facts(to).bestFor}.` },
      { q: `Which files can be converted to ${T}?`, a: `${inputs.map(label).join(', ')}.` },
      { q: `Is converting to ${T} free?`, a: freeAnswer(limits) },
      { q: 'Are my files uploaded anywhere?', a: privacyAnswer(null, to === RAR_OUTPUT ? to : null) },
    ],
    links: [{ title: `Convert to ${T} from`, items: linksTo(inputs.map((from) => ({ from, to }))) }],
  };
}

/** The archive converter's overview (`/archive-converter`): until 2 Nov 2026 these were the home page's words. */
function archiveHubContent(limits: ContentLimits, base: Base): PageContent {
  return {
    ...base,
    updated: HOME_UPDATED,
    breadcrumbs: [HOME_CRUMB, ...linksTo([ARCHIVE_HUB])],
    lead: `ConvertKitty's archive converter converts between ${FORMATS.length} archive and compression formats, including ZIP, RAR, 7Z, TAR, TAR.GZ and ISO, with nothing to install and no account. Most conversions run in your browser with 7-Zip, so your files stay on your device.`,
    formats: [],
    steps: {
      title: 'How to convert an archive',
      items: [
        'Click Select File, or drop your files anywhere on this page.',
        'Pick the format you want next to each file: ZIP, 7Z, TAR, TAR.GZ, TAR.BZ2, TAR.XZ or RAR.',
        'Click Convert, then Download when it is done.',
      ],
    },
    table: null,
    notes: [],
    faq: [
      { q: 'What does the archive converter do?', a: `It converts archives from one format to another, for example RAR to ZIP or ZIP to 7Z. It reads ${FORMATS.length} formats and creates ZIP, 7Z, TAR, TAR.GZ, TAR.BZ2, TAR.XZ and RAR. ConvertKitty also converts pictures, documents, spreadsheets, presentations, e-books, audio, video, vector graphics and fonts.` },
      { q: 'Are my files uploaded anywhere?', a: privacyAnswer(null, null) },
      { q: 'Is ConvertKitty free?', a: freeAnswer(limits) },
      { q: 'How large can my files be?', a: sizeAnswer(null, null, limits) },
      { q: 'Does it work on my phone?', a: 'Yes. ConvertKitty runs in any modern web browser, on a computer or a phone, with nothing to install.' },
    ],
    links: [
      { title: 'Popular conversions', items: linksTo(POPULAR_PAIRS.map(([from, to]) => ({ from, to }))) },
      { title: 'Converters by format', items: linksTo(FORMATS.map((f) => ({ from: f.id, to: null }))) },
      { title: 'Convert to', items: linksTo(OUTPUT_FORMAT_IDS.map((to) => ({ from: null, to }))) },
      { title: 'Extract files from archives', items: linksTo([{ from: null, to: null, extract: true }, ...FORMATS.map((f) => ({ from: f.id, to: null, extract: true }))]) },
      { title: 'Pictures, documents and more too', items: [HOME_CRUMB, ...linksTo([{ from: null, to: null, hub: 'image' }, ...LIVE_DOCUMENT_HUBS.map((hub) => ({ from: null, to: null, hub }))])] },
    ],
  };
}

/** Every converter, in the order the site shows them: pictures, the document family, then archives. */
export function converterKinds(): Array<{ page: ConverterPage; name: string; formats: number; examples: string }> {
  return [
    { page: { from: null, to: null, hub: 'image' }, name: 'Image converter', formats: LIVE_IMAGE_INPUTS.length, examples: 'HEIC, JPG, PNG, WebP, AVIF, TIFF, PSD and camera RAW' },
    ...LIVE_DOCUMENT_HUBS.map((hub) => ({ page: { from: null, to: null, hub } as ConverterPage, name: `${HUB_LABELS[hub]} converter`, formats: documentInputsOfHub(hub).length, examples: HUB_EXAMPLES[hub] })),
    { page: ARCHIVE_HUB, name: 'Archive converter', formats: FORMATS.length, examples: 'ZIP, RAR, 7Z, TAR, TAR.GZ and ISO' },
  ];
}

/** The home page (`/`): what ConvertKitty is, every kind of converter, the popular conversions. */
function siteHomeContent(limits: ContentLimits): PageContent {
  const hero = heroText({ from: null, to: null, home: true });
  const { inputs, conversions } = siteCounts();
  const kinds = converterKinds();
  const popular: ConverterPage[] = [
    ...POPULAR_IMAGE_PAIRS.slice(0, 4),
    ...POPULAR_DOCUMENT_PAIRS.slice(0, 6),
    ...POPULAR_PAIRS.slice(0, 3),
  ].map(([from, to]) => ({ from, to }));
  return {
    title: hero.title,
    heroText: hero.text,
    updated: HOME_UPDATED,
    breadcrumbs: [],
    lead: `ConvertKitty is a free online file converter. It converts pictures, documents, spreadsheets, presentations, e-books, audio, video, vector graphics, fonts and archives: ${inputs} formats and ${thousands(conversions)} conversions, with nothing to install and no account. Pictures, archives and many documents are converted right in your browser, so those files stay on your device; the rest run on our server and are deleted 72 hours later.`,
    formats: [],
    steps: {
      title: 'How to convert a file',
      items: [
        'Click Select File, or drop your files anywhere on this page. ConvertKitty recognises each file\'s format.',
        'Pick the format you want next to each file.',
        'Click Convert (or Upload and convert, when a file needs our server), then Download when it is done.',
      ],
    },
    table: {
      title: 'What ConvertKitty converts',
      head: ['Converter', 'Formats', 'For example'],
      rows: kinds.map((k) => [k.name, String(k.formats), k.examples]),
    },
    notes: [],
    faq: [
      { q: 'What is ConvertKitty?', a: `ConvertKitty is a free online file converter for pictures, documents, spreadsheets, presentations, e-books, audio, video, vector graphics, fonts and archives. It reads ${inputs} formats and offers ${thousands(conversions)} conversions, such as HEIC to JPG, PDF to Word, MP4 to MP3, EPUB to PDF and RAR to ZIP.` },
      { q: 'What can I convert?', a: kinds.map((k) => `${k.name.replace(/ converter$/, '')}: ${k.examples} (${k.formats} formats)`).join('; ') + '.' },
      { q: 'Are my files uploaded anywhere?', a: `Pictures, archives and many documents up to ${size(CLIENT_MAX_BYTES)} are converted in your browser and never leave your device. Video, audio, most office documents, e-books, fonts and larger files are converted on our server, over an encrypted connection, and deleted 72 hours after the conversion. The button says "Upload and convert" whenever that happens.` },
      { q: 'Is ConvertKitty free?', a: freeAnswer(limits) },
      { q: 'How large can my files be?', a: sizeAnswer(null, null, limits) },
      { q: 'Does it work on my phone?', a: 'Yes. ConvertKitty runs in any modern web browser, on a computer or a phone, with nothing to install.' },
    ],
    links: [
      { title: 'Converters', items: [...kinds.map((k) => ({ label: k.name.replace(/^./, (c) => c.toUpperCase()), path: converterPath(k.page) })), { label: 'Extract files from an archive', path: converterPath({ from: null, to: null, extract: true }) }] },
      { title: 'Popular conversions', items: linksTo(popular) },
    ],
  };
}

const EXTRACT_HUB: ConverterPage = { from: null, to: null, extract: true };
const extractCrumbs = (from: string | null): ContentLink[] => [
  { label: 'Home', path: '/' },
  { label: 'Extract files', path: converterPath(EXTRACT_HUB) },
  ...(from ? linksTo([{ from, to: null, extract: true }]) : []),
];

function extractContent(from: string, limits: ContentLimits, base: Base, card: Card): PageContent {
  const F = label(from);
  const local = CLIENT_CAPABILITY.read.includes(from);
  const server = size(limits.maxFileBytes ?? FREE_PLAN.maxFileBytes);
  const browser = size(CLIENT_MAX_BYTES);
  // A ZIP is already what the server would hand back, so a ZIP too big for the browser can't be opened here.
  const bigOnServer = from !== 'zip';
  const lead = local
    ? `To extract ${an(F)} file, drop it above or click Select File. ConvertKitty lists everything inside; click Save next to a file to download just that file, or tick files and folders and download them as a ZIP. ${F} files up to ${browser} are opened right in your browser, so they never leave your device.`
    : `To extract ${an(F)} file, drop it above or click Select File, then click Upload and extract. Your browser can't open ${F} files, so ConvertKitty opens it on our server and gives you everything inside as one ZIP file, which every computer opens by itself. Your files are deleted 72 hours later.`;

  const notes: string[] = [];
  if (holdsOneFile(from)) notes.push(`${an(F)} file holds a single compressed file, so the list shows just that one file.`);
  if (kindOf(from) === 'compound') notes.push(`${F} is a TAR archive inside ${COMPRESSOR_NAME[COMPOUNDS[from]!]} compression; ConvertKitty unpacks both layers, so you see the real files and folders.`);
  if (local) {
    notes.push(
      bigOnServer
        ? `${F} files larger than ${browser} are too big to open in your browser. They are opened on our server instead, and you get everything inside as one ZIP.`
        : `ZIP files larger than ${browser} are too big to open in your browser, so they can't be opened here.`,
    );
  }
  if (LEGACY.includes(from)) notes.push(`${F} is an old format that today's computers rarely open by themselves.`);
  notes.push(...(EXTRACT_EXTRA[from]?.notes ?? []));
  notes.push('Symbolic links, hard links and special files (such as devices) are left out for safety.');

  const faq = [
    {
      q: `How do I open ${an(F)} file?`,
      a: local
        ? `Drop it on this page: you see every file and folder inside right away, and can save the ones you need. Nothing is installed, and the file stays on your device.`
        : `Drop it on this page and click Upload and extract: you get everything inside as one ZIP file, which Windows, macOS and Linux open by themselves.`,
    },
    ...(EXTRACT_EXTRA[from]?.faq ?? []),
    {
      q: `Can I save just one file from ${an(F)}?`,
      a: local
        ? `Yes. Click Save next to the file. To save several, tick them (or whole folders) and click Download selected as ZIP.`
        : `Not for ${F} files: they are opened on our server, which gives you everything inside as one ZIP. You can then open the ZIP and take the files you need.`,
    },
    { q: `Are my ${F} files uploaded anywhere?`, a: extractPrivacyAnswer(from) },
    ...(encrypts(from) ? [{ q: `Can I open a password-protected ${F} file?`, a: `Yes. The page asks for the password, and the files you save are not password-protected.` }] : []),
    { q: `Is extracting ${F} files free?`, a: extractFreeAnswer(limits) },
    {
      q: `How large can the ${F} file be?`,
      a: !local
        ? `Up to ${server}.`
        : bigOnServer
          ? `Up to ${browser} in your browser. Larger ${F} files, up to ${server}, are opened on our server and come back as one ZIP.`
          : `Up to ${browser}: ZIP files are opened in your browser.`,
    },
    { q: 'Does it work on my phone?', a: 'Yes. It works in any modern web browser, on a computer or a phone, and the files you save go to your downloads.' },
  ];

  const converters = [{ from, to: null }, ...['zip', '7z'].filter((to) => isPair(from, to)).map((to) => ({ from, to }))];
  const others = POPULAR.filter((id) => id !== from).slice(0, 10).map((id) => ({ from: id, to: null, extract: true }));
  return {
    ...base,
    breadcrumbs: extractCrumbs(from),
    lead,
    formats: [card(from, true)],
    steps: {
      title: `How to extract ${an(F)} file`,
      items: local
        ? [
            `Click Select File, or drop your ${ext(from)} file anywhere on this page.`,
            'See every file and folder inside, with its size. The search box finds a file by name.',
            'Click Save next to a file to download just that file.',
            'Or tick files and folders and click Download selected as ZIP, or Download all as ZIP.',
          ]
        : [
            `Click Select File, or drop your ${ext(from)} file anywhere on this page.`,
            'Click Upload and extract.',
            "Download the ZIP with everything inside when it's done.",
          ],
    },
    table: compareTable([from]),
    notes,
    faq,
    links: [
      { title: `Convert ${F} files instead`, items: linksTo(converters) },
      { title: 'Extract other archives', items: linksTo([EXTRACT_HUB, ...others]) },
    ],
  };
}

function extractHubContent(limits: ContentLimits, base: Base): PageContent {
  const local = FORMATS.filter((f) => CLIENT_CAPABILITY.read.includes(f.id)).length;
  return {
    ...base,
    breadcrumbs: extractCrumbs(null),
    lead: `ConvertKitty opens ${FORMATS.length} archive formats online, including ZIP, RAR, 7Z, TAR.GZ and ISO. Drop a file to list everything inside, save the files you need one by one, or download them all as a ZIP. ${local} of these formats open right in your browser, so the files stay on your device; the rest are opened on our server and come back as one ZIP.`,
    formats: [],
    steps: {
      title: 'How to extract an archive',
      items: [
        'Click Select File, or drop your archive anywhere on this page.',
        'See every file and folder inside, with its size.',
        'Click Save next to a file to download just that file, or download the files you ticked, or all of them, as a ZIP.',
      ],
    },
    table: null,
    notes: ['Symbolic links, hard links and special files (such as devices) are left out for safety.'],
    faq: [
      {
        q: "What's the difference between extracting and converting?",
        a: 'Extracting gets the files out of an archive, so you can save the ones you need. Converting turns the whole archive into another format, for example RAR to ZIP; the converters on the home page do that.',
      },
      { q: 'Which archives can I open?', a: `${FORMATS.map((f) => label(f.id)).join(', ')}.` },
      { q: 'Are my files uploaded anywhere?', a: extractPrivacyAnswer(null) },
      { q: 'Is it free?', a: extractFreeAnswer(limits) },
      { q: 'How large can the archive be?', a: `Up to ${size(CLIENT_MAX_BYTES)} in your browser. Larger archives, up to ${size(limits.maxFileBytes ?? FREE_PLAN.maxFileBytes)}, are opened on our server and come back as one ZIP.` },
      { q: 'Does it work on my phone?', a: 'Yes. It works in any modern web browser, on a computer or a phone, and the files you save go to your downloads.' },
    ],
    links: [
      { title: 'Extract by format', items: linksTo(FORMATS.map((f) => ({ from: f.id, to: null, extract: true }))) },
      { title: 'Convert instead', items: linksTo([{ from: null, to: null }, ...POPULAR_PAIRS.slice(0, 6).map(([from, to]) => ({ from, to }))]) },
    ],
  };
}

// ---- HTML ----

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The app's archive icon (Icons.tsx), as markup. */
const ICON =
  '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor" fill-rule="evenodd"><path d="M6.5 2H14l6 6v12a2 2 0 0 1-2 2H6.5a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2ZM13.5 3.2V8.5h5.3ZM8 4h2v1.6H8ZM10 5.6h2v1.6h-2ZM8 7.2h2v1.6H8ZM10 8.8h2v1.6h-2ZM8 11.5h4v5H8Zm1.3 2.3v1.4h1.4v-1.4Z"/></svg>';

function longDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const month = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][m! - 1];
  return `${d} ${month} ${y}`;
}

/**
 * The content as HTML. The server sends it inside the page and the page shows the very same markup, so what search
 * engines read is exactly what visitors see. Everything is escaped, although none of it comes from visitors.
 */
export function renderPageContent(c: PageContent): string {
  const out: string[] = ['<section class="page-content" aria-label="About this converter">'];
  if (c.breadcrumbs.length) {
    const items = c.breadcrumbs.map((b, i) =>
      i === c.breadcrumbs.length - 1 ? `<li aria-current="page">${esc(b.label)}</li>` : `<li><a href="${esc(b.path)}">${esc(b.label)}</a></li>`,
    );
    out.push(`<nav class="crumbs" aria-label="Breadcrumb"><ol>${items.join('')}</ol></nav>`);
  }
  if (c.sections?.length) {
    // A long page opens with its short answer, then says what is on the page.
    out.push(`<div class="pc-answer"><p class="pc-answer-label">Short answer</p><p class="pc-lead">${esc(c.lead)}</p></div>`);
    if (c.sections.length > 2) {
      out.push(`<nav class="pc-toc" aria-label="On this page"><p class="pc-toc-title">On this page</p><ol>${c.sections.map((s) => `<li><a href="#${esc(s.id)}">${esc(s.title)}</a></li>`).join('')}${c.faq.length ? '<li><a href="#faq">Questions and answers</a></li>' : ''}</ol></nav>`);
    }
  } else out.push(`<p class="pc-lead">${esc(c.lead)}</p>`);
  for (const s of c.sections ?? []) out.push(renderSection(s));
  if (c.formats.length) {
    out.push(`<div class="format-cards${c.formats.length > 1 ? ' is-pair' : ''}">`);
    for (const f of c.formats) {
      const link = f.path ? `<a class="format-card-link" href="${esc(f.path)}">${esc(f.label)} Converter →</a>` : '';
      out.push(
        `<article class="format-card"><span class="format-card-icon">${ICON}</span><div><h2>What is ${esc(an(f.label))} file?</h2><p class="muted"><strong>${esc(f.label)}</strong> – ${esc(f.description)}. ${esc(f.about)}</p>${link}</div></article>`,
      );
    }
    out.push('</div>');
  }
  if (c.steps) out.push(`<h2>${esc(c.steps.title)}</h2><ol class="pc-steps">${c.steps.items.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>`);
  if (c.table) {
    const [corner, ...cols] = c.table.head;
    const head = `<tr><td>${esc(corner!)}</td>${cols.map((h) => `<th scope="col">${esc(h)}</th>`).join('')}</tr>`;
    const rows = c.table.rows.map(([name, ...cells]) => `<tr><th scope="row">${esc(name!)}</th>${cells.map((x) => `<td>${esc(x)}</td>`).join('')}</tr>`);
    out.push(`<h2>${esc(c.table.title)}</h2><div class="table-wrap"><table class="pc-compare"><thead>${head}</thead><tbody>${rows.join('')}</tbody></table></div>`);
  }
  if (c.notes.length) out.push(`<h2>Good to know</h2><ul class="pc-notes">${c.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>`);
  if (c.faq.length) {
    // An accordion made of <details>: it opens and closes without any script, keyboards and screen readers handle it, and every answer stays
    // in the page for search engines and assistants (the FAQPage data names the same questions). The first one starts open.
    const items = c.faq.map(
      (f, i) =>
        `<details class="faq-item"${i === 0 ? ' open' : ''}><summary><h3>${esc(f.q)}</h3><span class="faq-icon" aria-hidden="true"></span></summary><div class="faq-answer"><p>${esc(f.a)}</p></div></details>`,
    );
    out.push(`<h2 id="faq">Frequently asked questions</h2><div class="pc-faq">${items.join('')}</div>`);
  }
  if (c.sources?.length) {
    const items = c.sources.map((s) => `<li><a href="${esc(s.url)}" rel="noopener" target="_blank">${esc(s.label)}</a> <span class="muted">· ${esc(s.publisher)}</span></li>`);
    out.push(`<h2>Sources</h2><ul class="pc-sources">${items.join('')}</ul>`);
  }
  for (const group of c.links) {
    out.push(`<h2>${esc(group.title)}</h2><ul class="pc-links">${group.items.map((l) => `<li><a href="${esc(l.path)}">${esc(l.label)}</a></li>`).join('')}</ul>`);
  }
  out.push(`<p class="pc-updated muted">Updated <time datetime="${esc(c.updated)}">${esc(longDate(c.updated))}</time></p>`);
  out.push('</section>');
  return out.join('');
}

/** `**bold**` and `[label](/path)` in escaped text; a link must go to this site or to an https:// address. */
function inline(text: string): string {
  return esc(text)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\(((?:\/|https:\/\/)[^)\s]*)\)/g, (_m, label: string, href: string) =>
      href.startsWith('/') ? `<a href="${href}">${label}</a>` : `<a href="${href}" rel="noopener" target="_blank">${label}</a>`,
    );
}

function renderSection(s: ContentSection): string {
  const out = [`<section class="pc-section" aria-labelledby="${esc(s.id)}"><h2 id="${esc(s.id)}">${esc(s.title)}</h2>`];
  for (const p of s.paragraphs ?? []) out.push(`<p>${inline(p)}</p>`);
  if (s.figure?.src.startsWith('/')) {
    const f = s.figure;
    out.push(`<figure class="pc-figure"><img src="${esc(f.src)}" alt="${esc(f.alt)}" width="${f.width}" height="${f.height}" loading="lazy" decoding="async" /><figcaption>${inline(f.caption)}</figcaption></figure>`);
  }
  if (s.list) {
    const tag = s.list.ordered ? 'ol' : 'ul';
    out.push(`<${tag} class="${s.list.ordered ? 'pc-steps' : 'pc-notes'}">${s.list.items.map((i) => `<li>${inline(i)}</li>`).join('')}</${tag}>`);
  }
  if (s.table) {
    const head = `<tr>${s.table.head.map((h) => `<th scope="col">${esc(h)}</th>`).join('')}</tr>`;
    const rows = s.table.rows.map(([first, ...cells]) => `<tr><th scope="row">${inline(first!)}</th>${cells.map((x) => `<td>${inline(x)}</td>`).join('')}</tr>`);
    out.push(`<div class="table-wrap"><table class="pc-table"><thead>${head}</thead><tbody>${rows.join('')}</tbody></table></div>`);
  }
  if (s.tip) out.push(`<p class="pc-tip"><strong>Tip:</strong> ${inline(s.tip)}</p>`);
  out.push('</section>');
  return out.join('');
}

/**
 * The same words as `renderPageContent`, as Markdown, for AI assistants and agents that ask for it (`Accept: text/markdown`, or the page's `.md`
 * address): no layout to read around, every link absolute when the site's address is known.
 */
export function pageMarkdown(c: PageContent, publicUrl = ''): string {
  const cell = (x: string) => x.replace(/\|/g, '\\|');
  const link = (l: ContentLink) => `[${l.label}](${publicUrl}${l.path})`;
  const out: string[] = [`# ${c.title}`, '', c.heroText, ''];
  if (c.breadcrumbs.length) out.push(c.breadcrumbs.map(link).join(' > '), '');
  out.push(c.lead, '');
  // Section text is already Markdown; links to this site become absolute.
  const md = (text: string) => text.replace(/\]\((\/[^)\s]*)\)/g, `](${publicUrl}$1)`);
  for (const s of c.sections ?? []) {
    out.push(`## ${s.title}`, '');
    for (const p of s.paragraphs ?? []) out.push(md(p), '');
    if (s.figure) out.push(`![${s.figure.alt}](${publicUrl}${s.figure.src})`, '', `*${md(s.figure.caption)}*`, '');
    if (s.list) out.push(...s.list.items.map((item, i) => `${s.list!.ordered ? `${i + 1}.` : '-'} ${md(item)}`), '');
    if (s.table) {
      out.push(`| ${s.table.head.map(cell).join(' | ')} |`, `| ${s.table.head.map(() => '---').join(' | ')} |`);
      for (const row of s.table.rows) out.push(`| ${row.map((x) => cell(md(x))).join(' | ')} |`);
      out.push('');
    }
    if (s.tip) out.push(`> Tip: ${md(s.tip)}`, '');
  }
  for (const f of c.formats) out.push(`## What is ${an(f.label)} file?`, '', `**${f.label}** - ${f.description}. ${f.about}`, ...(f.path ? ['', link({ label: `${f.label} Converter`, path: f.path })] : []), '');
  if (c.steps) out.push(`## ${c.steps.title}`, '', ...c.steps.items.map((item, i) => `${i + 1}. ${item}`), '');
  if (c.table) {
    const [corner, ...cols] = c.table.head;
    out.push(`## ${c.table.title}`, '', `| ${[corner, ...cols].map((h) => cell(h!)).join(' | ')} |`, `| ${c.table.head.map(() => '---').join(' | ')} |`);
    for (const row of c.table.rows) out.push(`| ${row.map(cell).join(' | ')} |`);
    out.push('');
  }
  if (c.notes.length) out.push('## Good to know', '', ...c.notes.map((n) => `- ${n}`), '');
  if (c.faq.length) {
    out.push('## Frequently asked questions', '');
    for (const f of c.faq) out.push(`### ${f.q}`, '', f.a, '');
  }
  if (c.sources?.length) out.push('## Sources', '', ...c.sources.map((s) => `- [${s.label}](${s.url}) (${s.publisher})`), '');
  for (const group of c.links) out.push(`## ${group.title}`, '', ...group.items.map((l) => `- ${link(l)}`), '');
  out.push(`Updated ${longDate(c.updated)}.`);
  return `${out.join('\n')}\n`;
}

/**
 * Real visitors' conversions on the live server ('ck-analytics pairs', server time by pair, 2026-11-22): the median and
 * 90th percentile of the time the server spent, upload not included. Only pairs with at least 10 timed conversions.
 */
const MEASURED_SPEEDS: Readonly<Record<string, { count: number; median: number; p90: number; mb: number }>> = {
  'ppsx:pdf': { count: 50, median: 7.4, p90: 12.5, mb: 0.2 },
  'cr2:jpg': { count: 35, median: 4.2, p90: 4.4, mb: 26.4 },
  'key:pptx': { count: 25, median: 3.4, p90: 5.7, mb: 1.2 },
  'html:epub': { count: 22, median: 2.4, p90: 6.9, mb: 0.4 },
  'xps:pdf': { count: 12, median: 0.3, p90: 0.3, mb: 0.1 },
  'pef:png': { count: 12, median: 31.5, p90: 38.3, mb: 19.7 },
};

/** "How long does it take?", from real conversions on our server; null where too few were timed. F and T are the labels. */
export function measuredSpeed(from: string, to: string, F: string, T: string): string | null {
  const real = MEASURED_SPEEDS[`${from}:${to}`];
  if (!real) return null;
  const took = (n: number) => (n < 1 ? 'under a second' : `at most ${n} seconds`);
  return `On our server, half of the ${real.count} ${F} to ${T} conversions measured in November 2026 took ${took(real.median)}, and 9 in 10 took ${took(real.p90)} (typical file: ${real.mb < 1 ? 'under 1 MB' : `${real.mb} MB`}). Bigger files take longer, and uploading the file comes on top of that.`;
}
