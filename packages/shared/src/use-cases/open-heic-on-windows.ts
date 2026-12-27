import { CLIENT_MAX_BYTES } from '../route.ts';
import { size, type ContentSection } from '../content.ts';
import { converterPath } from '../pages.ts';
import { USE_CASES_PATH, link, mb, pair, seconds, type UseCase } from './kit.ts';

const APPLE_HEIF = 'https://support.apple.com/en-us/116944';
const MS_HEIF = 'https://apps.microsoft.com/detail/9pmmsr1cgpwg';
const MS_HEVC = 'https://apps.microsoft.com/detail/9nmzlz57r3t7';
const MS_HEVC_OEM = 'https://apps.microsoft.com/detail/9n4wgh0z6vhq';

/**
 * Five real HEIC photos from the real-file collection (four iPhone photos from test-heic-images and libheif's example), converted to JPG
 * together on /heic-to-jpg in Chrome on a laptop on 8 November 2026, all in the browser. 9.1 s for all five; "Download all" gave one 6.2 MB ZIP.
 */
const HEIC_TEST: ReadonlyArray<readonly [photo: string, heicBytes: number, jpgBytes: number]> = [
  ['iPhone photo 1', 2_994_394, 2_500_000],
  ['iPhone photo 2', 2_540_019, 1_800_000],
  ['iPhone photo 3', 1_148_790, 1_200_000],
  ['iPhone photo 4 (small)', 41_465, 36_000],
  ['libheif example photo', 718_114, 323_000],
];
const HEIC_TEST_MS = 9_147;

export const OPEN_HEIC_ON_WINDOWS: UseCase = {
  slug: 'open-heic-on-windows',
  title: 'Open HEIC on Windows 11 Free: View or Convert | ConvertKitty',
  description: 'Open iPhone HEIC photos on Windows 11 or 10 for free: convert them to JPG in your browser, many at once, or view them. Why Windows can’t, and how to stop it.',
  heading: 'How do I open HEIC photos on Windows for free?',
  heroText: 'Drop your iPhone photos here to turn them into JPG right in your browser: many at once, nothing uploaded, nothing to install. Then they open in every Windows app.',
  name: 'Open iPhone HEIC photos on Windows',
  summary: 'Why Windows can’t open iPhone photos, the free way to convert a whole folder to JPG, the $0.99 Windows extension, and the iPhone setting that stops it.',
  from: 'heic',
  to: 'jpg',
  linkedFrom: ['heic>jpg', 'heic>png', 'heic>pdf', 'heic>tiff', 'heic>webp', 'heif>jpg', 'heif>png', 'heic', 'heif', 'view:heic'],
  updated: '2026-11-08',
  content: (limits) => {
    const browser = size(CLIENT_MAX_BYTES);
    const sections: ContentSection[] = [
      {
        id: 'why',
        title: 'Why Windows can’t open your iPhone photos',
        paragraphs: [
          'Since iOS 11, iPhones save photos as **HEIC** (the HEIF format with HEVC compression). It keeps the same quality as JPG in less space, but Windows doesn’t include the HEVC decoder it needs, so the Photos app shows an error or a blank picture, and many websites refuse the file.',
          'You have four ways out. Converting to JPG is the only one that is free, works on every PC and also fixes uploads to websites.',
        ],
        table: {
          head: ['Way', 'Cost', 'Fixes', 'Good to know'],
          rows: [
            ['Convert the photos to JPG (the converter on this page)', 'Free', 'Viewing, editing and uploading, on any PC', 'Runs in your browser; photos are not uploaded'],
            ['Install Microsoft’s HEIF and HEVC extensions', 'HEIF free, HEVC $0.99', 'Viewing in the Photos app on that PC', 'Both are needed; the files stay HEIC, so websites may still refuse them'],
            ['Set the iPhone to “Most Compatible”', 'Free', 'New photos only', 'Photos take a little more space on the iPhone'],
            ['Let the iPhone convert when copying by cable', 'Free', 'Photos copied over USB', 'On by default (“Automatic”)'],
          ],
        },
      },
      {
        id: 'convert',
        title: 'Convert HEIC to JPG on Windows, a whole folder at once',
        list: {
          ordered: true,
          items: [
            'Drop the HEIC photos at the top of this page, or click Select File and choose them all (Ctrl+A selects a whole folder).',
            'It’s already set to HEIC to JPG. Click **Convert**: the photos are converted in your browser, one after another.',
            'Click **Download all** to get every JPG in one ZIP, or Download next to each photo.',
          ],
        },
        tip: `Photos up to ${browser} each are converted on your PC and never uploaded. Open **Options** to make them smaller (a lower quality or width) or to remove the location and camera details.`,
      },
      {
        id: 'extensions',
        title: 'Or install the Windows extensions to view HEIC in Photos',
        paragraphs: [
          `Windows can show HEIC photos in its Photos app once two Microsoft Store extensions are installed. The [HEIF Image Extension](${MS_HEIF}) is free, but on its own it can’t show .heic files: Microsoft says the [HEVC Video Extensions](${MS_HEVC}) must be installed too, and they cost $0.99 in the US store. Some PCs already have the free [HEVC Video Extensions from Device Manufacturer](${MS_HEVC_OEM}) preinstalled.`,
          'The extensions only help on that PC: the files are still HEIC, so websites, forms and other people’s computers may still refuse them. For anything you send or upload, convert to JPG.',
        ],
      },
      {
        id: 'iphone-settings',
        title: 'Stop your iPhone saving photos as HEIC',
        list: {
          ordered: true,
          items: [
            'On the iPhone, open **Settings → Camera → Formats**.',
            'Choose **Most Compatible**. New photos and videos are saved as JPG and H.264 from now on; photos you already took stay HEIC.',
            'For photos copied to a PC with a cable, open **Settings → Apps → Photos** and keep **Transfer to Mac or PC** on **Automatic**: the iPhone then converts them to JPG as they are copied.',
          ],
        },
        tip: 'Sharing by email, Messages or AirDrop may also send a JPG when the other device can’t open HEIC: the iPhone decides that by itself.',
      },
      {
        id: 'which-format',
        title: 'JPG, PNG or TIFF?',
        table: {
          head: ['Convert to', 'Best for', 'File size'],
          rows: [
            [link('heic', 'jpg', 'JPG'), 'Everything: sharing, uploading, printing, every app', 'About the same as the HEIC'],
            [link('heic', 'png', 'PNG'), 'Editing without any further compression', 'Several times larger'],
            [link('heic', 'tiff', 'TIFF'), 'Archiving and professional printing', 'Largest'],
            [link('heic', 'pdf', 'PDF'), 'Sending photos as one document', 'One page per photo'],
          ],
        },
      },
      {
        id: 'our-test',
        title: 'We tested it: five real iPhone photos',
        paragraphs: [
          `We converted five real HEIC photos (four from iPhones) to JPG together, in Chrome on an ordinary laptop. All five were converted in the browser in ${seconds(HEIC_TEST_MS)} in all, and **Download all** gave one ZIP. The JPGs came out about the same size as the HEIC files, at a quality where the difference is hard to see.`,
        ],
        table: {
          head: ['Photo', 'HEIC', 'JPG'],
          rows: HEIC_TEST.map(([photo, heic, jpg]) => [photo, mb(heic), mb(jpg)]),
        },
        tip: 'Tested on 8 November 2026 with photos from the test-heic-images and libheif projects. A full iPhone photo takes about two seconds on a laptop; a phone is slower.',
      },
      {
        id: 'privacy',
        title: 'Your photos stay on your PC',
        paragraphs: [
          'HEIC to JPG runs inside your browser, so the photos are never uploaded. iPhone photos often record where they were taken: tick **Remove metadata** in Options to leave the location and camera details out of the JPGs, for example before posting them online.',
        ],
      },
      {
        id: 'problems',
        title: 'When something looks wrong',
        list: {
          items: [
            '**A Live Photo:** it is a HEIC photo plus a short MOV video. Converting gives the still photo as JPG; the moving part is a separate video file.',
            '**The photo is sideways:** ConvertKitty turns each photo upright using the orientation the iPhone recorded. If a photo still looks wrong, it was already saved that way.',
            `**“Not supported” or the file won’t convert:** the file may not be a real HEIC (some apps rename other formats) or it may be damaged. Try opening it in the ${'[HEIC viewer](/view-heic)'} to check.`,
            '**Uploading still fails after converting:** the form may also limit the size. Open Options and lower the quality or the width, then convert again.',
          ],
        },
      },
    ];

    return {
      lead: 'Convert the HEIC photos to JPG: the converter at the top of this page does it in your browser, free, with as many photos as you like, and nothing is uploaded. Windows can’t open HEIC on its own because it lacks the HEVC decoder; Microsoft’s add-on for that costs $0.99. To stop the problem for new photos, set the iPhone to Settings → Camera → Formats → Most Compatible.',
      formats: [],
      sections,
      steps: null,
      table: null,
      notes: [],
      faq: [
        { q: 'How do I open HEIC files on Windows 11 for free?', a: 'Convert them to JPG with ConvertKitty’s HEIC to JPG converter: it runs in your browser, handles many photos at once and uploads nothing. You can also look at a HEIC photo without converting it in ConvertKitty’s HEIC viewer.' },
        { q: 'Why can’t Windows open HEIC files?', a: 'HEIC photos use HEVC compression, and Windows doesn’t include an HEVC decoder. Microsoft sells one in the Microsoft Store (HEVC Video Extensions, $0.99), which works together with the free HEIF Image Extension.' },
        { q: 'Is the HEIF Image Extension enough to open HEIC on Windows?', a: 'No. Microsoft says the HEVC Video Extensions must also be installed to view .heic files. Some PCs already have the free “HEVC Video Extensions from Device Manufacturer”; otherwise it costs $0.99.' },
        { q: 'How do I convert many HEIC photos to JPG at once on Windows?', a: 'Select all the photos (Ctrl+A in the folder) and drop them on the HEIC to JPG converter, click Convert, then Download all for one ZIP. In our test, five real iPhone photos took 9 seconds in Chrome.' },
        { q: 'Does converting HEIC to JPG lose quality?', a: 'Very little. JPG compresses differently, but at ConvertKitty’s default quality the difference is hard to see, and the JPGs come out about the same size as the HEIC files. Convert to PNG or TIFF for no further compression.' },
        { q: 'How do I make my iPhone take JPG photos instead of HEIC?', a: 'Open Settings → Camera → Formats and choose Most Compatible. New photos are then saved as JPG; photos you already took stay HEIC.' },
        { q: 'Why are my iPhone photos HEIC when I copy them to my PC?', a: 'The iPhone sends originals when Settings → Apps → Photos → Transfer to Mac or PC is set to Keep Originals. Set it to Automatic and the iPhone converts photos to JPG as they are copied.' },
        { q: 'Is it safe to convert HEIC to JPG online?', a: 'With ConvertKitty, HEIC to JPG runs inside your browser, so your photos are never uploaded. You can also remove the location and camera details from the JPGs in Options.' },
        { q: 'Can I convert HEIC to JPG on Windows 10?', a: 'Yes. The converter runs in any modern browser (Edge, Chrome or Firefox) on Windows 10 or 11, and even on older Windows versions, with nothing to install.' },
      ],
      sources: [
        { label: 'Using HEIF or HEVC media on Apple devices (Most Compatible, USB transfers)', url: APPLE_HEIF, publisher: 'Apple Support' },
        { label: 'HEIF Image Extension (free; needs the HEVC extension for .heic)', url: MS_HEIF, publisher: 'Microsoft Store' },
        { label: 'HEVC Video Extensions ($0.99)', url: MS_HEVC, publisher: 'Microsoft Store' },
        { label: 'HEVC Video Extensions from Device Manufacturer', url: MS_HEVC_OEM, publisher: 'Microsoft Store' },
        { label: 'High Efficiency Image File Format', url: 'https://en.wikipedia.org/wiki/High_Efficiency_Image_File_Format', publisher: 'Wikipedia' },
        { label: 'Test photos used (test-heic-images)', url: 'https://github.com/tigranbs/test-heic-images', publisher: 'GitHub' },
      ],
      links: [
        { title: 'Tools for this', items: [pair('heic', 'jpg'), pair('heic', 'png'), pair('heic', 'pdf'), pair('heic', 'tiff'), { label: 'HEIC Viewer', path: converterPath({ from: 'heic', to: null, view: true }) }, { label: 'HEIC Converter', path: converterPath({ from: 'heic', to: null }) }] },
        { title: 'More', items: [{ label: 'Image Converter', path: converterPath({ from: null, to: null, hub: 'image' }) }, { label: 'Use cases', path: USE_CASES_PATH }] },
      ],
    };
  },
};
