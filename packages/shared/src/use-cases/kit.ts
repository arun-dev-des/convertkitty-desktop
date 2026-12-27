import { converterPath, converterTitle } from '../pages.ts';
import type { ContentLimits, ContentLink, PageContent } from '../content.ts';

/** What every use-case page is made of (the pages are in this folder, one file each; the list is in ../use-cases.ts). */
export interface UseCase {
  /** The address: `/use-cases/<slug>`. The words people search with, e.g. `epub-to-kindle`. */
  slug: string;
  /** Search result title (60 characters at most) and description (160 at most). */
  title: string;
  description: string;
  /** The page's heading: the question as people ask it. */
  heading: string;
  /** Under the heading, next to the converter. */
  heroText: string;
  /** The name in menus, cards and breadcrumbs. */
  name: string;
  /** One line for the overview card, and for the link from the converter pages it belongs to. */
  summary: string;
  /** The conversion the converter starts with; `to` is null for the extractor and the viewer. */
  from: string | null;
  to: string | null;
  /** What sits at the top of the page: the converter (the default), the archive extractor or the file viewer. */
  tool?: 'convert' | 'extract' | 'view';
  /**
   * The converter pages that link here ("Guide: …"): pairs as `from>to`, a format's page as its id, an output's page as `>to`, an extraction or viewer page as `extract:rar` or `view:psd`. A page links only
   * to guides about what that page converts.
   */
  linkedFrom: string[];
  updated: string;
  content: (limits: ContentLimits) => Omit<PageContent, 'title' | 'heroText' | 'breadcrumbs' | 'updated'>;
}

/** A link to a converter page, for a page's link lists. */
export const pair = (from: string, to: string): ContentLink => ({ label: converterTitle({ from, to }) ?? `${from} to ${to}`, path: converterPath({ from, to }) });
/** A converter link inside section text: `[EPUB to AZW3](/epub-to-azw3)`. */
export const link = (from: string, to: string, label?: string) => `[${label ?? `${from.toUpperCase()} to ${to.toUpperCase()}`}](${converterPath({ from, to })})`;
/** "0.2 MB", "24.9 MB". */
export const mb = (bytes: number) => (bytes < 100_000 ? `${Math.max(1, Math.round(bytes / 1000))} KB` : `${(bytes / 1_000_000).toFixed(1)} MB`);
/** "1.7 s". */
export const seconds = (ms: number) => (ms < 1000 ? `${(ms / 1000).toFixed(2)} s` : `${(ms / 1000).toFixed(1)} s`);
/** The overview's address; pages link back to it. */
export const USE_CASES_PATH = '/use-cases';
