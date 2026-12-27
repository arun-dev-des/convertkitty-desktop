import { BROWSER_IMAGE_READ, LIVE_IMAGE_INPUTS } from './catalog.ts';

/**
 * The View section (`/view`, `/view-heic`): open a file a device can't open, see it, adjust it, download it in another format. Phase 1 is
 * pictures (docs/VIEWER.md). Archives are viewed on the extraction pages, not here.
 *
 * Only formats people can't easily open get a page of their own (no `/view-jpg`: every device opens a JPG). The viewer itself opens any
 * picture the browser engine reads, so a JPG dropped on `/view` still works.
 */

export type ViewerKind = 'picture' | 'raw';

export interface Viewer {
  id: string;
  kind: ViewerKind;
  /** Where the file is opened: in the browser, or developed on our server first (camera RAW), after which all the rest is in the browser. */
  where: 'browser' | 'server';
}

/** Pictures with a viewer page that open in the browser: the formats phones, Windows or common apps often can't show. */
const BROWSER_PICTURES = ['heic', 'heif', 'webp', 'avif', 'jfif', 'tiff', 'psd', 'psb', 'xcf', 'tga', 'icns'] as const;

export const VIEWERS: readonly Viewer[] = [
  ...BROWSER_PICTURES.map((id) => ({ id, kind: 'picture' as const, where: 'browser' as const })),
  ...LIVE_IMAGE_INPUTS.filter((f) => f.group === 'raw').map((f) => ({ id: f.id, kind: 'raw' as const, where: 'server' as const })),
];

const BY_ID = new Map(VIEWERS.map((v) => [v.id, v]));

/** The format's viewer page, or null (`tif` shares TIFF's page). */
export const viewerPageOf = (id: string | null | undefined): Viewer | null => (id ? (BY_ID.get(id === 'tif' ? 'tiff' : id) ?? null) : null);

/** How the viewer opens a file of this format, page or no page: in the browser, on the server (camera RAW), or not at all. */
export function viewerFor(id: string | null | undefined): Viewer | null {
  if (!id) return null;
  const page = viewerPageOf(id);
  if (page) return page;
  if (BROWSER_IMAGE_READ.includes(id)) return { id, kind: 'picture', where: 'browser' };
  if (LIVE_IMAGE_INPUTS.some((f) => f.id === id && f.group === 'raw')) return { id, kind: 'raw', where: 'server' };
  return null;
}

/** What the viewer downloads pictures as, in the order the menu shows them. */
export const VIEWER_OUTPUTS = ['jpg', 'png', 'webp', 'avif', 'tiff', 'pdf'] as const;
export type ViewerOutput = (typeof VIEWER_OUTPUTS)[number];
/** The outputs whose quality can be chosen (and aimed at a file size). */
export const VIEWER_QUALITY_OUTPUTS: readonly string[] = ['jpg', 'webp', 'avif'];

/** The longest side of the picture the viewer shows while adjusting: the full-size file is made only for the download. */
export const VIEWER_PREVIEW_SIDE = 2048;
