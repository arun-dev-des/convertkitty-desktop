import { CLIENT_MAX_BYTES } from '../route.ts';
import { size, type ContentSection } from '../content.ts';
import { converterPath } from '../pages.ts';
import { USE_CASES_PATH, link, pair, seconds, type UseCase } from './kit.ts';

/**
 * Eight XCF files from the real-file collection (GIMP's own test file and seven made with GIMP 2.10 by corpus/recipes/xcf-gen.scm), converted to
 * PNG on the live server in the weekly run of 8 November 2026 with GIMP 2.10.34 reading them (the browser handles 8-bit ones itself): all eight.
 */
const XCF_TEST: ReadonlyArray<readonly [file: string, ms: number]> = [
  ['GIMP 2.6 test file', 5_331],
  ['8 bits per channel, several layers', 5_992],
  ['16 bits per channel', 7_092],
  ['32-bit floating point', 6_562],
  ['Layer group with a text layer', 6_315],
  ['Greyscale', 5_853],
  ['Indexed colour (palette)', 5_744],
  ['Large: 4000 × 3000 pixels', 19_060],
];

export const OPEN_XCF_WITHOUT_GIMP: UseCase = {
  slug: 'open-xcf-without-gimp',
  title: 'Open an XCF File Without GIMP, Free | ConvertKitty',
  description: 'Open a GIMP XCF file without GIMP, free: convert it to PNG, JPG or PDF online, from 8-bit to 32-bit files. Why Photoshop can’t open XCF, and what to do about layers.',
  heading: 'How do I open an XCF file without GIMP?',
  heroText: 'Drop the XCF here to turn it into a PNG, JPG or PDF that every program opens. Ordinary 8-bit files convert in your browser; deeper ones are read on our server by GIMP itself.',
  name: 'Open a GIMP XCF file without GIMP',
  summary: 'Turn a GIMP XCF into PNG, JPG or PDF without installing GIMP, why Photoshop can’t open it, and what happens to the layers.',
  from: 'xcf',
  to: 'png',
  linkedFrom: ['xcf>png', 'xcf>jpg', 'xcf>pdf', 'xcf>psd', 'xcf>webp', 'xcf', 'view:xcf'],
  updated: '2026-11-08',
  content: () => {
    const browser = size(CLIENT_MAX_BYTES);
    const sections: ContentSection[] = [
      {
        id: 'what',
        title: 'What is an XCF file?',
        paragraphs: [
          'XCF is the working file of **GIMP**, the free image editor: like Photoshop’s PSD, it keeps every layer, channel and path so the picture can be edited later. Few other programs read it, so an XCF sent by a GIMP user often won’t open in Photoshop, in Windows Photos or on a phone.',
        ],
        table: {
          head: ['You want to', 'Do this'],
          rows: [
            ['See it, send it, print it, put it on a website', `Convert it: ${link('xcf', 'png', 'XCF to PNG')}, ${link('xcf', 'jpg', 'XCF to JPG')} or ${link('xcf', 'pdf', 'XCF to PDF')}`],
            ['Open it in Photoshop', `Convert ${link('xcf', 'psd', 'XCF to PSD')} or PNG (layers are flattened)`],
            ['Edit the layers', 'Install GIMP (free, for Windows, Mac and Linux), or ask the sender to export a layered PSD from GIMP'],
          ],
        },
      },
      {
        id: 'steps',
        title: 'Convert an XCF to PNG or JPG',
        list: {
          ordered: true,
          items: [
            'Drop the XCF at the top of this page. It’s set to PNG; pick JPG or PDF if you prefer.',
            'Click **Convert**. An 8-bit XCF (the usual kind) is converted in your browser; a 16-bit, 32-bit or palette XCF is read on our server by GIMP.',
            'Download the PNG, JPG or PDF: it opens anywhere.',
          ],
        },
        tip: `8-bit XCF files up to ${browser} never leave your device. The others go to our server, which deletes them after 72 hours.`,
      },
      {
        id: 'layers',
        title: 'What happens to the layers?',
        paragraphs: [
          'The visible layers are merged into one picture, exactly as GIMP shows them together; hidden layers stay hidden. To keep the layers, the file has to be opened in GIMP, which can also export a layered PSD for Photoshop users (File → Export As → .psd).',
        ],
      },
      {
        id: 'photoshop',
        title: 'Can Photoshop open XCF files?',
        paragraphs: [
          `No, Photoshop has no XCF reader. Convert the XCF to ${link('xcf', 'psd', 'PSD')} or ${link('xcf', 'png', 'PNG')} first: you get the finished picture as one layer. For a PSD with the layers intact, ask the GIMP user to export one from GIMP.`,
        ],
      },
      {
        id: 'our-test',
        title: 'We tested it: eight kinds of XCF',
        paragraphs: [
          'In our weekly test with real files on the live server, eight XCF files, from 8-bit to 32-bit floating point, greyscale, palette, layer groups with text and a 4000 × 3000 picture, all converted to PNG. On the server GIMP reads each file, which takes a few seconds; 8-bit files convert in your browser in about a second.',
        ],
        table: {
          head: ['XCF file', 'Time on the server'],
          rows: XCF_TEST.map(([file, ms]) => [file, seconds(ms)]),
        },
        tip: 'Tested on 8 November 2026 with GIMP 2.10.34 on our server. Until November 2026 16-bit and 32-bit XCF files failed; reading them with GIMP itself fixed that.',
      },
    ];

    return {
      lead: 'Convert it: drop the XCF on the converter at the top of this page and download a PNG, JPG or PDF that every program and phone opens. Ordinary 8-bit XCF files convert in your browser; 16-bit, 32-bit and palette files are read on our server by GIMP itself. The layers are merged into one picture; to edit them, you need GIMP (free).',
      formats: [],
      sections,
      steps: null,
      table: null,
      notes: [],
      faq: [
        { q: 'How do I open an XCF file without GIMP?', a: 'Convert it to PNG, JPG or PDF with ConvertKitty’s XCF converter: drop the file, click Convert and download a picture every program opens. 8-bit XCF files convert in your browser, with nothing uploaded.' },
        { q: 'Can Photoshop open XCF files?', a: 'No. Convert the XCF to PSD or PNG first; the layers are merged into one picture. For a layered PSD, ask the GIMP user to export one from GIMP with File → Export As.' },
        { q: 'Can I convert XCF to PSD with layers?', a: 'Not with ConvertKitty, which merges the visible layers into one picture. GIMP itself can export a layered PSD: File → Export As, then choose .psd.' },
        { q: 'Does it work with 16-bit and 32-bit XCF files?', a: 'Yes. They are read on our server by GIMP itself; in our test 16-bit and 32-bit floating-point XCF files converted in about 7 seconds each.' },
        { q: 'Can I open an XCF on my phone?', a: 'Yes. ConvertKitty works in the browser on Android and iPhone: convert the XCF to JPG or PNG and open it in your gallery.' },
        { q: 'Is it free?', a: 'Yes, completely free, with no account and no sign-up: 8-bit XCF files are converted in your browser, and other XCF files on our server.' },
      ],
      sources: [
        { label: 'GIMP: saving images (XCF keeps layers)', url: 'https://docs.gimp.org/2.10/en/gimp-images-out.html', publisher: 'GIMP Documentation' },
        { label: 'GIMP: free image editor', url: 'https://www.gimp.org/', publisher: 'GIMP' },
        { label: 'XCF (file format)', url: 'https://en.wikipedia.org/wiki/XCF_(file_format)', publisher: 'Wikipedia' },
      ],
      links: [
        { title: 'Tools for this', items: [pair('xcf', 'png'), pair('xcf', 'jpg'), pair('xcf', 'pdf'), pair('xcf', 'psd'), { label: 'XCF Viewer', path: converterPath({ from: 'xcf', to: null, view: true }) }] },
        { title: 'More', items: [{ label: 'Open a PSD without Photoshop', path: `${USE_CASES_PATH}/open-psd-without-photoshop` }, { label: 'Use cases', path: USE_CASES_PATH }] },
      ],
    };
  },
};
