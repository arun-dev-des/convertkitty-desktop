import { CLIENT_MAX_BYTES } from '../route.ts';
import { size, type ContentSection } from '../content.ts';
import { converterPath } from '../pages.ts';
import { USE_CASES_PATH, link, pair, type UseCase } from './kit.ts';

/**
 * 8 November 2026: the SVG logo (rendered as an 800 × 800 PNG) traced to SVG in the browser (15 shapes, after the tracing fix), then made into a
 * DXF on the live worker with Inkscape 1.2.2: with the default R12 writer, 2,072 short lines, and a test drawing of a rectangle and a circle,
 * 100 × 50 mm, came out EMPTY (that writer keeps only paths). With the R14 writer (org.ekips.output.dxf_outlines, now used): 85 polylines and
 * 539 splines for the logo, and the rectangle and circle kept, at their size in millimetres. About 0.5 s each.
 */

export const IMAGE_TO_DXF: UseCase = {
  slug: 'image-to-dxf',
  title: 'Image to DXF for Laser Cutting, Free | ConvertKitty',
  description: 'Turn a PNG or JPG into a DXF for laser cutting, CNC or a plotter, free: trace it to SVG in your browser, then make the DXF. Sizes, tips and what to expect.',
  heading: 'How do I convert an image to DXF for laser cutting?',
  heroText: 'Step 1: drop the picture here to trace it into vector outlines (SVG), right in your browser. Step 2: convert the SVG to DXF for your laser, CNC or cutting plotter.',
  name: 'Convert an image to DXF for laser cutting or CNC',
  summary: 'Trace a PNG or JPG into outlines and make a DXF a laser, CNC router or plotter can follow; the size it comes out at, and how to get clean cuts.',
  from: 'png',
  to: 'svg',
  linkedFrom: ['svg>dxf', 'pdf>dxf', 'ai>dxf', 'eps>dxf', 'cdr>dxf', 'png>svg', 'jpg>svg', '>dxf'],
  updated: '2026-11-08',
  content: () => {
    const browser = size(CLIENT_MAX_BYTES);
    const sections: ContentSection[] = [
      {
        id: 'why-two-steps',
        title: 'Why a picture needs tracing first',
        paragraphs: [
          'A laser cutter, CNC router or vinyl plotter follows **lines**: the outline of each shape. A PNG or JPG has no lines, only coloured pixels, so it must first be **traced**: the tracer finds the edges of each colour and draws them as vector shapes (an SVG). The SVG is then written as DXF, the drawing format almost every cutting and CAD program reads.',
          'If your design is already a vector (SVG, PDF from a design program, AI, EPS), skip the tracing and convert it to DXF directly.',
        ],
        table: {
          head: ['You have', 'Do this'],
          rows: [
            ['PNG, JPG, WebP, BMP or GIF', `Trace it with ${link('png', 'svg', 'PNG to SVG')} (or ${link('jpg', 'svg', 'JPG to SVG')}), then ${link('svg', 'dxf', 'SVG to DXF')}`],
            ['SVG', `${link('svg', 'dxf', 'SVG to DXF')}`],
            ['PDF from a design or CAD program', `${link('pdf', 'dxf', 'PDF to DXF')}`],
            ['AI or EPS', `${link('ai', 'dxf', 'AI to DXF')} or ${link('eps', 'dxf', 'EPS to DXF')}`],
            ['A scanned drawing or a photo', 'Trace it like a picture; clean, high-contrast scans work best'],
          ],
        },
      },
      {
        id: 'steps',
        title: 'From a picture to a DXF, step by step',
        list: {
          ordered: true,
          items: [
            'Drop the picture at the top of this page. Open **Options** and choose the **Black and white** preset for a one-colour cut design, or **Poster** for a few colours.',
            'Click **Convert** and download the SVG. Open it and zoom in: every edge should be a clean line. If there are small specks, raise **Ignore specks smaller than** and convert again.',
            `Drop the SVG on ${link('svg', 'dxf', 'SVG to DXF')} and download the DXF.`,
            'Import the DXF into your laser or CNC software, check the size, and set the cut and engrave layers there.',
          ],
        },
      },
      {
        id: 'size',
        title: 'What size does the DXF come out?',
        paragraphs: [
          'A DXF made from a picture uses **96 pixels per inch**: a picture 800 pixels wide becomes a drawing 211.7 mm (8.33 in) wide. Scale it to the size you want in your laser software, which keeps the proportions.',
          'An SVG that was drawn in millimetres or inches (most design programs do this) keeps its real size: in our test, a 100 × 50 mm drawing came out at exactly 100 × 50 mm.',
        ],
        tip: 'Measure one known distance in the imported drawing (the width of a letter, the diameter of a hole) before you cut, and scale if needed.',
      },
      {
        id: 'clean-cuts',
        title: 'Tips for clean cuts',
        list: {
          items: [
            '**Use high contrast:** a black design on white traces into clean outlines. Shading, gradients and photos turn into many small shapes that are slow or impossible to cut.',
            '**Start big:** trace the largest copy of the picture you have; small or blurry pictures give rough edges.',
            '**Remove specks:** raise “Ignore specks smaller than” so dust and noise don’t become hundreds of tiny cuts.',
            '**Check closed shapes:** for cutting out, every outline must be closed; your laser software can show open paths.',
            '**Mind the inside parts:** letters like A, O and R have islands that fall out when cut; add bridges (stencil style) if they must stay.',
          ],
        },
      },
      {
        id: 'our-test',
        title: 'We tested it: a logo from PNG to DXF',
        paragraphs: [
          'We traced a logo saved as an 800 × 800 PNG in the browser (15 vector shapes, in under a second), then converted the SVG to DXF on our server: 85 outlines and 539 smooth curves, in about half a second, at 211.7 mm wide. A test drawing of a rectangle with a round hole, 100 × 50 mm, came out at exactly that size.',
          'The test also found a fault, now fixed: the DXF writer we used before kept only some kinds of shapes, so a rectangle or circle drawn as such could go missing, and curves became thousands of short lines. Every shape now comes through, as outlines and smooth curves.',
        ],
        tip: 'Tested on 8 November 2026 with Inkscape 1.2.2 on our server, writing DXF R14.',
      },
      {
        id: 'svg-or-dxf',
        title: 'DXF or SVG for your machine?',
        paragraphs: [
          'Most laser, CNC and plotter software reads DXF, and many hobby laser programs read SVG as well. If yours takes SVG, you can use the traced SVG directly and skip the second step. CAD programs and CNC routers usually want DXF. Check your machine’s software for the formats it imports.',
        ],
      },
      {
        id: 'how-it-works',
        title: 'How it works',
        paragraphs: [
          `Tracing runs in your browser with vtracer, the open-source tracer from visioncortex: pictures up to ${browser} are never uploaded. SVG, PDF, AI and EPS to DXF run on our server (Inkscape and pstoedit), and the files are deleted after 72 hours.`,
        ],
      },
    ];

    return {
      lead: 'Trace the picture first: the converter at the top of this page turns a PNG or JPG into vector outlines (SVG) in your browser; pick the Black and white preset for a one-colour design. Then convert the SVG to DXF, which laser cutters, CNC routers and plotters read. A design that is already a vector (SVG, PDF, AI, EPS) converts to DXF directly.',
      formats: [],
      sections,
      steps: null,
      table: null,
      notes: [],
      faq: [
        { q: 'How do I convert a PNG or JPG to DXF?', a: 'In two steps on ConvertKitty: trace the picture to SVG with the PNG to SVG converter (use the Black and white preset for cut designs), then convert the SVG to DXF. Tracing turns the picture’s edges into lines a laser can follow.' },
        { q: 'Can I convert an image to DXF for free?', a: 'Yes, completely free, with no account and no sign-up. Tracing to SVG runs in your browser, and SVG to DXF runs on our server.' },
        { q: 'What size will my DXF be?', a: 'A DXF from a traced picture uses 96 pixels per inch, so an 800-pixel-wide picture becomes 211.7 mm wide. An SVG drawn in millimetres keeps its size. Scale it in your laser software before cutting.' },
        { q: 'What makes a good picture for laser cutting?', a: 'High contrast and clear edges: a black shape on white works best, as large as you have it. Shading, gradients and photos turn into many small shapes that are slow or impossible to cut.' },
        { q: 'Why does my DXF have so many tiny shapes?', a: 'The tracer picked up specks and noise. Raise “Ignore specks smaller than” in Options before tracing, clean up the picture first, or start from a sharper copy.' },
        { q: 'Can I convert a PDF to DXF?', a: 'Yes, if the PDF holds vector drawings (from CAD or a design program): the lines become DXF lines. A scanned PDF is a picture; convert it to PNG and trace it instead.' },
        { q: 'DXF or SVG for a laser cutter?', a: 'Use whichever your laser software imports. Many hobby laser programs read both; CAD programs and CNC routers usually want DXF.' },
        { q: 'Is my design uploaded?', a: `Tracing runs in your browser for pictures up to ${browser}, so nothing is uploaded for that step. SVG to DXF runs on our server, which deletes the files after 72 hours.` },
      ],
      sources: [
        { label: 'AutoCAD DXF (Drawing Exchange Format)', url: 'https://en.wikipedia.org/wiki/AutoCAD_DXF', publisher: 'Wikipedia' },
        { label: 'VTracer: raster to vector converter', url: 'https://github.com/visioncortex/vtracer', publisher: 'visioncortex' },
        { label: 'Inkscape: export formats', url: 'https://inkscape.org/', publisher: 'Inkscape' },
      ],
      links: [
        { title: 'Tools for this', items: [pair('png', 'svg'), pair('jpg', 'svg'), pair('svg', 'dxf'), pair('pdf', 'dxf'), pair('ai', 'dxf'), pair('eps', 'dxf'), { label: 'Convert to DXF', path: converterPath({ from: null, to: 'dxf' }) }] },
        { title: 'More', items: [{ label: 'Convert a logo to vector', path: `${USE_CASES_PATH}/logo-to-vector` }, { label: 'Use cases', path: USE_CASES_PATH }] },
      ],
    };
  },
};
