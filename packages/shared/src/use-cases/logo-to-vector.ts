import { CLIENT_MAX_BYTES } from '../route.ts';
import { size, type ContentSection } from '../content.ts';
import { converterPath } from '../pages.ts';
import { USE_CASES_PATH, link, mb, pair, seconds, type UseCase } from './kit.ts';

const STICKER_MULE = 'https://www.stickermule.com/support/artwork';

/**
 * Three logos drawn as PNG pictures (from the real-file collection's SVG samples: the SVG logo, the HexChat icon and the flag of Brazil,
 * rendered at 800, 600 and 1000 pixels wide) and a small JPG photo (libjpeg-turbo's testorig.jpg, 227 × 149), traced to SVG on /png-to-svg and
 * /jpg-to-svg in Chrome on 8 November 2026 with the default settings, after the tracing fix of that day. SVG to EPS times are from the weekly
 * real-file run on the live server (Inkscape 1.2.2).
 */
const TRACE_TEST: ReadonlyArray<readonly [picture: string, inBytes: number, svgBytes: number, shapes: number]> = [
  ['SVG logo, 800 × 800 PNG', 44_288, 26_356, 15],
  ['HexChat icon, 600 × 600 PNG', 48_882, 31_896, 18],
  ['Flag of Brazil, 1000 × 700 PNG', 42_262, 20_501, 60],
  ['Photo of a rose, 227 × 149 JPG', 5_770, 113_266, 368],
];
const TRACE_LOGOS_MS = 2_283;

export const LOGO_TO_VECTOR: UseCase = {
  slug: 'logo-to-vector',
  title: 'Convert a Logo or Image to Vector Free (SVG, EPS, PDF)',
  description: 'Turn a PNG or JPG logo into a vector file for printing, free: trace it to SVG in your browser, then make the EPS or PDF your print shop asks for.',
  heading: 'How do I convert my logo into a vector file for free?',
  heroText: 'Drop your logo here as PNG or JPG: it is traced into vector shapes right in your browser, as an SVG that stays sharp at any size. Then turn the SVG into EPS or PDF for a print shop.',
  name: 'Convert a logo or picture to a vector file',
  summary: 'Vector or pixels, what print shops ask for, how to trace a PNG or JPG logo to SVG and EPS for free, and what tracing can’t do.',
  from: 'png',
  to: 'svg',
  linkedFrom: ['png>svg', 'jpg>svg', 'jpeg>svg', 'bmp>svg', 'gif>svg', 'webp>svg', 'png>eps', 'jpg>eps', 'jpeg>eps', 'webp>eps', 'svg>eps', 'pdf>eps', 'ai>eps', 'cdr>eps', '>eps', '>svg'],
  updated: '2026-11-08',
  content: () => {
    const sections: ContentSection[] = [
      {
        id: 'vector-or-pixels',
        title: 'Vector or pixels: what’s the difference?',
        paragraphs: [
          'A **PNG or JPG** is a grid of coloured dots (pixels). Enlarge it and the edges turn blurry or blocky. A **vector** file (SVG, EPS, PDF, AI) stores shapes: lines, curves and fills, which a printer can draw at any size, from a business card to a building banner, with perfectly sharp edges.',
          'That is why print shops, sign makers, T-shirt printers and sticker cutters ask for a vector logo. A cutting machine also needs the outlines themselves, which only a vector has.',
        ],
        table: {
          head: ['You need', 'Is a 300 PPI PNG enough?', 'Best file'],
          rows: [
            ['Business cards, flyers, letterheads', 'Usually, at the printed size', 'PDF or SVG, if you have it'],
            ['Banners, signs, vehicle graphics', 'No: it blurs when enlarged', 'Vector (PDF, EPS, SVG)'],
            ['Die-cut stickers, vinyl, laser cutting', 'No: the machine follows outlines', 'Vector (SVG, EPS, PDF)'],
            ['Screen-printed T-shirts', 'Often not', 'Vector with flat colours'],
            ['Websites and apps', 'Yes', 'SVG or PNG'],
          ],
        },
      },
      {
        id: 'which-way',
        title: 'Which way to a vector logo?',
        paragraphs: [
          'It depends on what you start with. If someone made your logo in a design program, you may already have a vector version (ask your designer for the PDF, SVG, AI or EPS). Then only the format needs changing. If all you have is a PNG or JPG, it has to be **traced**.',
        ],
        figure: {
          src: '/use-cases/logo-to-vector.svg',
          alt: 'If your logo is already a vector (PDF, SVG, AI, EPS or CDR), convert it to EPS or PDF. If you only have a PNG or JPG, trace it to SVG first, then convert the SVG to EPS or PDF. Converting a PNG straight to EPS keeps the pixels and is not a vector.',
          width: 960,
          height: 470,
          caption: 'A PNG becomes a vector only by tracing. Converting it straight to EPS just wraps the same pixels.',
        },
      },
      {
        id: 'trace',
        title: 'Trace a PNG or JPG logo to SVG',
        list: {
          ordered: true,
          items: [
            'Drop the logo at the top of this page (PNG, JPG, WebP, GIF or BMP). Use the largest, sharpest copy you have.',
            'Open **Options** and pick a preset: **Poster** for logos with a few flat colours, **Black and white** for one-colour logos and line art, **Photo** for pictures with shading.',
            'Click **Convert** and download the SVG. It is traced in your browser, so the logo isn’t uploaded.',
            'Open the SVG in a browser or design program and zoom right in: the edges stay sharp. If small specks appear, raise **Ignore specks smaller than** in Options and convert again.',
          ],
        },
      },
      {
        id: 'eps-pdf',
        title: 'Make the EPS or PDF your printer asks for',
        list: {
          ordered: true,
          items: [
            `Convert the traced SVG with ${link('svg', 'eps', 'SVG to EPS')} or ${link('svg', 'pdf', 'SVG to PDF')}; the shapes stay vectors.`,
            `Already have a vector logo? Use ${link('pdf', 'eps', 'PDF to EPS')}, ${link('ai', 'eps', 'AI to EPS')} or ${link('cdr', 'pdf', 'CDR to PDF')} directly: nothing needs tracing.`,
            'Send the printer the EPS or PDF, and keep the SVG: it is the easiest of the three to edit later.',
          ],
        },
        tip: 'These conversions run on our server with Inkscape and take about half a second for a logo; the files are deleted after 72 hours.',
      },
      {
        id: 'our-test',
        title: 'We tested it: three logos and a photo',
        paragraphs: [
          `We traced three logos saved as PNG and one small photo, in Chrome on a laptop, with the default settings. The three logos took ${seconds(TRACE_LOGOS_MS)} together and came back as clean vectors of 15 to 60 shapes, smaller than the PNGs. The photo shows the limit of tracing: a 6 KB JPG became a 113 KB SVG of 368 shapes that looks like a poster of the photo, not the photo itself.`,
        ],
        table: {
          head: ['Picture', 'Original', 'SVG', 'Shapes'],
          rows: TRACE_TEST.map(([picture, input, svg, shapes]) => [picture, mb(input), mb(svg), String(shapes)]),
        },
        tip: 'Tested on 8 November 2026. Converting a logo SVG to EPS on our server took about 0.5 s in our weekly tests with real files.',
      },
      {
        id: 'printers',
        title: 'What print shops ask for',
        paragraphs: [
          `Requirements differ between printers, so check yours. As an example, [Sticker Mule’s artwork guide](${STICKER_MULE}) recommends **SVG** for logos and vector artwork, **PDF Print** for most designs, and at least **300 PPI** at the final size for PNG and JPEG. It accepts RGB artwork and converts the colours to CMYK for printing, warning that colours may shift slightly.`,
          'ConvertKitty keeps your colours as they are (usually RGB) and doesn’t convert them to CMYK. If a printer insists on CMYK, ask them to convert it, or do it in a design program such as Inkscape (free) or Illustrator.',
        ],
      },
      {
        id: 'limits',
        title: 'What tracing can’t do',
        list: {
          items: [
            '**Photos and gradients** turn into hundreds of flat patches: fine for a poster effect, not for a faithful copy.',
            '**Text becomes shapes.** It looks the same but can’t be edited as text any more; for editable text, retype it in a design program.',
            '**Tiny or blurry logos** give rough edges, because the tracer can only follow what is there. Start from the largest copy you have; a logo only 100 pixels wide won’t trace well.',
            '**Fine details** smaller than the speckle size are dropped on purpose (they are usually noise). Lower **Ignore specks smaller than** in Options to keep them.',
          ],
        },
      },
      {
        id: 'privacy',
        title: 'How the tracer on this page works',
        paragraphs: [
          `ConvertKitty traces pictures with vtracer, the open-source tracer from visioncortex, compiled to WebAssembly and running in your browser. Pictures up to ${size(CLIENT_MAX_BYTES)} never leave your device. SVG to EPS and PDF, and PDF, AI and CDR conversions, run on our server with Inkscape; those files are deleted after 72 hours.`,
        ],
      },
    ];

    return {
      lead: 'Trace the logo: the converter at the top of this page turns a PNG or JPG into an SVG made of vector shapes, free and in your browser. Use the Poster preset for logos with flat colours. Then convert the SVG to EPS or PDF if your printer asks for one. Converting a PNG straight to EPS does not make it a vector: it only wraps the same pixels.',
      formats: [],
      sections,
      steps: null,
      table: null,
      notes: [],
      faq: [
        { q: 'How do I convert a logo to a vector file for free?', a: 'Trace it: drop the PNG or JPG on ConvertKitty’s PNG to SVG converter, pick the Poster preset for flat-colour logos, and download the SVG. Then convert the SVG to EPS or PDF if your printer asks for one. It all runs in your browser.' },
        { q: 'Does converting PNG to EPS make it a vector?', a: 'No. A normal PNG to EPS conversion puts the same pixels inside an EPS file, so it still blurs when enlarged. For real vector shapes, trace the PNG to SVG first, then convert the SVG to EPS.' },
        { q: 'What file format should a logo be for printing?', a: 'A vector format: PDF, SVG, EPS or AI, which stay sharp at any size. Many printers also accept PNG or JPEG at 300 PPI at the printed size for small items such as business cards. Check your printer’s artwork guide.' },
        { q: 'Can I convert a JPG to vector?', a: 'Yes, by tracing it to SVG. It works best for logos, icons and drawings with clear edges and a few colours. Photos become posters of many flat patches, and the file gets much larger: in our test a 6 KB photo became a 113 KB SVG.' },
        { q: 'Which tracing preset should I use for a logo?', a: 'Poster for logos with a few flat colours, Black and white for one-colour logos, signatures and line art, and Photo for pictures with shading. If small specks appear, raise “Ignore specks smaller than” in Options.' },
        { q: 'Can I convert a PDF logo to EPS without losing quality?', a: 'Yes. If the PDF holds the logo as vectors (as most PDFs from design programs do), PDF to EPS keeps the shapes and text as vectors, so nothing is lost. Each page becomes its own EPS file.' },
        { q: 'Will my vector logo be in CMYK?', a: 'No. ConvertKitty keeps the colours as they are, usually RGB. Many printers convert RGB to CMYK themselves (Sticker Mule does, for example), though colours may shift slightly.' },
        { q: 'Is my logo uploaded when I trace it?', a: `No. Tracing runs in your browser for pictures up to ${size(CLIENT_MAX_BYTES)}. Only SVG to EPS or PDF runs on our server, which deletes the files after 72 hours.` },
        { q: 'Can I edit the traced SVG?', a: 'Yes. Open it in Inkscape (free), Illustrator, Affinity Designer or Figma: each shape can be recoloured, moved or deleted. Text in the logo has become shapes, so retype it if you need to change the words.' },
      ],
      sources: [
        { label: 'Artwork guide: file formats, resolution and colour', url: STICKER_MULE, publisher: 'Sticker Mule' },
        { label: 'VTracer: raster to vector graphics converter', url: 'https://github.com/visioncortex/vtracer', publisher: 'visioncortex' },
        { label: 'Inkscape (free vector editor)', url: 'https://inkscape.org/', publisher: 'Inkscape' },
        { label: 'Vector graphics', url: 'https://en.wikipedia.org/wiki/Vector_graphics', publisher: 'Wikipedia' },
        { label: 'Encapsulated PostScript', url: 'https://en.wikipedia.org/wiki/Encapsulated_PostScript', publisher: 'Wikipedia' },
      ],
      links: [
        { title: 'Tools for this', items: [pair('png', 'svg'), pair('jpg', 'svg'), pair('svg', 'eps'), pair('svg', 'pdf'), pair('pdf', 'eps'), pair('ai', 'eps'), pair('cdr', 'pdf'), pair('png', 'eps')] },
        { title: 'More', items: [{ label: 'Convert to EPS', path: converterPath({ from: null, to: 'eps' }) }, { label: 'Use cases', path: USE_CASES_PATH }] },
      ],
    };
  },
};
