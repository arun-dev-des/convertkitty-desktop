import { CLIENT_MAX_BYTES } from '../route.ts';
import { size, type ContentSection } from '../content.ts';
import { converterPath } from '../pages.ts';
import { USE_CASES_PATH, link, pair, seconds, type UseCase } from './kit.ts';

const ADOBE_FORMATS = 'https://helpx.adobe.com/photoshop/using/supported-file-formats.html';
const ADOBE_RECOVERY = 'https://helpx.adobe.com/photoshop/kb/file-recovery-photoshop.html';

/**
 * Six PSD and two PSB files from the real-file collection (psd-tools' and Pillow's test files: one and two layers, 32 bits per channel, an
 * emoji layer name, a smart object, layer comps, masks) converted to PNG together on /psd-to-png in Chrome on 8 November 2026, in the browser:
 * 3.9 s for all eight. The one whose picture has see-through pixels gave a PNG with transparency; the others have none.
 */
const PSD_TEST: ReadonlyArray<readonly [file: string, result: string]> = [
  ['PSD with one layer', 'Converted'],
  ['PSD with two layers', 'Converted, layers flattened'],
  ['PSD with 32 bits per channel (HDR)', 'Converted'],
  ['PSD with a transparent background', 'Converted, transparency kept'],
  ['PSD with an emoji in a layer name', 'Converted'],
  ['PSD with a smart object', 'Converted'],
  ['PSB (large document) with layer comps', 'Converted'],
  ['PSB with layer masks, 640 × 1136', 'Converted'],
];
const PSD_TEST_MS = 3_895;

export const OPEN_PSD_WITHOUT_PHOTOSHOP: UseCase = {
  slug: 'open-psd-without-photoshop',
  title: 'Open a PSD Without Photoshop: Free PSD Viewer | ConvertKitty',
  description: 'Open a Photoshop PSD or PSB file without Photoshop, free, in your browser: see it, then save it as PNG, JPG or PDF. When you need layers, and what to use then.',
  heading: 'How do I open a PSD file without Photoshop?',
  heroText: 'Drop the PSD here to see it right away, in your browser, with nothing uploaded and nothing to install. Turn or crop it if you like, then save it as PNG, JPG or PDF.',
  name: 'Open a PSD file without Photoshop',
  summary: 'See a Photoshop file in your browser and save it as PNG, JPG or PDF; what happens to the layers, and the free editors to use when you need them.',
  from: 'psd',
  to: null,
  tool: 'view',
  linkedFrom: ['view:psd', 'view:psb', 'psd>png', 'psd>jpg', 'psd>pdf', 'psd>webp', 'psb>png', 'psb>jpg', 'psb>pdf', 'psd', 'psb'],
  updated: '2026-11-08',
  content: () => {
    const browser = size(CLIENT_MAX_BYTES);
    const sections: ContentSection[] = [
      {
        id: 'what-you-need',
        title: 'Do you need to see it, or to edit it?',
        paragraphs: [
          'A PSD is Photoshop’s working file: layers, masks, text and effects, plus (usually) a finished, flattened copy of the picture. What you want to do with it decides the tool:',
        ],
        table: {
          head: ['You want to', 'Use', 'Cost'],
          rows: [
            ['See the picture, share it, print it', 'The viewer on this page, or convert to PNG, JPG or PDF', 'Free, in your browser'],
            ['Use it on a website or in a document', `${link('psd', 'png', 'PSD to PNG')} (keeps transparency) or ${link('psd', 'jpg', 'PSD to JPG')} (smaller)`, 'Free'],
            ['Edit the layers, text or effects', 'Photopea (in the browser) or GIMP (free app)', 'Free; Photopea shows ads'],
            ['Edit it exactly as the designer made it', 'Adobe Photoshop', 'Subscription'],
          ],
        },
      },
      {
        id: 'view',
        title: 'Open a PSD in your browser',
        list: {
          ordered: true,
          items: [
            'Drop the PSD (or PSB) at the top of this page, or click Select File. It opens at once.',
            'Turn, mirror or crop it if you need to, or resize it.',
            'Pick PNG, JPG, WebP or PDF and click **Download**.',
          ],
        },
        tip: `PSD files up to ${browser} open in your browser and are never uploaded, so a design you haven’t published yet stays private.`,
      },
      {
        id: 'layers',
        title: 'What happens to the layers?',
        paragraphs: [
          'They are flattened: you get the picture exactly as all its visible layers look together, the way Photoshop shows it, as one image. Hidden layers stay hidden, and text becomes part of the picture.',
          'To get each layer out separately, or to change the text, open the PSD in **Photopea** (free, in the browser, close to Photoshop) or **GIMP** (a free app for Windows, Mac and Linux, which opens PSD layers but may change layer effects and text).',
        ],
      },
      {
        id: 'blank',
        title: 'Why a PSD can look blank or wrong outside Photoshop',
        paragraphs: [
          `Photoshop can save a flattened copy of the picture inside the PSD, so other programs can show it without understanding every layer. Adobe calls the option **Maximize PSD and PSB File Compatibility** (Edit → Preferences → File Handling on Windows, Photoshop → Settings → File Handling on a Mac), and explains that it lets other applications read the file ([Adobe Help](${ADOBE_FORMATS})).`,
          'If the PSD was saved with that option set to **Never**, it holds only the layers and no finished picture. Programs other than Photoshop, ConvertKitty included, then show a blank or incomplete picture. The fix is on the designer’s side: open the PSD in Photoshop, set the option to Always, and save it again. Photopea can also rebuild the picture from the layers.',
        ],
      },
      {
        id: 'png-or-jpg',
        title: 'PNG, JPG or PDF?',
        table: {
          head: ['Save as', 'Best for', 'Good to know'],
          rows: [
            [link('psd', 'png', 'PNG'), 'Logos, graphics, anything with a transparent background', 'Keeps transparency and every detail'],
            [link('psd', 'jpg', 'JPG'), 'Photos, email, websites', 'Much smaller; no transparency (white background)'],
            [link('psd', 'pdf', 'PDF'), 'Printing, sending for approval', 'One page with the picture'],
            [link('psd', 'webp', 'WebP'), 'Websites', 'Small, with transparency'],
          ],
        },
      },
      {
        id: 'our-test',
        title: 'We tested it: eight real Photoshop files',
        paragraphs: [
          `We converted six PSD and two PSB files to PNG together, in Chrome on a laptop: files with one or several layers, 32 bits per channel, a smart object, layer comps and masks. All eight were converted in the browser in ${seconds(PSD_TEST_MS)} in all. The one with a transparent background gave a transparent PNG.`,
        ],
        table: {
          head: ['Photoshop file', 'Result'],
          rows: PSD_TEST.map(([file, result]) => [file, result]),
        },
        tip: 'Tested on 8 November 2026 with the test files of the psd-tools and Pillow projects. A large PSD of many megabytes takes a few seconds longer.',
      },
      {
        id: 'psb',
        title: 'PSB: Photoshop’s large documents',
        paragraphs: [
          'A PSB is a PSD for very large pictures: over 30,000 pixels on a side or over 2 GB. ConvertKitty opens PSB files the same way. Very large canvases (hundreds of megabytes, tens of thousands of pixels) can be too big to open in a browser or to convert at all; in that case, ask for a smaller export.',
        ],
      },
    ];

    return {
      lead: 'Drop the PSD on the viewer at the top of this page: it opens in your browser and shows the finished picture, which you can save as PNG, JPG or PDF. Nothing is installed or uploaded. The layers are flattened into one picture; to edit them, use Photopea (free, in the browser) or GIMP (a free app).',
      formats: [],
      sections,
      steps: null,
      table: null,
      notes: [],
      faq: [
        { q: 'How do I open a PSD file without Photoshop?', a: 'Drop it on ConvertKitty’s PSD viewer: it opens in your browser and shows the finished picture, which you can save as PNG, JPG, WebP or PDF. Nothing is installed, and the file isn’t uploaded.' },
        { q: 'Can I open a PSD online for free?', a: 'Yes. ConvertKitty’s PSD viewer and PSD converters are free and run in your browser. To edit the layers online for free, Photopea opens PSD files with their layers (it shows ads).' },
        { q: 'Will converting PSD to PNG keep the layers?', a: 'No. Converting flattens all visible layers into one picture, exactly as the PSD looks. To export layers one by one, open the PSD in Photopea or GIMP.' },
        { q: 'Does PSD to PNG keep a transparent background?', a: 'Yes. Areas that are see-through in the PSD stay see-through in the PNG; in our test, a PSD with a transparent background gave a transparent PNG. JPG can’t be transparent, so those areas become white.' },
        { q: 'Why does my PSD look blank or wrong outside Photoshop?', a: 'It was probably saved with Photoshop’s “Maximize PSD and PSB File Compatibility” set to Never, so it holds only layers and no finished picture, and other programs show a blank or incomplete image. Re-save it in Photoshop with the option set to Always, or open it in Photopea, which rebuilds it from the layers.' },
        { q: 'Should I convert PSD to PNG or JPG?', a: 'PNG for logos, graphics and anything with transparency: it keeps every detail. JPG for photos, email and websites: it is much smaller but has no transparency.' },
        { q: 'Can I open a PSB file?', a: 'Yes. PSB is Photoshop’s large-document format, and ConvertKitty opens and converts it like a PSD. Extremely large canvases may be too big to open in a browser.' },
        { q: 'Is my design uploaded when I open a PSD?', a: `No. PSD files up to ${browser} open and convert in your browser and never leave your device.` },
        { q: 'Can I edit the text in a PSD without Photoshop?', a: 'Not with ConvertKitty, which shows and converts the finished picture. Photopea (free, in the browser) and GIMP (a free app) open PSD text layers; fonts that aren’t installed are replaced.' },
      ],
      sources: [
        { label: 'Photoshop file formats: Maximize PSD and PSB File Compatibility', url: ADOBE_FORMATS, publisher: 'Adobe Help' },
        { label: 'Photoshop files corrupted or won’t open', url: ADOBE_RECOVERY, publisher: 'Adobe Help' },
        { label: 'Photopea: free online editor that opens PSD', url: 'https://www.photopea.com/', publisher: 'Photopea' },
        { label: 'GIMP: free image editor', url: 'https://www.gimp.org/', publisher: 'GIMP' },
        { label: 'Test files used (psd-tools)', url: 'https://github.com/psd-tools/psd-tools', publisher: 'GitHub' },
      ],
      links: [
        { title: 'Tools for this', items: [{ label: 'PSD Viewer', path: converterPath({ from: 'psd', to: null, view: true }) }, pair('psd', 'png'), pair('psd', 'jpg'), pair('psd', 'pdf'), pair('psb', 'png'), pair('psb', 'jpg'), { label: 'PSD Converter', path: converterPath({ from: 'psd', to: null }) }] },
        { title: 'More', items: [{ label: 'Open a GIMP XCF file without GIMP', path: `${USE_CASES_PATH}/open-xcf-without-gimp` }, { label: 'Use cases', path: USE_CASES_PATH }] },
      ],
    };
  },
};
