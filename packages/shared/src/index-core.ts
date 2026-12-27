import { POPULAR_PAIRS } from './content.ts';
import { POPULAR_DOCUMENT_PAIRS } from './content-documents.ts';
import { POPULAR_IMAGE_PAIRS } from './content-images.ts';
import { converterPath, type ConverterPage } from './pages.ts';

/**
 * Which pages we ask Google to index. In October 2026 the site grew from 305 to about 2,280 pages in two weeks, and Google
 * dropped nearly all of it: on 13 Nov 2026 Search Console had 152 indexed, 715 "crawled - currently not indexed" (format
 * overviews and extraction pages among them) and 1,403 never fetched. No manual action, and the pages are technically
 * fine, so the reading is a site-wide quality call on a new domain whose pages are mostly one template.
 *
 * So Google is asked for the pages with something of their own: every overview, format, extraction, viewer and use-case
 * page, the popular pairs, and the pairs people searched for or converted (DEMAND_PAIRS). The other pair pages stay
 * live, linked, in llms.txt and in /sitemap-all.xml for Bing and the AI assistants (ChatGPT search reads Bing's index,
 * and that is where almost all visitors come from); only Google is told to leave them out (`googlebot` noindex).
 * Reopen them in batches once the core pages are indexed.
 */

/**
 * Pair pages with real demand, as of 13 Nov 2026: 3 or more Google impressions (or a click) in the 28 days to 10 Nov, or
 * at least one conversion since launch. Add pairs here as they earn it.
 */
export const DEMAND_PAIRS: ReadonlySet<string> = new Set([
  '7z-to-zip', 'ace-to-zip', 'ai-to-dxf', 'ai-to-emf', 'ai-to-eps', 'ai-to-svg', 'alz-to-7z', 'arc-to-zip', 'arw-to-jpg', 'avif-to-jpg',
  'avif-to-webp', 'azw3-to-pdf', 'bmp-to-ico', 'bmp-to-svg', 'cbr-to-epub', 'cbz-to-pdf', 'cdr-to-dxf', 'cdr-to-pdf', 'cdr-to-png', 'cdr-to-ps',
  'cr2-to-jpg', 'cr2-to-png', 'cr3-to-jpg', 'cr3-to-png', 'csv-to-jpg', 'dmg-to-tar', 'dmg-to-zip', 'dng-to-jpg', 'dng-to-png', 'doc-to-docx',
  'doc-to-png', 'docm-to-docx', 'docx-to-doc', 'docx-to-epub', 'docx-to-jpg', 'docx-to-md', 'docx-to-odt', 'docx-to-pdf', 'docx-to-png',
  'docx-to-txt', 'emf-to-wmf', 'eot-to-ttf', 'eps-to-jpg', 'eps-to-pdf', 'eps-to-svg', 'epub-to-azw3', 'epub-to-pdb', 'epub-to-pdf', 'et-to-xls',
  'et-to-xlsx', 'gif-to-avi', 'gif-to-ico', 'gif-to-jpg', 'gif-to-mov', 'gif-to-mp3', 'gif-to-mp4', 'gif-to-ps', 'gif-to-psd', 'gif-to-webm',
  'gz-to-tar.gz', 'gz-to-zip', 'heic-to-ico', 'heic-to-jpg', 'heic-to-png', 'heic-to-tiff', 'html-to-jpg', 'html-to-png', 'html-to-txt', 'hwp-to-odt',
  'hwp-to-png', 'icns-to-png', 'ico-to-bmp', 'ico-to-jpg', 'ico-to-tiff', 'img-to-tar', 'img-to-tar.gz', 'img-to-zip', 'iso-to-7z', 'iso-to-zip',
  'jar-to-zip', 'jfif-to-ico', 'jpeg-to-eps', 'jpeg-to-gif', 'jpeg-to-jpg', 'jpeg-to-png', 'jpg-to-bmp', 'jpg-to-eps', 'jpg-to-gif', 'jpg-to-ico',
  'jpg-to-png', 'jpg-to-ps', 'jpg-to-psd', 'jpg-to-svg', 'jpg-to-tiff', 'key-to-pdf', 'key-to-ppt', 'key-to-pptx', 'lit-to-pdf', 'lzma-to-zip',
  'md-to-doc', 'md-to-docx', 'md-to-html', 'md-to-pdf', 'md-to-png', 'mobi-to-epub', 'mobi-to-pdf', 'mos-to-png', 'mov-to-wmv', 'mp3-to-m4a',
  'mp3-to-wav', 'mp4-to-wmv', 'mpg-to-mov', 'nef-to-jpg', 'nef-to-png', 'odg-to-jpg', 'odg-to-pdf', 'ogv-to-wav', 'otf-to-ttf', 'pages-to-doc',
  'pages-to-docx', 'pages-to-png', 'pdb-to-epub', 'pdf-to-azw3', 'pdf-to-doc', 'pdf-to-docx', 'pdf-to-dxf', 'pdf-to-eps', 'pdf-to-epub', 'pdf-to-gif',
  'pdf-to-jpg', 'pdf-to-png', 'pdf-to-pptx', 'pdf-to-rtf', 'pdf-to-svg', 'pdf-to-tiff', 'pdf-to-txt', 'pef-to-jpg', 'png-to-bmp', 'png-to-eps',
  'png-to-gif', 'png-to-icns', 'png-to-jpg', 'png-to-ps', 'png-to-psd', 'png-to-tiff', 'ppm-to-jpg', 'ppsx-to-pdf', 'ppt-to-pdf', 'ppt-to-pptx',
  'pptx-to-pdf', 'pptx-to-png', 'pptx-to-ppt', 'ps-to-eps', 'ps-to-pdf', 'ps-to-png', 'ps-to-psd', 'ps-to-svg', 'psb-to-jpg', 'psb-to-pdf',
  'psd-to-bmp', 'psd-to-gif', 'psd-to-ico', 'psd-to-jpg', 'psd-to-pdf', 'psd-to-ps', 'psd-to-tiff', 'psd-to-webp', 'rar-to-7z', 'rar-to-zip',
  'raw-to-png', 'rtf-to-html', 'rtf-to-jpg', 'rtf-to-md', 'rtf-to-png', 'svg-to-emf', 'svg-to-eps', 'svg-to-jpg', 'svg-to-pdf', 'svg-to-wmf',
  'swf-to-gif', 'tar.gz-to-7z', 'tar.gz-to-zip', 'tar.xz-to-zip', 'tga-to-bmp', 'tgz-to-zip', 'tif-to-jpg', 'tif-to-png', 'tiff-to-png', 'tiff-to-ps',
  'tiff-to-psd', 'txt-to-doc', 'txt-to-docx', 'txt-to-epub', 'txt-to-jpg', 'tz-to-zip', 'vsd-to-dxf', 'vsd-to-pdf', 'wav-to-flac', 'webp-to-avif',
  'webp-to-eps', 'webp-to-ico', 'webp-to-jpg', 'webp-to-png', 'webp-to-ps', 'webp-to-psd', 'webp-to-tiff', 'webp-to-wav', 'webp-to-webm',
  'wpd-to-doc', 'wpd-to-docx', 'wpd-to-jpg', 'wps-to-doc', 'wps-to-jpg', 'wps-to-pdf', 'x3f-to-psd', 'xcf-to-jpg', 'xcf-to-pdf', 'xcf-to-png',
  'xlsx-to-png', 'xps-to-pdf', 'z-to-7z', 'z-to-zip', 'zip-to-7z', 'zip-to-rar', 'zip-to-tar', 'zip-to-tar.gz', 'zip-to-tar.xz',
]);

const popular = new Set([...POPULAR_PAIRS, ...POPULAR_IMAGE_PAIRS, ...POPULAR_DOCUMENT_PAIRS].map(([from, to]) => `${from}-to-${to}`));

/** Whether a page is one we ask Google to index (see above). Everything that is not a plain pair page is. */
export function isGoogleIndexed(page: ConverterPage): boolean {
  const pair = page.from && page.to && page.useCase === undefined && !page.view && !page.extract && !page.hub && !page.home;
  if (!pair) return true;
  const slug = converterPath(page).slice(1);
  return popular.has(slug) || DEMAND_PAIRS.has(slug);
}
