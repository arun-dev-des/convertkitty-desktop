import { CLIENT_MAX_BYTES } from './route.ts';
import { outputsFor } from './catalog.ts';
import { getImageFormat } from './images.ts';
import { aboutImageFormat } from './content-images.ts';
import { an, freeAnswer, size, type ContentLimits, type ContentLink, type PageContent } from './content.ts';
import { converterPath, type ConverterPage } from './pages.ts';
import { VIEWERS, VIEWER_OUTPUTS, viewerPageOf } from './viewers.ts';

/** The words of the View section: `/view` and each format's viewer (`/view-heic`). */

/** When the View section was added. */
export const VIEW_UPDATED = '2026-11-02';

const label = (id: string) => getImageFormat(id)?.label ?? id.toUpperCase();
/** "HEIC (iPhone photo)": the label, with the description when it adds something. */
const named = (id: string) => {
  const d = getImageFormat(id)?.description;
  return d && !d.toLowerCase().startsWith(label(id).toLowerCase()) ? `${label(id)} (${d})` : label(id);
};
const OUTPUT_LIST = 'JPG, PNG, WebP, AVIF, TIFF or PDF';
export const VIEW_HUB: ConverterPage = { from: null, to: null, view: true };
const viewerPage = (id: string): ConverterPage => ({ from: id, to: null, view: true });
const HOME: ContentLink = { label: 'Home', path: '/' };

export function isViewPage(page: ConverterPage): boolean {
  return !!page.view;
}

/** Title and description for search results. */
export function viewMeta(page: ConverterPage): { title: string; description: string } {
  if (!page.from) {
    return {
      title: 'File Viewer: Open HEIC, PSD and RAW Files Online | ConvertKitty',
      description: `Open pictures your device can't: HEIC, PSD, camera RAW, TIFF, WebP and ${VIEWERS.length - 5} more. See them at once, then rotate, crop or resize them and download.`,
    };
  }
  const v = viewerPageOf(page.from);
  const L = label(page.from);
  return {
    title: `${L} Viewer: Open ${L} Files Online | ConvertKitty`,
    description:
      v?.where === 'server'
        ? `Open ${named(page.from)} camera RAW files online, free: developed on our server, then rotate, crop or resize them and download as JPG, PNG or TIFF.`
        : `Open ${named(page.from)} files online and see them right away: nothing is uploaded. Rotate, crop or resize them and download as JPG, PNG or WebP.`,
  };
}

export function viewHeroText(page: ConverterPage): { title: string; text: string } {
  if (!page.from) {
    return { title: 'File Viewer', text: "Open pictures your device can't: HEIC, Photoshop, camera RAW and more. See them at once, adjust them, and download them in the format you want." };
  }
  const L = label(page.from);
  return {
    title: `${L} Viewer`,
    text:
      viewerPageOf(page.from)?.where === 'server'
        ? `Drop ${an(L)} file to see it. Our server develops the RAW picture once; turning, cropping and downloading happen in your browser.`
        : `Drop ${an(L)} file to see it right away. It opens in your browser: nothing is uploaded.`,
  };
}

export function viewPageContent(page: ConverterPage, limits: ContentLimits = {}): PageContent {
  const hero = viewHeroText(page);
  const base = { title: hero.title, heroText: hero.text, updated: VIEW_UPDATED };
  const others = (except: string | null) => VIEWERS.filter((v) => v.id !== except);
  if (!page.from) {
    const pictures = VIEWERS.filter((v) => v.kind === 'picture');
    const raws = VIEWERS.filter((v) => v.kind === 'raw');
    return {
      ...base,
      breadcrumbs: [HOME, { label: 'File Viewer', path: converterPath(VIEW_HUB) }],
      lead: `ConvertKitty's file viewer opens pictures that phones, Windows and common apps often can't: iPhone HEIC photos, Photoshop and GIMP files, camera RAW, TIFF, WebP, AVIF and more, ${VIEWERS.length} formats in all. Most open right in your browser, so nothing is uploaded. You can turn, mirror and crop the picture, resize it, set its quality or a file size, remove its location and camera data, and download it as ${OUTPUT_LIST}.`,
      formats: [],
      steps: {
        title: 'How to open a file',
        items: [
          'Click Select File, or drop the file anywhere on this page.',
          'It opens at once. Camera RAW files are developed on our server first, which takes a moment.',
          'Turn, crop or resize it if you like, pick the format, and click Download.',
        ],
      },
      table: null,
      notes: ['Archives (ZIP, RAR, 7Z and more) are opened on the extraction pages: see what is inside and save single files.'],
      faq: [
        { q: 'What can the file viewer open?', a: `Pictures your device may not open on its own: ${pictures.map((v) => label(v.id)).join(', ')}, and camera RAW files from ${raws.length} kinds of camera (${raws.slice(0, 6).map((v) => label(v.id)).join(', ')} and more).` },
        { q: 'Are my files uploaded?', a: `No, apart from camera RAW. Pictures up to ${size(CLIENT_MAX_BYTES)} open in your browser and never leave your device. Camera RAW files are developed on our server (over an encrypted connection, deleted 72 hours later), and everything after that happens in your browser.` },
        { q: 'Is the viewer free?', a: `Yes. Opening and adjusting files in your browser is free. ${freeAnswer(limits)}` },
        { q: 'Can I save the picture in another format?', a: `Yes. After adjusting it, pick ${OUTPUT_LIST} and click Download. For more formats, use the converter.` },
      ],
      links: [
        { title: 'Picture viewers', items: pictures.map((v) => ({ label: `${label(v.id)} Viewer`, path: converterPath(viewerPage(v.id)) })) },
        { title: 'Camera RAW viewers', items: raws.map((v) => ({ label: `${label(v.id)} Viewer`, path: converterPath(viewerPage(v.id)) })) },
        { title: 'Archives', items: [{ label: 'Extract files from an archive', path: converterPath({ from: null, to: null, extract: true }) }] },
      ],
    };
  }

  const id = page.from;
  const v = viewerPageOf(id);
  const L = label(id);
  const raw = v?.where === 'server';
  const where = raw
    ? 'the RAW picture is developed on our server, and everything after that happens in your browser'
    : 'it opens right in your browser, so the file never leaves your device';
  const conversions = outputsFor(id)
    .filter((to) => (VIEWER_OUTPUTS as readonly string[]).includes(to) || ['bmp', 'gif'].includes(to))
    .slice(0, 8);
  return {
    ...base,
    breadcrumbs: [HOME, { label: 'File Viewer', path: converterPath(VIEW_HUB) }, { label: `${L} Viewer`, path: converterPath(page) }],
    lead: `ConvertKitty's ${L} viewer opens ${named(id)} files online, for free: ${where}. You can turn, mirror and crop the picture, resize it, set its quality or a file size, remove its location and camera data, and download it as ${OUTPUT_LIST}.`,
    formats: [{ id, label: L, description: getImageFormat(id)?.description ?? id, about: aboutImageFormat(id), path: converterPath({ from: id, to: null }) }],
    steps: {
      title: `How to open ${an(L)} file`,
      items: [
        `Click Select File, or drop the ${L} file anywhere on this page.`,
        raw ? 'Our server develops the RAW picture (it takes a few seconds); then it shows here.' : 'It shows at once, with its size, camera and date when the file has them.',
        'Turn, crop or resize it if you like, pick the format, and click Download.',
      ],
    },
    table: null,
    notes: raw ? [] : ['Photos from phones often record where they were taken. The viewer shows it when the file has it, and one tick removes it, with the camera details, from the file you download.'],
    faq: [
      { q: `How do I open ${an(L)} file?`, a: `Drop it on this page. ${raw ? `Our server develops it, and it shows here in a few seconds.` : 'It opens in your browser at once, with no app to install.'} You can then save it as ${OUTPUT_LIST}.` },
      {
        q: `Is my ${L} file uploaded?`,
        a: raw
          ? `Yes, once: your browser can't develop camera RAW, so our server does, over an encrypted connection, and deletes the file 72 hours later. Turning, cropping and downloading then happen in your browser.`
          : `No. Files up to ${size(CLIENT_MAX_BYTES)} open in your browser and never leave your device.`,
      },
      { q: `Is the ${L} viewer free?`, a: raw ? `${freeAnswer(limits)} The file is developed on our server first; turning, cropping and downloading then happen in your browser.` : 'Yes, completely free: opening, adjusting and downloading happen in your browser, with no account and no sign-up.' },
      { q: 'Can I change the picture before downloading it?', a: 'Yes: turn and mirror it, crop it, resize it, set the quality or aim for a file size (for example under 500 KB), and remove its location and camera data.' },
      { q: 'Does it show where the photo was taken?', a: 'When the file records it, yes: the viewer shows the place as coordinates, read on your device. Tick "Remove location and camera data" to leave it out of the file you download.' },
      { q: 'Does it work on my phone?', a: 'Yes. The viewer works in any modern browser, on a computer or a phone.' },
    ],
    links: [
      { title: `Convert ${L}`, items: [{ label: `${L} Converter`, path: converterPath({ from: id, to: null }) }, ...conversions.map((to) => ({ label: `${L} to ${to.toUpperCase()} Converter`, path: converterPath({ from: id, to }) }))] },
      { title: 'Other viewers', items: [{ label: 'File Viewer', path: converterPath(VIEW_HUB) }, ...others(id).slice(0, 15).map((o) => ({ label: `${label(o.id)} Viewer`, path: converterPath(viewerPage(o.id)) }))] },
    ],
  };
}

/** Converter pages about a format that has a viewer point to it: the visitor may only want to look at the file. */
export function viewerLinkFor(page: ConverterPage): { title: string; items: ContentLink[] } | null {
  if (page.view || page.extract || page.home) return null;
  if (page.hub === 'image') return { title: 'Just want to look at a file?', items: [{ label: 'File Viewer', path: converterPath(VIEW_HUB) }] };
  const v = viewerPageOf(page.from);
  if (!v) return null;
  return { title: 'Just want to look at it?', items: [{ label: `${label(v.id)} Viewer`, path: converterPath(viewerPage(v.id)) }] };
}

