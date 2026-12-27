import { type ContentSection } from '../content.ts';
import { converterPath } from '../pages.ts';
import { USE_CASES_PATH, link, pair, seconds, type UseCase } from './kit.ts';

const MS_EPS = 'https://support.microsoft.com/en-us/office/support-for-eps-images-has-been-turned-off-in-office-a069d664-4bcf-415e-a1b5-cbb0c334a840';
const MS_SVG = 'https://support.microsoft.com/en-us/office/edit-svg-images-in-microsoft-365-69f29d39-194a-4072-8c35-dbe5e7ea528c';

/** Four real SVGs from the real-file collection, converted to EMF on the live server (Inkscape 1.2.2) in the weekly run of 8 November 2026. */
const EMF_TEST: ReadonlyArray<readonly [svg: string, ms: number]> = [
  ['HexChat icon', 505],
  ['SVG logo', 533],
  ['Flag of Brazil', 527],
  ['World map (551 KB of paths)', 963],
];

export const VECTOR_IN_WORD_POWERPOINT: UseCase = {
  slug: 'vector-in-word-powerpoint',
  title: 'Insert SVG, EPS or Vector Logos in Word & PowerPoint',
  description: 'Put a sharp vector logo or drawing into Word, PowerPoint or Excel: SVG in Office 2019 and later, EMF for older Office, and what to do with an EPS file Office refuses.',
  heading: 'How do I insert an SVG or EPS into Word or PowerPoint?',
  heroText: 'Drop an EPS, AI or PDF drawing here to turn it into SVG, which Office 2019, 2021, 2024 and Microsoft 365 insert as a sharp, editable vector. Choose EMF instead for older Office.',
  name: 'Put a sharp vector logo into Word or PowerPoint',
  summary: 'Which vector format each Office version takes (SVG or EMF), what to do with an EPS Office refuses, and why your logo looks blurry.',
  from: 'eps',
  to: 'svg',
  linkedFrom: ['eps>svg', 'eps>emf', 'svg>emf', 'svg>wmf', 'pdf>emf', 'ai>emf', 'ai>svg', 'eps>wmf', 'emf', 'wmf', '>emf', '>wmf'],
  updated: '2026-11-08',
  content: () => {
    const sections: ContentSection[] = [
      {
        id: 'which-format',
        title: 'Which format does your Office take?',
        paragraphs: [
          'A logo or drawing stays sharp at any size in a document only if it is a **vector**. Office takes two vector formats: **SVG** (in recent versions) and **EMF**, Windows’ own vector format (in every version). It no longer takes **EPS** at all.',
        ],
        table: {
          head: ['Office version', 'SVG', 'EMF', 'EPS'],
          rows: [
            ['Microsoft 365, Office 2024, 2021, 2019', 'Yes: insert, recolour, edit', 'Yes', 'No (turned off)'],
            ['Office 2016 and older', 'No (some updated 2016 builds can)', 'Yes', 'No (turned off)'],
          ],
        },
        tip: `Microsoft turned off EPS in every Office version for security reasons, because EPS files can contain code, and recommends SVG or EMF instead ([Microsoft Support](${MS_EPS})).`,
      },
      {
        id: 'svg',
        title: 'Insert an SVG (Office 2019 and later)',
        list: {
          ordered: true,
          items: [
            'In Word or PowerPoint, choose **Insert → Pictures → This Device** and pick the SVG.',
            'It stays sharp at any size. Select it and use **Graphics Format** to change its colours.',
            `To edit it shape by shape, right-click it and choose **Convert to Shape** ([Microsoft Support](${MS_SVG})).`,
          ],
        },
      },
      {
        id: 'eps',
        title: 'Got an EPS? Convert it to SVG or EMF',
        list: {
          ordered: true,
          items: [
            `Drop the EPS at the top of this page: it’s set to ${link('eps', 'svg', 'EPS to SVG')}, for Office 2019 and later.`,
            `For Office 2016 or older, convert ${link('eps', 'emf', 'EPS to EMF')} instead.`,
            'Insert the result with Insert → Pictures. AI and PDF logos work the same way: AI to SVG, PDF to EMF.',
          ],
        },
        tip: 'For EPS to SVG, Options can turn the text into shapes, so it looks right even on a computer without the EPS’s fonts.',
      },
      {
        id: 'older-office',
        title: 'Older Office: use EMF',
        paragraphs: [
          `Office 2016 and earlier can’t insert SVG, but every Office version inserts **EMF** (Enhanced Metafile) and keeps it sharp when resized and printed. Convert ${link('svg', 'emf', 'SVG to EMF')}, ${link('pdf', 'emf', 'PDF to EMF')} or ${link('eps', 'emf', 'EPS to EMF')}, then insert it as a picture. In PowerPoint, right-click an EMF and choose **Group → Ungroup** to turn it into editable shapes.`,
          'Choose EMF over WMF: WMF is the older 16-bit version, with fewer features, kept only for very old programs.',
        ],
      },
      {
        id: 'blurry',
        title: 'Why your logo looks blurry in Word or PowerPoint',
        paragraphs: [
          'It is a PNG or JPG (pixels) being stretched or printed larger than it is. Replace it with a vector version, SVG or EMF, and it stays crisp on screen, on a projector and in print. If all you have is a PNG, see [converting a logo to vector](/use-cases/logo-to-vector): tracing it gives an SVG.',
        ],
      },
      {
        id: 'our-test',
        title: 'We tested it: four drawings to EMF',
        paragraphs: [
          'In our weekly test of real files on the live server, four SVG drawings, from a small icon to a detailed world map, were each converted to EMF in about half a second to one second.',
        ],
        table: {
          head: ['SVG', 'Time to EMF'],
          rows: EMF_TEST.map(([svg, ms]) => [svg, seconds(ms)]),
        },
        tip: 'Tested on 8 November 2026 with Inkscape 1.2.2 on our server. The same conversions make EPS and PDF from SVG.',
      },
    ];

    return {
      lead: 'In Microsoft 365 and Office 2019, 2021 and 2024, insert the logo as SVG (Insert → Pictures): it stays sharp and you can recolour it. Office 2016 and older take EMF instead. EPS can’t be inserted in any current Office (Microsoft turned it off for security), so convert an EPS to SVG or EMF first, with the converter at the top of this page.',
      formats: [],
      sections,
      steps: null,
      table: null,
      notes: [],
      faq: [
        { q: 'How do I insert an SVG into Word or PowerPoint?', a: 'In Microsoft 365 or Office 2019, 2021 or 2024, choose Insert → Pictures → This Device and pick the SVG. It stays sharp at any size, and Graphics Format changes its colours. Office 2016 and older can’t insert SVG: convert it to EMF.' },
        { q: 'How do I insert an EPS file into Word?', a: 'Current Word versions can’t: Microsoft turned off EPS in all Office versions for security reasons. Convert the EPS to SVG (Office 2019 and later) or EMF (any Office) and insert that instead.' },
        { q: 'What is an EMF file?', a: 'EMF (Enhanced Metafile) is Windows’ own vector picture format. Word, PowerPoint and Excel insert it in every version and keep it sharp when resized or printed.' },
        { q: 'SVG or EMF for PowerPoint?', a: 'SVG if you have Microsoft 365 or Office 2019 or later: it can be recoloured and converted to shapes. EMF if you use Office 2016 or older, or need the file to work in every Office version.' },
        { q: 'Why is my logo blurry in PowerPoint?', a: 'It is a small PNG or JPG being enlarged. Insert a vector version instead, SVG or EMF; if you only have a PNG, trace it to SVG first.' },
        { q: 'Can I edit an SVG or EMF in PowerPoint?', a: 'Yes. Right-click an SVG and choose Convert to Shape, or right-click an EMF and choose Group → Ungroup; the drawing becomes shapes you can recolour, move or delete.' },
        { q: 'EMF or WMF?', a: 'EMF. WMF is the older 16-bit version of the same idea, with fewer features; use it only for very old programs that need it.' },
      ],
      sources: [
        { label: 'Support for EPS images has been turned off in Office', url: MS_EPS, publisher: 'Microsoft Support' },
        { label: 'Edit SVG images in Microsoft 365', url: MS_SVG, publisher: 'Microsoft Support' },
        { label: 'Windows Metafile and EMF', url: 'https://en.wikipedia.org/wiki/Windows_Metafile', publisher: 'Wikipedia' },
      ],
      links: [
        { title: 'Tools for this', items: [pair('eps', 'svg'), pair('eps', 'emf'), pair('svg', 'emf'), pair('pdf', 'emf'), pair('ai', 'svg'), pair('ai', 'emf'), { label: 'Convert to EMF', path: converterPath({ from: null, to: 'emf' }) }] },
        { title: 'More', items: [{ label: 'Convert a logo to vector', path: `${USE_CASES_PATH}/logo-to-vector` }, { label: 'Use cases', path: USE_CASES_PATH }] },
      ],
    };
  },
};
