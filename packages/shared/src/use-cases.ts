import type { ContentLimits, ContentLink, PageContent } from './content.ts';
import { converterPath, type ConverterPage } from './pages.ts';
import { USE_CASES_PATH, type UseCase } from './use-cases/kit.ts';
import { EPUB_TO_KINDLE } from './use-cases/epub-to-kindle.ts';
import { OPEN_RAR_FILES } from './use-cases/open-rar-files.ts';
import { OPEN_HEIC_ON_WINDOWS } from './use-cases/open-heic-on-windows.ts';
import { LOGO_TO_VECTOR } from './use-cases/logo-to-vector.ts';
import { OPEN_DMG_ON_WINDOWS } from './use-cases/open-dmg-on-windows.ts';
import { OPEN_PSD_WITHOUT_PHOTOSHOP } from './use-cases/open-psd-without-photoshop.ts';
import { OPEN_PAGES_ON_WINDOWS } from './use-cases/open-pages-on-windows.ts';
import { IMAGE_TO_DXF } from './use-cases/image-to-dxf.ts';
import { BATCH_RAW_TO_JPG } from './use-cases/batch-raw-to-jpg.ts';
import { VECTOR_IN_WORD_POWERPOINT } from './use-cases/vector-in-word-powerpoint.ts';
import { OPEN_XCF_WITHOUT_GIMP } from './use-cases/open-xcf-without-gimp.ts';
import { REDUCE_PHOTO_SIZE_IN_KB } from './use-cases/reduce-photo-size-in-kb.ts';

export { USE_CASES_PATH, type UseCase };

/**
 * Use-case pages (`/use-cases`, `/use-cases/epub-to-kindle`): one page per job people come to do ("send an EPUB to my Kindle"), named in the words
 * they search with, with the converter set up for that job at the top and a full answer below. They are written by hand, one at a time: each page
 * must say something the pair pages can't (which way to choose, what goes wrong, what no tool can do, what we measured ourselves), never a
 * template with one word swapped. Every outside fact is checked against the source it cites. The plan, the research behind the wording and the
 * pages still to write are in docs/USE-CASES.md.
 */

/** Every use-case page, in the order the overview lists them. */
export const USE_CASES: readonly UseCase[] = [
  EPUB_TO_KINDLE, OPEN_RAR_FILES, OPEN_HEIC_ON_WINDOWS, LOGO_TO_VECTOR, OPEN_DMG_ON_WINDOWS, OPEN_PSD_WITHOUT_PHOTOSHOP, OPEN_PAGES_ON_WINDOWS,
  IMAGE_TO_DXF, BATCH_RAW_TO_JPG, VECTOR_IN_WORD_POWERPOINT, OPEN_XCF_WITHOUT_GIMP,
  REDUCE_PHOTO_SIZE_IN_KB,
];

/** The overview's own date; each page has its own. */
export const USE_CASES_UPDATED = '2026-11-08';
/** The overview goes into the sitemap once it lists enough pages to be worth a visit of its own. */
export const USE_CASE_HUB_MIN = 3;

export const USE_CASE_HUB: ConverterPage = { from: null, to: null, useCase: '' };
export const useCaseBySlug = (slug: string): UseCase | undefined => USE_CASES.find((u) => u.slug === slug);
/** The page of a use case: its converter starts at the use case's conversion. */
export const useCasePage = (u: UseCase): ConverterPage =>
  u.tool === 'extract'
    ? { from: u.from, to: null, extract: true, useCase: u.slug }
    : u.tool === 'view'
      ? { from: u.from, to: null, view: true, useCase: u.slug }
      : { from: u.from, to: u.to, useCase: u.slug };
export const isUseCasePage = (page: ConverterPage): boolean => page.useCase !== undefined;

/** The overview and every use case, for the sitemap and the links between pages. */
export function useCasePages(): ConverterPage[] {
  return [USE_CASE_HUB, ...USE_CASES.map(useCasePage)];
}

/** The key a converter page is listed under in `UseCase.linkedFrom`, or null for pages that never link to guides (home, hubs, extraction, viewers). */
function linkKey(page: ConverterPage): string | null {
  if (page.useCase !== undefined || page.home || page.hub) return null;
  if (page.extract || page.view) return page.from ? `${page.extract ? 'extract' : 'view'}:${page.from}` : null;
  if (page.from && page.to) return `${page.from}>${page.to}`;
  if (page.from) return page.from;
  if (page.to) return `>${page.to}`;
  return null;
}

/** The guides a converter page links to: the use cases about what it converts. */
export function useCaseLinksFor(page: ConverterPage): { title: string; items: ContentLink[] } | null {
  const key = linkKey(page);
  const guides = key ? USE_CASES.filter((u) => u.linkedFrom.includes(key)) : [];
  if (!guides.length) return null;
  return { title: 'Step-by-step guides', items: guides.map((u) => ({ label: u.name, path: converterPath(useCasePage(u)) })) };
}

export function useCaseMeta(page: ConverterPage): { title: string; description: string } {
  const u = page.useCase ? useCaseBySlug(page.useCase) : undefined;
  if (u) return { title: u.title, description: u.description };
  return {
    title: 'Use Cases: Get Files Onto Any Device or App | ConvertKitty',
    description: 'Step-by-step answers for the jobs people convert files for, such as sending e-books to a Kindle, with the right converter ready on each page.',
  };
}

export function useCaseHeroText(page: ConverterPage): { title: string; text: string } {
  const u = page.useCase ? useCaseBySlug(page.useCase) : undefined;
  if (u) return { title: u.heading, text: u.heroText };
  return { title: 'What do you need to do?', text: 'Pick the job, and get the whole answer: which way to do it, what to convert, and what to do when it goes wrong. Or drop a file to convert it now.' };
}

export function useCasePageContent(page: ConverterPage, limits: ContentLimits = {}): PageContent {
  const hero = useCaseHeroText(page);
  const crumbs: ContentLink[] = [{ label: 'Home', path: '/' }, { label: 'Use cases', path: USE_CASES_PATH }];
  const u = page.useCase ? useCaseBySlug(page.useCase) : undefined;
  if (u) {
    return { title: hero.title, heroText: hero.text, breadcrumbs: [...crumbs, { label: u.name, path: converterPath(page) }], updated: u.updated, ...u.content(limits) };
  }
  return {
    title: hero.title,
    heroText: hero.text,
    breadcrumbs: crumbs,
    lead: 'Each page answers one job people convert files for, in full: the ways to do it, which one to choose, the conversion it needs (with the converter ready at the top of the page), and the problems people run into.',
    formats: [],
    sections: USE_CASES.map((x) => ({ id: x.slug, title: x.name, paragraphs: [`${x.summary} [Read the answer](${converterPath(useCasePage(x))})`] })),
    steps: null,
    table: null,
    notes: [],
    faq: [],
    links: [{ title: 'Use cases', items: USE_CASES.map((x) => ({ label: x.name, path: converterPath(useCasePage(x)) })) }],
    updated: USE_CASES_UPDATED,
  };
}

/** For the sitemap: a use-case page's own date. */
export function useCaseUpdated(page: ConverterPage): string {
  return (page.useCase && useCaseBySlug(page.useCase)?.updated) || USE_CASES_UPDATED;
}
