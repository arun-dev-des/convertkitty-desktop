import { FREE_PLAN } from '../plan.ts';
import { size, type ContentSection } from '../content.ts';
import { converterPath } from '../pages.ts';
import { USE_CASES_PATH, link, pair, type UseCase } from './kit.ts';

const APPLE_CONVERT = 'https://support.apple.com/en-us/105050';
const APPLE_WEB_ONLY = 'https://support.apple.com/en-us/102447';

/**
 * LibreOffice's nine Pages, Keynote and Numbers test files (writerperfect/qa/unit/data/…/libetonyek/pass), converted on the live server with
 * the same LibreOffice 25.2 command as visitors' files on 8 November 2026 and checked by looking at the PDFs, not only by their being made:
 * Pages 4 and 5 and Numbers '09 kept their text and tables; Keynote 1 converted; Keynote '09, 5 and 6 (the format of every Keynote since 2013)
 * came out as one blank page. Reported to the owner; until it is fixed this page sends Keynote users to iCloud.com.
 */
const IWORK_TEST: ReadonlyArray<readonly [file: string, result: string]> = [
  ['Pages 5 document (the format of today’s Pages)', 'Converted, text kept'],
  ['Pages 4 (’09) document', 'Converted, text and link kept'],
  ['Numbers ’09 spreadsheet', 'Converted, table kept'],
  ['Keynote 1 presentation', 'Converted, slides kept'],
  ['Keynote ’09 to Keynote 6 presentations (5 files)', 'Came out blank: use iCloud.com'],
];

export const OPEN_PAGES_ON_WINDOWS: UseCase = {
  slug: 'open-pages-on-windows',
  title: 'Open Pages, Keynote & Numbers on Windows | ConvertKitty',
  description: 'Open an Apple Pages, Keynote or Numbers file on a Windows PC for free: Apple’s iCloud.com way, which works for all three, and Pages to Word in your browser.',
  heading: 'How do I open a Pages, Keynote or Numbers file on Windows?',
  heroText: 'Drop a Pages document here to turn it into a Word file (DOCX) or PDF. For Keynote and Numbers, Apple’s free iCloud.com gives the best result: the steps are below.',
  name: 'Open Pages, Keynote and Numbers files on Windows',
  summary: 'The free iCloud.com way that works for all three Apple formats, Pages to Word and PDF without an Apple account, and what to ask the sender for.',
  from: 'pages',
  to: 'docx',
  linkedFrom: ['pages>docx', 'pages>pdf', 'pages>doc', 'pages>txt', 'pages', 'key>pptx', 'key>pdf', 'key>ppt', 'key', 'numbers>xlsx', 'numbers>csv', 'numbers>pdf', 'numbers'],
  updated: '2026-11-08',
  content: (limits) => {
    const server = size(limits.maxFileBytes ?? FREE_PLAN.maxFileBytes);
    const sections: ContentSection[] = [
      {
        id: 'why',
        title: 'Why Windows can’t open these files',
        paragraphs: [
          '**Pages**, **Keynote** and **Numbers** are Apple’s word processor, presentation and spreadsheet apps. They exist only for Mac, iPhone and iPad, and Microsoft Office can’t open their files. There are three ways to get at one on a Windows PC:',
        ],
        table: {
          head: ['Way', 'Works for', 'Cost', 'Good to know'],
          rows: [
            ['Ask the sender to export it', 'Pages, Keynote, Numbers', 'Free', 'In the app: Share → Export and Send → Word, PowerPoint or Excel. The best result of all'],
            ['Apple’s iCloud.com in your browser', 'Pages, Keynote, Numbers', 'Free, with an Apple Account', 'Opens and converts the file faithfully; needs an Apple Account'],
            ['The converter on this page', 'Pages documents', 'Free', 'No account; Pages to Word or PDF'],
          ],
        },
      },
      {
        id: 'icloud',
        title: 'Open any Pages, Keynote or Numbers file with iCloud.com',
        paragraphs: [`Apple’s own web apps run in Edge, Chrome or Firefox on Windows, and convert files exactly as the Mac apps do ([Apple Support](${APPLE_CONVERT})).`],
        list: {
          ordered: true,
          items: [
            'Go to **iCloud.com** and sign in with an Apple Account. You can create one free, without an Apple device; a web-only account gets 1 GB of storage.',
            'Open **Pages**, **Keynote** or **Numbers** and drag the file into the browser window to upload it.',
            'Click the **More** button on the file, choose **Download a Copy**, and pick Word, PowerPoint, Excel or PDF.',
            'The converted file downloads to your PC and opens in Office.',
          ],
        },
      },
      {
        id: 'pages-to-word',
        title: 'Convert a Pages document to Word without an Apple Account',
        list: {
          ordered: true,
          items: [
            'Drop the .pages file at the top of this page. It’s already set to Pages to Word (DOCX).',
            `Click **Upload and convert**. Pages files are converted on our server with LibreOffice, and deleted 72 hours later.`,
            `Download the DOCX and open it in Word. Choose ${link('pages', 'pdf', 'Pages to PDF')} instead if you only need to read or print it.`,
          ],
        },
        tip: 'Text, headings, lists and links come through; complex page layouts, text boxes and Apple fonts may shift. Check the result before sending it on.',
      },
      {
        id: 'keynote',
        title: 'Keynote presentations: use iCloud.com',
        paragraphs: [
          'Our tests show that ConvertKitty can’t convert presentations from current Keynote versions yet: they come out blank. Until that is fixed, use iCloud.com (above), which converts Keynote to PowerPoint or PDF properly, or ask the presenter to export a PowerPoint (Share → Export and Send → PowerPoint).',
        ],
      },
      {
        id: 'numbers',
        title: 'Numbers spreadsheets',
        paragraphs: [
          `iCloud.com converts any Numbers file to Excel. ConvertKitty’s ${link('numbers', 'xlsx', 'Numbers to Excel')} converted the older Numbers ’09 spreadsheet in our test with its table; we have not been able to test a file from the current Numbers app, so for important spreadsheets use iCloud.com.`,
        ],
      },
      {
        id: 'our-test',
        title: 'We tested it: nine Apple files',
        paragraphs: [
          'We converted LibreOffice’s collection of real Pages, Keynote and Numbers test files on our server, with the same settings as visitors’ files, and looked at every result, not just whether a file came out. Documents and the spreadsheet converted well. Keynote files from Keynote ’09 onwards did not, which is why this page sends Keynote users to iCloud.com.',
        ],
        table: {
          head: ['Apple file', 'Result'],
          rows: IWORK_TEST.map(([file, result]) => [file, result]),
        },
        tip: 'Tested on 8 November 2026 with LibreOffice 25.2 on our server. Each file took about half a second.',
      },
      {
        id: 'ask',
        title: 'Or ask the sender for a Windows-friendly copy',
        paragraphs: [
          'Whoever made the file can export it in seconds on a Mac, iPhone or iPad: open it, tap **Share**, then **Export and Send**, and choose **Word**, **PowerPoint**, **Excel** or **PDF**. That keeps the most formatting, because Apple’s own app does the conversion.',
        ],
      },
    ];

    return {
      lead: 'Use Apple’s free iCloud.com: sign in with an Apple Account (you can make one without an Apple device), upload the file to Pages, Keynote or Numbers, and choose More → Download a Copy → Word, PowerPoint or Excel. For a Pages document there’s also the converter at the top of this page, which turns it into Word or PDF without an account.',
      formats: [],
      sections,
      steps: null,
      table: null,
      notes: [],
      faq: [
        { q: 'How do I open a Pages file on Windows?', a: 'Convert it to Word: drop it on ConvertKitty’s Pages to DOCX converter, or upload it to Pages on iCloud.com and choose More → Download a Copy → Word. Both are free; iCloud.com needs an Apple Account, ConvertKitty doesn’t.' },
        { q: 'How do I open a Keynote file on Windows?', a: 'Upload it to Keynote on iCloud.com (free with an Apple Account) and choose More → Download a Copy → PowerPoint or PDF. Or ask the presenter to export it from Keynote with Share → Export and Send → PowerPoint.' },
        { q: 'How do I convert Numbers to Excel on Windows?', a: 'Upload the file to Numbers on iCloud.com and choose More → Download a Copy → Excel. ConvertKitty also converts Numbers to Excel; it converted an older Numbers ’09 file in our test, but for important spreadsheets iCloud.com is the safer choice.' },
        { q: 'Can PowerPoint open a Keynote file?', a: 'No. PowerPoint can’t open .key files. Convert the presentation to PowerPoint first, on iCloud.com or in Keynote on a Mac, iPhone or iPad.' },
        { q: 'Do I need an Apple device to use iCloud.com?', a: 'No. Anyone can create a free Apple Account and use Pages, Keynote and Numbers on iCloud.com from a Windows browser; a web-only account gets 1 GB of iCloud storage.' },
        { q: 'Will the formatting survive converting Pages to Word?', a: 'Mostly. Text, headings, lists and links come through; complex layouts, text boxes and Apple-only fonts may shift. Apple’s own export (in the Pages app or on iCloud.com) keeps the most.' },
        { q: 'Is converting Pages to Word on ConvertKitty free?', a: `Yes, completely free, with no account and no sign-up. Pages files are converted on our server with LibreOffice and deleted 72 hours later. Files up to ${server} are accepted.` },
        { q: 'Can I convert Word or PowerPoint to Pages or Keynote?', a: 'There is no need: Pages opens Word documents and Keynote opens PowerPoint files directly, on a Mac, iPhone, iPad or iCloud.com.' },
      ],
      sources: [
        { label: 'Convert Pages, Numbers or Keynote files to Word, Excel, PowerPoint and PDF', url: APPLE_CONVERT, publisher: 'Apple Support' },
        { label: 'Web-only access to iCloud (free Apple Account, 1 GB)', url: APPLE_WEB_ONLY, publisher: 'Apple Support' },
        { label: 'libetonyek: the open-source reader of Apple iWork files', url: 'https://wiki.documentfoundation.org/DLP/Libraries/libetonyek', publisher: 'The Document Foundation' },
        { label: 'Test files used', url: 'https://github.com/LibreOffice/core/tree/master/writerperfect/qa/unit/data', publisher: 'LibreOffice' },
      ],
      links: [
        { title: 'Tools for this', items: [pair('pages', 'docx'), pair('pages', 'pdf'), pair('numbers', 'xlsx'), pair('numbers', 'csv'), { label: 'Pages Converter', path: converterPath({ from: 'pages', to: null }) }] },
        { title: 'More', items: [{ label: 'Document Converter', path: converterPath({ from: null, to: null, hub: 'document' }) }, { label: 'Use cases', path: USE_CASES_PATH }] },
      ],
    };
  },
};
