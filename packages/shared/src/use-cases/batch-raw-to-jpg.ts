import { FREE_PLAN } from '../plan.ts';
import { freeAnswer, size, type ContentSection } from '../content.ts';
import { converterPath } from '../pages.ts';
import { USE_CASES_PATH, link, mb, pair, seconds, type UseCase } from './kit.ts';

/**
 * Thirteen real camera files from raw.pixls.us (CC0), in the real-file collection, converted to JPG on the live server in the weekly run of
 * 8 November 2026 (LibRaw's dcraw_emu, then ImageMagick): every one converted. Time is the conversion on the server, without the upload.
 */
const RAW_TEST: ReadonlyArray<readonly [camera: string, rawBytes: number, jpgBytes: number, ms: number]> = [
  ['Canon EOS 5D (CR2)', 12_841_893, 1_184_746, 2_205],
  ['Canon EOS 80D (CR2)', 20_220_625, 1_129_774, 1_162],
  ['Canon EOS 5D Mark IV (CR2)', 15_217_883, 491_483, 1_163],
  ['Canon EOS R10 (CR3)', 34_663_258, 4_004_269, 3_765],
  ['Canon EOS R5 Mark II, C-RAW (CR3)', 7_564_960, 777_004, 2_863],
  ['Nikon D850 (NEF)', 43_624_798, 6_835_562, 6_931],
  ['Nikon Z 8, high efficiency (NEF)', 24_384_512, 4_823_485, 5_436],
  ['Sony A7 IV (ARW)', 22_933_504, 2_071_637, 1_164],
  ['Sony A6400 (ARW)', 24_763_136, 2_041_793, 3_473],
  ['iPhone 12 Pro, ProRAW (DNG)', 29_195_592, 1_917_226, 1_954],
  ['Google Pixel 7 Pro (DNG)', 12_243_982, 947_640, 2_014],
  ['Samsung Galaxy S23 Ultra (DNG)', 31_311_854, 1_800_156, 1_612],
  ['Samsung Galaxy S10 (DNG)', 24_697_416, 2_174_906, 2_112],
];

export const BATCH_RAW_TO_JPG: UseCase = {
  slug: 'batch-raw-to-jpg',
  title: 'Batch Convert RAW to JPG Free (CR2, CR3, NEF, ARW, DNG)',
  description: 'Convert a whole shoot of camera RAW files to JPG at once, free and online: Canon CR2 and CR3, Nikon NEF, Sony ARW and phone DNG, with no Lightroom needed.',
  heading: 'How do I batch convert RAW photos to JPG?',
  heroText: 'Drop all your RAW files here, from any camera or phone, and get them back as JPGs in one ZIP. No Lightroom or Photoshop needed: they are developed on our server and deleted after 72 hours.',
  name: 'Batch convert camera RAW photos to JPG',
  summary: 'Convert a whole shoot of CR2, CR3, NEF, ARW or DNG files to JPG in one go, what the JPGs will look like, and when to use the camera maker’s free software instead.',
  from: 'cr2',
  to: 'jpg',
  linkedFrom: ['cr2>jpg', 'cr3>jpg', 'nef>jpg', 'arw>jpg', 'dng>jpg', 'raf>jpg', 'orf>jpg', 'rw2>jpg', 'cr2>png', 'cr3>png', 'nef>png', 'arw>png', 'dng>png', 'cr2>tiff', 'nef>tiff', 'cr2', 'cr3', 'nef', 'arw', 'dng', 'view:cr2', 'view:cr3', 'view:nef', 'view:arw', 'view:dng'],
  updated: '2026-11-08',
  content: (limits) => {
    const server = size(limits.maxFileBytes ?? FREE_PLAN.maxFileBytes);
    const slowest = Math.max(...RAW_TEST.map((t) => t[3]));
    const sections: ContentSection[] = [
      {
        id: 'steps',
        title: 'Convert a whole shoot to JPG',
        list: {
          ordered: true,
          items: [
            'Select all the RAW files from your memory card or folder (Ctrl+A or Cmd+A) and drop them at the top of this page. Different cameras can be mixed.',
            'Each file is set to JPG. Open **Options** on a file to choose the size (for example 2048 pixels for sharing) or the quality, or to remove the location and camera details.',
            'Click **Upload and convert**. The files are developed on our server, a few at a time.',
            'Click **Download all** to get every JPG in one ZIP.',
          ],
        },
        tip: `It is free for up to ${limits.dailyCredits || FREE_PLAN.dailyCredits} RAW files a day, enough for most shoots, with no account. Files up to ${server} each are accepted.`,
      },
      {
        id: 'cameras',
        title: 'Which cameras and phones work?',
        paragraphs: [
          `RAW files are developed with LibRaw, the open-source RAW library behind many photo apps, which reads over a thousand camera models: Canon ${link('cr2', 'jpg', 'CR2')} and ${link('cr3', 'jpg', 'CR3')} (including C-RAW), Nikon ${link('nef', 'jpg', 'NEF')}, Sony ${link('arw', 'jpg', 'ARW')}, Fujifilm ${link('raf', 'jpg', 'RAF')}, Olympus ${link('orf', 'jpg', 'ORF')}, Panasonic ${link('rw2', 'jpg', 'RW2')}, and ${link('dng', 'jpg', 'DNG')} from Leica, Pentax and phones such as the iPhone (ProRAW), Pixel and Galaxy.`,
          'A camera released after the version of LibRaw on our server may not be developed yet. Then ConvertKitty uses the full-size preview picture the camera stored inside the RAW file, and tells you so.',
        ],
      },
      {
        id: 'look',
        title: 'Will the JPGs look like the photos on my camera?',
        paragraphs: [
          'Close, but not identical. A camera’s own JPG applies its picture style (Canon Picture Style, Nikon Picture Control, Fujifilm film simulations), sharpening and noise reduction. A RAW converter develops the RAW data neutrally, with the camera’s white balance, so colours and contrast can look slightly flatter.',
          'For the camera’s exact look, use the camera maker’s free software: Canon Digital Photo Professional, Nikon NX Studio, Sony Imaging Edge or Fujifilm X RAW Studio. For editing, use Lightroom, darktable or RawTherapee. ConvertKitty is for getting shareable JPGs quickly, without installing anything.',
        ],
      },
      {
        id: 'our-test',
        title: 'We tested it: thirteen cameras and phones',
        paragraphs: [
          `In our weekly test with real RAW files on the live server, all thirteen converted to JPG, from Canon, Nikon and Sony cameras to iPhone, Pixel and Galaxy phones. Each took between ${seconds(Math.min(...RAW_TEST.map((t) => t[3])))} and ${seconds(slowest)} on the server; the upload comes on top. The JPGs are a tenth of the RAW size or less.`,
        ],
        table: {
          head: ['Camera', 'RAW', 'JPG', 'Time'],
          rows: RAW_TEST.map(([camera, raw, jpg, ms]) => [camera, mb(raw), mb(jpg), seconds(ms)]),
        },
        tip: 'Tested on 8 November 2026 with sample files from raw.pixls.us. The Nikon D850’s 45-megapixel file is the slowest; most files take one to three seconds.',
      },
      {
        id: 'jpg-or-tiff',
        title: 'JPG, PNG or TIFF?',
        table: {
          head: ['Convert to', 'Best for', 'Size'],
          rows: [
            [link('cr2', 'jpg', 'JPG'), 'Sharing, printing at a lab, websites', 'Small: about a tenth of the RAW'],
            [link('cr2', 'tiff', 'TIFF'), 'Editing further without loss, archiving', 'Large'],
            [link('cr2', 'png', 'PNG'), 'Editing without loss when TIFF isn’t accepted', 'Large'],
          ],
        },
      },
      {
        id: 'view',
        title: 'Just want to look at a RAW photo?',
        paragraphs: [
          `Open it in the ${'[RAW viewer](/view-cr2)'}: it is developed once on our server, then you can turn, crop and save it as JPG or PNG in your browser.`,
        ],
      },
    ];

    return {
      lead: 'Drop all the RAW files at the top of this page and click Upload and convert: each one is developed on our server and turned into a JPG, and Download all gives you every JPG in one ZIP. It works for Canon CR2 and CR3, Nikon NEF, Sony ARW, Fujifilm RAF, phone DNG and more, with no Lightroom or Photoshop. The JPGs look neutral, like any RAW converter’s, not like the camera’s own JPGs.',
      formats: [],
      sections,
      steps: null,
      table: null,
      notes: [],
      faq: [
        { q: 'How do I convert many RAW files to JPG at once?', a: 'Select all the RAW files, drop them on ConvertKitty’s RAW to JPG converter, click Upload and convert, then Download all for one ZIP. Different cameras’ files can be mixed in one batch.' },
        { q: 'Can I convert RAW to JPG without Lightroom or Photoshop?', a: 'Yes. ConvertKitty develops CR2, CR3, NEF, ARW, DNG, RAF, ORF and RW2 files on its server with LibRaw and returns JPGs, with nothing to install. The camera makers’ own free apps (Canon DPP, Nikon NX Studio, Sony Imaging Edge) also do it.' },
        { q: 'Will the JPG look like the photo on my camera?', a: 'Close, but not identical: a camera’s own JPG applies its picture style, sharpening and noise reduction, while a RAW converter develops the photo neutrally. For the camera’s exact look, use the camera maker’s free software.' },
        { q: 'Can I convert RAW to JPG without losing quality?', a: 'A JPG always keeps less than the RAW file, but at high quality the photo looks the same on screen and in print. Choose TIFF for no further loss, and keep the RAW files for editing later.' },
        { q: 'How do I convert iPhone ProRAW (DNG) to JPG?', a: 'Drop the DNG on the DNG to JPG converter. iPhone ProRAW files are developed like any other DNG; in our test an iPhone 12 Pro ProRAW photo converted in about two seconds on the server.' },
        { q: 'How long does converting RAW to JPG take?', a: `One to seven seconds per photo on our server in our tests (the Nikon D850’s 45-megapixel file was the slowest), plus the upload. A whole shoot is converted a few files at a time.` },
        { q: 'Is it free?', a: freeAnswer(limits) },
        { q: 'Are my photos kept?', a: 'No. RAW files go to our server only to be developed, over an encrypted connection, and both they and the JPGs are deleted 72 hours later.' },
      ],
      sources: [
        { label: 'LibRaw: supported cameras', url: 'https://www.libraw.org/supported-cameras', publisher: 'LibRaw' },
        { label: 'RAW samples used in our test', url: 'https://raw.pixls.us/', publisher: 'raw.pixls.us' },
        { label: 'Raw image format', url: 'https://en.wikipedia.org/wiki/Raw_image_format', publisher: 'Wikipedia' },
        { label: 'darktable: free RAW editor', url: 'https://www.darktable.org/', publisher: 'darktable' },
        { label: 'RawTherapee: free RAW editor', url: 'https://rawtherapee.com/', publisher: 'RawTherapee' },
      ],
      links: [
        { title: 'Tools for this', items: [pair('cr2', 'jpg'), pair('cr3', 'jpg'), pair('nef', 'jpg'), pair('arw', 'jpg'), pair('dng', 'jpg'), pair('raf', 'jpg'), pair('cr2', 'tiff'), { label: 'CR2 Viewer', path: converterPath({ from: 'cr2', to: null, view: true }) }] },
        { title: 'More', items: [{ label: 'Image Converter', path: converterPath({ from: null, to: null, hub: 'image' }) }, { label: 'Use cases', path: USE_CASES_PATH }] },
      ],
    };
  },
};
