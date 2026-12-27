import { CLIENT_MAX_BYTES } from '../route.ts';
import { size, type ContentSection } from '../content.ts';
import { USE_CASES_PATH, link, pair, seconds, type UseCase } from './kit.ts';

/**
 * Two real iPhone photos (HEIC, 3992 × 2992 and 3464 × 2130, from the real-file collection) converted to JPG with a size target by the same
 * engine the browser runs (convertImage, ImageMagick WebAssembly), on a laptop on 8 November 2026, after the change that shrinks the picture
 * when quality alone can't fit. Before it, a full-size photo stopped at about 470 KB with a warning.
 */
const KB_TEST: ReadonlyArray<readonly [ask: string, result: string, pixels: string, ms: number]> = [
  ['Under 100 KB', '98.7 KB', '1573 × 1179 (made smaller)', 11_146],
  ['Under 50 KB', '49.4 KB', '1112 × 833 (made smaller)', 8_884],
  ['Under 50 KB, 1000 pixels wide', '49.3 KB', '1000 × 749', 2_447],
  ['Under 20 KB, 600 pixels wide', '19.8 KB', '600 × 450', 2_140],
  ['Under 20 KB, 300 pixels wide', '19.9 KB', '300 × 225', 2_023],
];

export const REDUCE_PHOTO_SIZE_IN_KB: UseCase = {
  slug: 'reduce-photo-size-in-kb',
  title: 'Reduce Photo Size to 20, 50 or 100 KB Free | ConvertKitty',
  description: 'Make a photo or signature smaller than 20, 50 or 100 KB as a JPG for an online form, free and in your browser: from JPG, PNG, HEIC or WebP, with the size in pixels too.',
  heading: 'How do I reduce a photo to 50 KB (or 20 KB) for an online form?',
  heroText: 'Drop your photo or signature here, choose File size and type the largest size the form allows, such as 50 KB. You get a JPG just under it, made in your browser: nothing is uploaded.',
  name: 'Reduce a photo to 20, 50 or 100 KB for an online form',
  summary: 'Make a photo or signature JPG under the KB limit an application form asks for, set its size in pixels, and fix “file type not allowed”.',
  from: null,
  to: null,
  tool: 'view',
  linkedFrom: ['jpeg>jpg', 'png>jpg', 'webp>jpg', 'heic>jpg', 'jfif>jpg', 'bmp>jpg', 'jpg', 'jpeg', '>jpg', 'view:heic'],
  updated: '2026-11-08',
  content: () => {
    const browser = size(CLIENT_MAX_BYTES);
    const sections: ContentSection[] = [
      {
        id: 'steps',
        title: 'Make a photo under 50 KB (or any size)',
        list: {
          ordered: true,
          items: [
            'Drop the photo at the top of this page: JPG, JPEG, PNG, HEIC from an iPhone, WebP and more. It opens at once, with its size in pixels and KB.',
            'If the form gives a size in pixels (such as 200 × 230), crop the photo to that shape with **Crop**, then type the width under **Width (pixels)**.',
            'Under **Download as**, keep **JPG**, choose **File size** instead of Quality, and type the form’s limit in **At most (KB)**, for example 50.',
            'The expected size is shown under the photo. Click **Download JPG**.',
          ],
        },
        tip: `Everything runs in your browser: photos up to ${browser} are never uploaded, which matters for ID photos and signatures. The converters work too: open Options and type the limit in Largest file size (KB).`,
      },
      {
        id: 'how',
        title: 'How it gets under the limit',
        paragraphs: [
          'ConvertKitty tries qualities from high to low and keeps the best one that fits under your limit, so the photo loses as little as possible. A full-size phone photo usually can’t reach 50 KB by quality alone, so it is then made smaller in pixels, a step at a time, until it fits; a note says what size it became.',
          'For the sharpest result at a small size, give the pixel size yourself: a photo 600 pixels wide at 20 KB looks much better than a full-size one squeezed to 20 KB.',
        ],
      },
      {
        id: 'our-test',
        title: 'We tested it: two iPhone photos',
        paragraphs: [
          'We made two real iPhone photos of about 3 MB fit common form limits, with the same engine your browser runs. Every result came in just under the limit. Without a pixel size, the photo was made smaller automatically; with one, the conversion was faster and the size exactly as asked.',
        ],
        table: {
          head: ['Asked for', 'Result', 'Pixels', 'Time'],
          rows: KB_TEST.map(([ask, result, pixels, ms]) => [ask, result, pixels, seconds(ms)]),
        },
        tip: 'Tested on 8 November 2026 with a 12-megapixel iPhone photo on a laptop; a phone takes longer, and smaller photos are quicker.',
      },
      {
        id: 'signature',
        title: 'Signatures under 10 or 20 KB',
        list: {
          items: [
            'Sign in black or dark blue ink on plain white paper, and photograph or scan it in good light.',
            'Drop it at the top of this page and crop it close around the signature with **Crop**.',
            'Type the form’s pixel width, choose **File size** and the KB limit, and download the JPG. A signature has little detail, so it fits small limits easily.',
          ],
        },
      },
      {
        id: 'file-type',
        title: 'When the form says “file type not allowed”',
        table: {
          head: ['Your file', 'What to do'],
          rows: [
            ['.jpeg, but the form wants .jpg', `They are the same format. Renaming usually works; ${link('jpeg', 'jpg', 'JPEG to JPG')} also fixes forms that check the file itself`],
            ['iPhone photo (.heic)', `${link('heic', 'jpg', 'HEIC to JPG')}, with the KB limit in Options`],
            ['Picture saved from a website (.webp)', `${link('webp', 'jpg', 'WebP to JPG')}`],
            ['Screenshot or scan (.png)', `${link('png', 'jpg', 'PNG to JPG')}: transparent areas become white`],
            ['A document page (.pdf)', `${link('pdf', 'jpg', 'PDF to JPG')}, choosing the page you need`],
          ],
        },
      },
      {
        id: 'kb-cm',
        title: 'KB, pixels and centimetres: what forms mean',
        paragraphs: [
          '**KB** (kilobytes) is the size of the file. **Pixels** (such as 200 × 230) is the size of the picture. **Centimetres** (such as 3.5 × 4.5 cm) is the printed size; for a screen form it is usually the pixel size the form lists that matters. Read the form’s instructions: most give both a KB range and a pixel size. Some also ask for a minimum (for example “between 10 and 50 KB”); if the result is too small, raise the limit or the pixel size a little.',
        ],
      },
    ];

    return {
      lead: 'Drop the photo at the top of this page, choose File size under Download as, and type the limit, for example 50 KB. You get a JPG just under it, made in your browser. If the form also gives a size in pixels, crop and set the width too; otherwise a large phone photo is made smaller automatically until it fits. It works with JPG, PNG, HEIC, WebP and more.',
      formats: [],
      sections,
      steps: null,
      table: null,
      notes: [],
      faq: [
        { q: 'How do I reduce a photo to 50 KB?', a: 'Drop it on this page, choose File size under Download as, type 50 in At most (KB) and click Download JPG. You get a JPG just under 50 KB, made in your browser; a large phone photo is also made smaller in pixels when needed.' },
        { q: 'How do I reduce a photo to 20 KB without losing quality?', a: 'At 20 KB some detail is always lost, so make the picture smaller in pixels too: type the form’s pixel width (or about 600 pixels) as well as 20 KB. A small photo at good quality looks better than a large one squeezed hard.' },
        { q: 'How do I resize a signature to 20 KB?', a: 'Photograph or scan the signature on white paper, drop it on this page, crop it close, set the form’s pixel width, choose File size, type 20 and download the JPG.' },
        { q: 'How do I convert a JPEG to JPG under 100 KB?', a: 'Drop the .jpeg on this page, choose File size and type 100, then Download JPG. JPEG and JPG are the same format; the result has the .jpg name forms often insist on.' },
        { q: 'Can I reduce an iPhone photo (HEIC) to 50 KB?', a: 'Yes. Drop the HEIC photo on this page, keep JPG, choose File size and type 50. It is converted and shrunk in one step, in your browser.' },
        { q: 'Does reducing KB change the size in centimetres?', a: 'Not by itself: KB is the file size, pixels and centimetres are the picture size. When a photo has to be made smaller to fit, its pixel size changes, and the note tells you the new size.' },
        { q: 'Is my photo uploaded?', a: `No. Photos up to ${browser} are converted and shrunk in your browser and never leave your device.` },
        { q: 'Is it free?', a: 'Yes. Converting photos in your browser is free, with no account.' },
      ],
      sources: [
        { label: 'JPEG', url: 'https://en.wikipedia.org/wiki/JPEG', publisher: 'Wikipedia' },
        { label: 'Kilobyte', url: 'https://en.wikipedia.org/wiki/Kilobyte', publisher: 'Wikipedia' },
      ],
      links: [
        { title: 'Tools for this', items: [pair('jpeg', 'jpg'), pair('heic', 'jpg'), pair('png', 'jpg'), pair('webp', 'jpg'), pair('pdf', 'jpg')] },
        { title: 'More', items: [{ label: 'Open iPhone HEIC photos on Windows', path: `${USE_CASES_PATH}/open-heic-on-windows` }, { label: 'Use cases', path: USE_CASES_PATH }] },
      ],
    };
  },
};
