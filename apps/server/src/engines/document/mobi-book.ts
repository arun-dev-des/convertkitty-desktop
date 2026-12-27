/**
 * A Mobipocket book (MOBI6, PRC, AZW) as a book of small pages, for calibre's EPUB writer. Such a book is one long HTML flow, and calibre's EPUB
 * step "Splitting markup on page breaks and flow limits" grows far faster than the book: a synthetic 4 MB PRC took 64 s, a 12 MB one was still
 * splitting after 500 s, and visitors' 6 MB and 16 MB PRCs ran out the 10-minute limit (ERR-0101; the same cause as ERR-0055 for text).
 * calibre's own options (--dont-split-on-page-breaks, --flow-size 0) did not help. So calibre first unpacks the book as an OEB folder (no split),
 * each HTML file larger than LARGE_PAGE_BYTES is cut here into pages of about PAGE_BYTES, the links, the table of contents and the guide are
 * pointed at the page that now holds each anchor, and calibre makes the EPUB from that folder's OPF.
 */
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

/** E-books that are one HTML flow (Mobipocket 6), and so are unpacked and cut before calibre writes an EPUB of them. */
export const SINGLE_FLOW_EBOOKS = ['mobi', 'prc', 'azw'];
/** A source smaller than this is converted directly: its flow is too short to stall calibre, and unpacking would only cost time. */
export const PRESPLIT_MIN_SOURCE_BYTES = 512 * 1024;
/** An HTML file of the unpacked book larger than this is cut into pages. */
export const LARGE_PAGE_BYTES = 1024 * 1024;
/** A page ends after the first block that closes outside everything but plain containers once it has this much markup… */
export const PAGE_BYTES = 150 * 1024;
/** …or after any tag once it has this much (markup nested so deep that no such block comes). */
export const MAX_PAGE_BYTES = 600 * 1024;

/** Elements a page may be cut inside of: they are closed at the end of the page and opened again (without their id) on the next. */
const CONTAINERS = new Set(['div', 'section', 'article', 'blockquote', 'center', 'main', 'aside', 'header', 'footer', 'nav']);
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
const TOKEN = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<[^>]*>/g;

type Open = { name: string; tag: string };

/** The tag again, without the attributes that must stay unique (id, name), for opening it once more on the next page. */
const reopen = (tag: string) => tag.replace(/\s(?:id|name)\s*=\s*("[^"]*"|'[^']*')/gi, '');

/**
 * The inside of a body cut into pages. Each page is well formed: elements still open at a cut are closed at its end and opened again at the start
 * of the next page. Returns the pages' markup.
 */
export function cutBody(body: string, pageBytes = PAGE_BYTES, maxPageBytes = MAX_PAGE_BYTES): string[] {
  const pages: string[] = [];
  const stack: Open[] = [];
  let start = 0; // where the current page's markup starts in `body`
  let prefix = ''; // tags opened again at the start of the current page
  TOKEN.lastIndex = 0;
  for (let m = TOKEN.exec(body); m; m = TOKEN.exec(body)) {
    const token = m[0];
    const end = m.index + token.length;
    let closedBlock = false;
    if (token.startsWith('</')) {
      const name = token.slice(2).replace(/[\s>].*$/s, '').toLowerCase();
      const at = stack.map((o) => o.name).lastIndexOf(name);
      if (at >= 0) stack.length = at;
      closedBlock = true;
    } else if (!token.startsWith('<!') && !token.startsWith('<?')) {
      const name = /^<([^\s/>]+)/.exec(token)?.[1]?.toLowerCase() ?? '';
      if (!name) continue;
      const selfClosed = /\/\s*>$/.test(token) || VOID.has(name);
      if (!selfClosed) {
        stack.push({ name, tag: token });
        if (name === 'script' || name === 'style') {
          // Their content is not markup: skip to the end tag.
          const close = body.toLowerCase().indexOf(`</${name}`, end);
          TOKEN.lastIndex = close < 0 ? body.length : close;
        }
        continue;
      }
      closedBlock = name === 'hr';
    } else continue;
    const bytes = end - start + prefix.length;
    const plain = stack.every((o) => CONTAINERS.has(o.name));
    const onlyEndTags = /^(?:\s|<\/[^>]*>)*$/.test(body.slice(start, end));
    if (!onlyEndTags && ((closedBlock && plain && bytes >= pageBytes) || bytes >= maxPageBytes)) {
      const closing = stack.map((o) => `</${o.name}>`).reverse().join('');
      pages.push(prefix + body.slice(start, end) + closing);
      prefix = stack.map((o) => reopen(o.tag)).join('');
      start = end;
    }
  }
  const rest = body.slice(start);
  // Only the end tags of what the last page already closed: nothing to make a page of.
  if (pages.length && /^(?:\s|<\/[^>]*>|<!--[\s\S]*?-->)*$/.test(rest)) return pages;
  pages.push(prefix + rest);
  return pages;
}

const attr = (tag: string, name: string) => new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag)?.slice(1).find((v) => v !== undefined);
const ids = (markup: string) => [...markup.matchAll(/<[^!?/][^>]*?\s(?:id|name)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)].map((m) => m[1] ?? m[2]!);
const XHTML = /^(application\/xhtml\+xml|text\/html)$/i;

/**
 * Cuts every HTML file of the unpacked book (an OEB folder with its OPF) that is larger than LARGE_PAGE_BYTES into pages, and rewrites the OPF, the
 * NCX and the links of every HTML file to match. The first page keeps the file's name; the others follow it in the spine. Returns the OPF to give
 * calibre, or null when nothing needed cutting (the original is then converted as it is).
 */
export async function presplitBook(opfPath: string, pageBytes = PAGE_BYTES, largeBytes = LARGE_PAGE_BYTES): Promise<string | null> {
  const root = path.dirname(opfPath);
  let opf = await readFile(opfPath, 'utf8');
  const items = [...opf.matchAll(/<(?:opf:)?item\b[^>]*>/g)].map((m) => ({ tag: m[0], id: attr(m[0], 'id') ?? '', href: attr(m[0], 'href') ?? '', type: attr(m[0], 'media-type') ?? '' }));
  const file = (href: string, from = root) => path.resolve(from, decodeURIComponent(href.split('#')[0]!));
  const html = items.filter((i) => XHTML.test(i.type) && i.href);
  const texts = new Map<string, string>();
  for (const i of html) texts.set(file(i.href), await readFile(file(i.href), 'utf8'));

  /** For each cut file: anchor → the name of the page holding it (pages after the first). */
  const moved = new Map<string, Map<string, string>>();
  const pageNames = new Map<string, string[]>();
  for (const item of html) {
    const full = file(item.href);
    const text = texts.get(full)!;
    if (Buffer.byteLength(text) <= largeBytes) continue;
    const open = /<body\b[^>]*>/i.exec(text);
    const close = text.toLowerCase().lastIndexOf('</body>');
    if (!open || close < open.index) continue;
    const head = text.slice(0, open.index);
    const bodyTag = open[0];
    const pages = cutBody(text.slice(open.index + bodyTag.length, close), pageBytes);
    if (pages.length < 2) continue;
    const tail = text.slice(close);
    const base = path.basename(full).replace(/\.[^.]+$/, '');
    const ext = path.extname(full) || '.html';
    const names = pages.map((_, n) => (n === 0 ? path.basename(full) : `${base}-page-${String(n).padStart(4, '0')}${ext}`));
    const anchors = new Map<string, string>();
    pages.forEach((p, n) => ids(p).forEach((id) => anchors.has(id) || anchors.set(id, names[n]!)));
    moved.set(full, anchors);
    pageNames.set(full, names);
    pages.forEach((p, n) => texts.set(path.join(path.dirname(full), names[n]!), head + (n === 0 ? bodyTag : reopen(bodyTag)) + p + tail));
  }
  if (!moved.size) return null;

  /** A link from a file in `fromDir` to a cut file, pointed at the page that holds its anchor. Other links are left as they are. */
  const relink = (href: string, fromDir: string, self?: { file: string }) => {
    if (/^[a-z][a-z0-9+.-]*:/i.test(href)) return href;
    const hash = href.indexOf('#');
    if (hash < 0) return href;
    const anchor = decodeURIComponent(href.slice(hash + 1));
    const target = hash === 0 && self ? self.file : file(href, fromDir);
    const page = moved.get(target)?.get(anchor);
    if (!page) return href;
    const rel = path.relative(fromDir, path.join(path.dirname(target), page)).split(path.sep).join('/');
    return `${encodeURI(rel)}#${href.slice(hash + 1)}`;
  };
  const relinkMarkup = (markup: string, fromDir: string, self?: { file: string }) =>
    markup.replace(/(\s(?:href|src)\s*=\s*)("([^"]*)"|'([^']*)')/gi, (all, lead: string, _q, d?: string, s?: string) => {
      const href = (d ?? s)!.replace(/&amp;/g, '&');
      const next = relink(href, fromDir, self);
      return next === href ? all : `${lead}"${next.replace(/&/g, '&amp;')}"`;
    });

  // Every HTML file (the pages too): its own "#anchor" links and links into cut files.
  const owner = new Map<string, string>();
  for (const [full, names] of pageNames) for (const n of names) owner.set(path.join(path.dirname(full), n), full);
  for (const [full, text] of texts) {
    const next = relinkMarkup(text, path.dirname(full), { file: owner.get(full) ?? full });
    await writeFile(full, next);
  }

  // The NCX (and any other XML in the manifest that points into the book): src/href to anchors in cut files.
  for (const item of items.filter((i) => /x-dtbncx\+xml/i.test(i.type))) {
    const full = file(item.href);
    await writeFile(full, relinkMarkup(await readFile(full, 'utf8'), path.dirname(full)));
  }

  // The OPF: the new pages in the manifest after their file, and in the spine after it; the guide pointed at the right pages.
  for (const item of html) {
    const full = file(item.href);
    const names = pageNames.get(full);
    if (!names) continue;
    const dir = path.posix.dirname(item.href);
    const href = (n: string) => (dir === '.' ? n : `${dir}/${n}`);
    const extra = names.slice(1).map((n, k) => ({ id: `${item.id}-page-${k + 1}`, href: href(n) }));
    opf = opf.replace(item.tag, item.tag + extra.map((e) => `\n    <item id="${e.id}" href="${encodeURI(e.href)}" media-type="${item.type}"/>`).join(''));
    const ref = new RegExp(`<(?:opf:)?itemref\\b[^>]*\\bidref\\s*=\\s*["']${item.id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["'][^>]*>`);
    opf = opf.replace(ref, (tag) => tag + extra.map((e) => `\n    <itemref idref="${e.id}"/>`).join(''));
  }
  opf = opf.replace(/<guide\b[\s\S]*?<\/guide>/i, (guide) => relinkMarkup(guide, root));
  await writeFile(opfPath, opf);
  return opfPath;
}
