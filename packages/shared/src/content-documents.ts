import {
  LIVE_DOCUMENT_HUBS,
  LIVE_DOCUMENT_INPUTS,
  DOCUMENT_ONLY_OUTPUT_IDS,
  clientMaxBytes,
  documentInBrowser,
  mediaInBrowser,
  documentInputsFor,
  documentPair,
  inputFormat,
  outputFormat,
  outputsFor,
  documentInputsOfHub,
  hubOfLiveOutput,
  inputsFor,
  isMediaOutput,
} from './catalog.ts';
import { DOCUMENT_GROUP_LABELS, HUB_EXAMPLES, HUB_LABELS, HUB_ONE, HUB_TAB_LABELS, getDocumentFormat, getDocumentOnlyOutput, hubOfGroup, hubOfInput, type DocumentGroup, type DocumentHub } from './documents.ts';
import { getImageOutput } from './images.ts';
import { pageHero } from './content-hero.ts';
import { CONTENT_UPDATED, an, freeAnswer, measuredSpeed, size, type ContentLimits, type ContentLink, type PageContent } from './content.ts';
import { converterPath, converterTitle, type ConverterPage } from './pages.ts';
import { FREE_PLAN } from './plan.ts';
import { CLIENT_MAX_BYTES } from './route.ts';

/**
 * The words on the document converter's pages, written to the same shape as the archive and picture pages (see content.ts). Every
 * claim about a format is meant to be checkable; a field is left out rather than guessed. The entry points are called by content.ts.
 */

/** True for the document overview and for every page about a document format (`/to-pdf` and `/to-jpg` are the picture converter's). */
export function isDocumentPage(page: ConverterPage): boolean {
  if (page.hub) return page.hub !== 'image';
  if (page.extract) return false;
  if (page.from) return inputFormat(page.from)?.category === 'document';
  return !!page.to && outputFormat(page.to)?.category === 'document';
}

/** Facts about a format, for the comparison table. */
interface Facts {
  about: string;
  /** Fixed pages, or text that flows to fit the screen. */
  layout: string;
  editable: string;
  created?: string;
  bestFor: string;
}

const FLOWING = 'Flowing text';
const FIXED = 'Fixed pages';

const FACTS: Record<string, Facts> = {
  docx: {
    about: 'DOCX is the document format of Microsoft Word since 2007: a ZIP of XML files that holds text, styles, tables and pictures. Word, LibreOffice, Google Docs and most word processors open it.',
    layout: FLOWING,
    editable: 'Yes',
    created: 'Microsoft (Office Open XML), 2007',
    bestFor: 'Documents you or others will keep editing',
  },
  doc: {
    about: 'DOC is the binary document format Microsoft Word used until 2003. Newer programs still open it, but it is bigger and less portable than DOCX.',
    layout: FLOWING,
    editable: 'Yes',
    created: 'Microsoft, 1990s',
    bestFor: 'Sending a document to someone with old software',
  },
  docm: {
    about: 'DOCM is a Word document that is allowed to contain macros (small programs). Apart from the macros it is a DOCX; converting it keeps the text and drops the macros.',
    layout: FLOWING,
    editable: 'Yes',
    created: 'Microsoft (Office Open XML), 2007',
    bestFor: 'Word documents with automation',
  },
  dotx: {
    about: 'DOTX is a Word template: a DOCX that new documents are started from. It holds styles and placeholder text; converting it gives the document as it looks.',
    layout: FLOWING,
    editable: 'Yes',
    created: 'Microsoft (Office Open XML), 2007',
    bestFor: 'Starting many documents from one design',
  },
  dot: {
    about: 'DOT is the template format of Word 97 to 2003: the starting point for new documents with styles and placeholder text.',
    layout: FLOWING,
    editable: 'Yes',
    created: 'Microsoft, 1990s',
    bestFor: 'Old Word templates',
  },
  odt: {
    about: 'ODT is the text document of LibreOffice, OpenOffice and other OpenDocument programs: an open format, and a ZIP of XML files. Word opens it too.',
    layout: FLOWING,
    editable: 'Yes',
    created: 'OASIS (OpenDocument standard), 2005',
    bestFor: 'Documents in LibreOffice or other open software',
  },
  rtf: {
    about: 'RTF (Rich Text Format) is a plain text format with formatting codes. Almost every word processor reads it, which made it the usual way to exchange formatted text; it has no real support for modern features.',
    layout: FLOWING,
    editable: 'Yes',
    created: 'Microsoft, 1987',
    bestFor: 'Exchanging formatted text between different programs',
  },
  pages: {
    about: 'Pages is Apple\'s word processor. Its files open only in Pages itself and a few converters; LibreOffice can read many of them.',
    layout: FLOWING,
    editable: 'Yes',
    created: 'Apple, 2005',
    bestFor: 'Documents written on a Mac or iPhone',
  },
  txt: {
    about: 'TXT is plain text with no formatting, fonts or pictures. Every device opens it and it never goes out of date.',
    layout: FLOWING,
    editable: 'Yes',
    created: 'Plain text has no single inventor',
    bestFor: 'Notes, logs and anything that must open everywhere',
  },
  md: {
    about: 'Markdown is plain text with a few marks (# for headings, ** for bold, - for lists) that tools turn into formatted pages. It is the usual format of README files, notes and documentation.',
    layout: FLOWING,
    editable: 'Yes',
    created: 'John Gruber and Aaron Swartz, 2004',
    bestFor: 'Notes, documentation and writing for the web',
  },
  rst: {
    about: 'reStructuredText is the plain text markup of Python documentation: headings are underlined, lists use dashes, and directives add tables, notes and code.',
    layout: FLOWING,
    editable: 'Yes',
    created: 'David Goodger, 2001',
    bestFor: 'Technical documentation',
  },
  tex: {
    about: 'TeX (here LaTeX) is a typesetting language: the document is text with commands, and a program lays it out as pages. It is the standard in mathematics and science for its formulas.',
    layout: 'Fixed pages once typeset',
    editable: 'Yes',
    created: 'Donald Knuth (TeX), 1978; Leslie Lamport (LaTeX), 1984',
    bestFor: 'Papers with formulas, theses and books',
  },
  html: {
    about: 'HTML is the language of web pages. A saved .html file holds the text and structure of a page and shows in any browser.',
    layout: FLOWING,
    editable: 'Yes',
    created: 'Tim Berners-Lee, 1991',
    bestFor: 'Pages for websites and email',
  },
  pdf: {
    about: 'PDF is the document format that looks the same on every device: it fixes where each letter and picture goes on a page. It is made for reading and printing, not for editing.',
    layout: FIXED,
    editable: 'Hard',
    created: 'Adobe, 1993',
    bestFor: 'Sharing and printing documents',
  },
  djvu: {
    about: 'DjVu is a format for scanned pages: it splits each page into text and picture layers, so a scanned book is a fraction of the size of the same pages as a PDF. Few programs open it.',
    layout: FIXED,
    editable: 'No',
    created: 'AT&T Labs, 1996',
    bestFor: 'Scanned books and papers',
  },
  abw: {
    about: 'ABW is the document format of AbiWord, a small free word processor. It is plain XML.',
    layout: FLOWING,
    editable: 'Yes',
    created: 'AbiSource, 1998',
    bestFor: 'Documents written in AbiWord',
  },
  zabw: {
    about: 'ZABW is an AbiWord document compressed with gzip: the same as an ABW, in a smaller file.',
    layout: FLOWING,
    editable: 'Yes',
    created: 'AbiSource, 1998',
    bestFor: 'Documents written in AbiWord',
  },
  hwp: {
    about: 'HWP is the document format of Hangul Word Processor, the word processor most used in South Korea. Few programs outside Korea open it.',
    layout: FLOWING,
    editable: 'Yes',
    created: 'Hancom, 1989',
    bestFor: 'Documents exchanged in Korea',
  },
  lwp: {
    about: 'LWP is the document format of Lotus Word Pro, IBM\'s word processor of the 1990s and 2000s, found in old archives.',
    layout: FLOWING,
    editable: 'Yes',
    created: 'Lotus, 1990s',
    bestFor: 'Opening old Lotus documents',
  },
  wpd: {
    about: 'WPD is the document format of WordPerfect, a word processor popular in the 1980s and 1990s and still used in some law offices.',
    layout: FLOWING,
    editable: 'Yes',
    created: 'WordPerfect Corporation, 1980s',
    bestFor: 'Opening old WordPerfect documents',
  },
  wps: {
    about: 'WPS is the document format of Microsoft Works, the simple word processor that came with Windows PCs until 2009.',
    layout: FLOWING,
    editable: 'Yes',
    created: 'Microsoft, 1980s',
    bestFor: 'Opening old Works documents',
  },
  // ---- outputs only documents make ----
  epub: {
    about: 'EPUB is the open e-book format: the text reflows to fit any screen. Most e-readers except the Kindle, and most reading apps, open it.',
    layout: FLOWING,
    editable: 'With e-book tools',
    created: 'International Digital Publishing Forum, 2007',
    bestFor: 'E-readers and reading apps',
  },
  mobi: {
    about: 'MOBI is the e-book format of Mobipocket, once the format of Kindle e-readers. Older Kindles open it; newer ones prefer EPUB or AZW3. Books bought in a store often have DRM, which stops them from being converted.',
    layout: FLOWING,
    editable: 'With e-book tools',
    created: 'Mobipocket, 2000',
    bestFor: 'Older Kindle devices',
  },
  azw3: {
    about: 'AZW3 (also called KF8) is the Kindle e-book format that replaced MOBI. It supports modern layout and fonts.',
    layout: FLOWING,
    editable: 'With e-book tools',
    created: 'Amazon, 2011',
    bestFor: 'Kindle e-readers',
  },
  lrf: {
    about: 'LRF is the e-book format of Sony\'s older Reader devices.',
    layout: FLOWING,
    editable: 'No',
    created: 'Sony, 2004',
    bestFor: 'Old Sony Reader devices',
  },
  oeb: {
    about: 'OEB (Open eBook) is the folder of files, with an OPF package file, that EPUB grew out of. The result comes as a ZIP of that folder.',
    layout: FLOWING,
    editable: 'Yes',
    created: 'Open eBook Forum, 1999',
    bestFor: 'Tools that read the unpacked e-book',
  },
  pdb: {
    about: 'PDB is a Palm database file; here it is an e-book for Palm devices and the readers that copy them.',
    layout: FLOWING,
    editable: 'No',
    created: 'Palm, 1996',
    bestFor: 'Old Palm devices and their reading apps',
  },
  azw: {
    about: 'AZW is the e-book format of Amazon\'s first Kindles: a Mobipocket file with Amazon\'s own wrapper. Many Kindle store books use it, usually with DRM; a file without DRM can be converted.',
    layout: FLOWING,
    editable: 'With e-book tools',
    created: 'Amazon, 2007',
    bestFor: 'Kindle e-readers',
  },
  azw4: {
    about: 'AZW4 is Amazon\'s Print Replica format: a PDF inside a Kindle wrapper, so the pages keep their look. Converting it takes the PDF out and makes an e-book of its text.',
    layout: FIXED,
    editable: 'No',
    created: 'Amazon, 2012',
    bestFor: 'Kindle books that must look like the printed page',
  },
  prc: {
    about: 'PRC is a Palm or Mobipocket e-book, the extension early Kindle and Mobipocket readers used for MOBI files.',
    layout: FLOWING,
    editable: 'With e-book tools',
    created: 'Palm and Mobipocket, 2000',
    bestFor: 'Old Palm and Mobipocket readers',
  },
  fb2: {
    about: 'FB2 (FictionBook) is an XML e-book format popular in Russia and Eastern Europe. It holds text, structure, metadata and pictures in one file.',
    layout: FLOWING,
    editable: 'With e-book tools',
    created: 'Dmitry Gribov, 2004',
    bestFor: 'Reading apps such as FBReader and PocketBook',
  },
  lit: {
    about: 'LIT is the e-book format of Microsoft Reader, which Microsoft stopped in 2012. Files without DRM can still be converted.',
    layout: FLOWING,
    editable: 'No',
    created: 'Microsoft, 2000',
    bestFor: 'Old Microsoft Reader e-books',
  },
  pml: {
    about: 'PML (Palm Markup Language) is a plain-text e-book format with simple tags for headings and styles, used by eReader on Palm devices.',
    layout: FLOWING,
    editable: 'In a text editor',
    created: 'Palm, 2000',
    bestFor: 'Old eReader books',
  },
  rb: {
    about: 'RB is the e-book format of the Rocket eBook, one of the first e-readers (1998).',
    layout: FLOWING,
    editable: 'No',
    created: 'NuvoMedia, 1998',
    bestFor: 'Rocket eBook readers',
  },
  snb: {
    about: 'SNB is the e-book format of Shanda Bambook e-readers, a ZIP-like package with the text as simple markup.',
    layout: FLOWING,
    editable: 'No',
    created: 'Shanda, 2010',
    bestFor: 'Shanda Bambook e-readers',
  },
  tcr: {
    about: 'TCR is a text e-book compressed in the Psion way, the format of the Psion Series 5 and of some early reading apps. It holds text only.',
    layout: FLOWING,
    editable: 'No',
    created: 'Psion, 1990s',
    bestFor: 'Psion devices',
  },
  htmlz: {
    about: 'HTMLZ is a ZIP of one HTML file with its pictures and style sheet, an e-book format that calibre makes and reads.',
    layout: FLOWING,
    editable: 'Yes, in a text editor',
    created: 'calibre, 2010',
    bestFor: 'Putting an e-book on a web page',
  },
  txtz: {
    about: 'TXTZ is a ZIP of a text file and its pictures: a plain e-book that calibre makes and reads.',
    layout: FLOWING,
    editable: 'Yes, in a text editor',
    created: 'calibre, 2010',
    bestFor: 'Plain text e-books with pictures',
  },
  chm: {
    about: 'CHM (Compiled HTML Help) is Microsoft\'s help file format: many web pages compressed into one file with an index. Some e-books and manuals are published this way.',
    layout: 'Linked pages',
    editable: 'With help-authoring tools',
    created: 'Microsoft, 1997',
    bestFor: 'Software manuals on Windows',
  },
  cbz: {
    about: 'CBZ is a comic book archive: a ZIP of one picture for each page. Comic readers on every platform open it.',
    layout: 'A picture for each page',
    editable: 'By replacing the pictures',
    created: 'Comic reader community, 2000s',
    bestFor: 'Comics and manga',
  },
  cbr: {
    about: 'CBR is a comic book archive: a RAR file of one picture for each page. Comic readers open it, but it is harder to make than CBZ because RAR is a proprietary format.',
    layout: 'A picture for each page',
    editable: 'By replacing the pictures',
    created: 'Comic reader community, 2000s',
    bestFor: 'Comics and manga',
  },
  cbc: {
    about: 'CBC is a comic book collection: a ZIP that lists several comic books (CBZ files) and holds them in one file.',
    layout: 'A picture for each page',
    editable: 'By replacing the pictures',
    created: 'calibre, 2009',
    bestFor: 'A series of comics in one file',
  },
  pptx: {
    about: 'PPTX is the presentation format of Microsoft PowerPoint since 2007: a ZIP of XML files with the slides, their text, pictures and shapes. PowerPoint, LibreOffice Impress, Google Slides and Keynote open it.',
    layout: 'Slides',
    editable: 'Yes',
    created: 'Microsoft (Office Open XML), 2007',
    bestFor: 'Presentations you or others will keep editing',
  },
  ppt: {
    about: 'PPT is the presentation format of PowerPoint 97 to 2003. Newer programs still open it, but it is bigger and has fewer effects than PPTX.',
    layout: 'Slides',
    editable: 'Yes',
    created: 'Microsoft, 1990s',
    bestFor: 'Old PowerPoint versions',
  },
  pptm: {
    about: 'PPTM is a PowerPoint presentation that is allowed to contain macros (small programs). Apart from the macros it is a PPTX; converting it keeps the slides and drops the macros.',
    layout: 'Slides',
    editable: 'Yes',
    created: 'Microsoft (Office Open XML), 2007',
    bestFor: 'Presentations with automation, in PowerPoint',
  },
  ppsx: {
    about: 'PPSX is a PowerPoint slide show: the same slides as a PPTX, but it opens straight into the show instead of the editor. Converting it gives you the slides as a PDF, pictures or an editable presentation.',
    layout: 'Slides',
    editable: 'Yes, after saving as PPTX',
    created: 'Microsoft (Office Open XML), 2007',
    bestFor: 'Handing out a presentation that starts playing',
  },
  pps: {
    about: 'PPS is a PowerPoint 97 to 2003 slide show: the slides of a PPT that open straight into the show. Converting it gives you the slides as a PDF, pictures or an editable presentation.',
    layout: 'Slides',
    editable: 'Yes, after saving as PPT',
    created: 'Microsoft, 1990s',
    bestFor: 'Handing out a presentation that starts playing',
  },
  potx: {
    about: 'POTX is a PowerPoint template: slide layouts, colors and fonts to start new presentations from. Converting it gives you the slides of the template as a PDF, pictures or a presentation.',
    layout: 'Slides',
    editable: 'Yes',
    created: 'Microsoft (Office Open XML), 2007',
    bestFor: 'Starting many presentations with one design',
  },
  pot: {
    about: 'POT is a PowerPoint 97 to 2003 template: slide layouts, colors and fonts to start new presentations from. Converting it gives you the slides of the template as a PDF, pictures or a presentation.',
    layout: 'Slides',
    editable: 'Yes',
    created: 'Microsoft, 1990s',
    bestFor: 'Starting many presentations with one design in old PowerPoint',
  },
  odp: {
    about: 'ODP is OpenDocument Presentation, the open standard presentation format of LibreOffice Impress and OpenOffice. PowerPoint and Google Slides open it too.',
    layout: 'Slides',
    editable: 'Yes',
    created: 'OASIS (OpenDocument), 2005',
    bestFor: 'Presentations that should stay open and portable',
  },
  key: {
    about: 'KEY is the presentation format of Apple Keynote. It opens in Keynote on a Mac, iPhone and iPad and on iCloud.com. ConvertKitty can read it and save the slides as PDF, pictures or PowerPoint, but cannot write Keynote files.',
    layout: 'Slides',
    editable: 'In Keynote',
    created: 'Apple, 2003',
    bestFor: 'Presentations made on a Mac',
  },
  dps: {
    about: 'DPS is the presentation format of WPS Presentation (Kingsoft Office, now WPS Office). It is close to the PowerPoint 97 format, and LibreOffice opens it.',
    layout: 'Slides',
    editable: 'In WPS Office',
    created: 'Kingsoft, 1990s',
    bestFor: 'Presentations from WPS Office',
  },
  xlsx: {
    about: 'XLSX is the spreadsheet format of Microsoft Excel since 2007: a ZIP of XML files with the sheets, cells, formulas, formatting and charts. Excel, LibreOffice Calc, Google Sheets and Numbers open it.',
    layout: 'Cells in sheets',
    editable: 'Yes',
    created: 'Microsoft (Office Open XML), 2007',
    bestFor: 'Tables you want to calculate with',
  },
  xls: {
    about: 'XLS is the spreadsheet format of Excel 97 to 2003. Newer programs still open it, but it holds fewer rows and is bigger than XLSX.',
    layout: 'Cells in sheets',
    editable: 'Yes',
    created: 'Microsoft, 1990s',
    bestFor: 'Old Excel versions',
  },
  xlsm: {
    about: 'XLSM is an Excel workbook that is allowed to contain macros (small programs). Apart from the macros it is an XLSX; converting it keeps the sheets, formulas and formatting and drops the macros.',
    layout: 'Cells in sheets',
    editable: 'Yes',
    created: 'Microsoft (Office Open XML), 2007',
    bestFor: 'Workbooks with automation, in Excel',
  },
  ods: {
    about: 'ODS is OpenDocument Spreadsheet, the open standard spreadsheet format of LibreOffice Calc and OpenOffice. Excel and Google Sheets open it too.',
    layout: 'Cells in sheets',
    editable: 'Yes',
    created: 'OASIS (OpenDocument), 2005',
    bestFor: 'Spreadsheets that should stay open and portable',
  },
  csv: {
    about: 'CSV (comma-separated values) is plain text with one row of a table on each line and the cells separated by commas, semicolons or tabs. Every spreadsheet, database and programming language reads it, but it holds only values: no formulas, formatting or several sheets.',
    layout: 'Rows of cells',
    editable: 'In any text editor',
    created: '1970s',
    bestFor: 'Moving tables between programs and databases',
  },
  numbers: {
    about: 'NUMBERS is the spreadsheet format of Apple Numbers. It opens in Numbers on a Mac, iPhone and iPad and on iCloud.com. ConvertKitty can read it and save the tables as XLSX, XLS, CSV, PDF or pictures, but cannot write Numbers files.',
    layout: 'Cells in sheets',
    editable: 'In Numbers',
    created: 'Apple, 2007',
    bestFor: 'Spreadsheets made on a Mac',
  },
  et: {
    about: 'ET is the spreadsheet format of WPS Spreadsheets (Kingsoft Office, now WPS Office). It is close to the Excel 97 format, and LibreOffice opens it.',
    layout: 'Cells in sheets',
    editable: 'In WPS Office',
    created: 'Kingsoft, 1990s',
    bestFor: 'Spreadsheets from WPS Office',
  },
  xps: {
    about: 'XPS (XML Paper Specification) is a fixed-layout document format from Microsoft, like PDF. Windows opens it with its XPS viewer, and few other programs do.',
    layout: FIXED,
    editable: 'No',
    created: 'Microsoft, 2006',
    bestFor: 'Documents printed to "Microsoft XPS Document Writer"',
  },
  mp3: {
    about: 'MP3 is the most widely played audio format: music compressed to about a tenth of its size, which every phone, player and car stereo plays. Converting makes a new file: the sound is decoded and written again, so converting from a lossy format never brings back what was lost.',
    layout: 'A stream of sound',
    editable: 'In audio editors',
    created: 'Fraunhofer, 1993',
    bestFor: 'Music on any device',
  },
  wav: {
    about: 'WAV is uncompressed audio from Microsoft and IBM: every sample is kept, so files are large (about 10 MB a minute) and editing programs love them. Converting makes a new file: the sound is decoded and written again, so converting from a lossy format never brings back what was lost.',
    layout: 'A stream of sound',
    editable: 'In audio editors',
    created: 'Microsoft and IBM, 1991',
    bestFor: 'Audio editing and recording',
  },
  flac: {
    about: 'FLAC compresses audio to about half its size without losing anything: decoding gives back exactly what went in. Converting makes a new file: the sound is decoded and written again, so converting from a lossy format never brings back what was lost.',
    layout: 'A stream of sound',
    editable: 'In audio editors',
    created: 'Xiph.Org, 2001',
    bestFor: 'Keeping music at full quality',
  },
  aac: {
    about: 'AAC is the successor of MP3: it sounds better at the same size. A bare .aac file is a stream of AAC frames; the usual home of AAC is the M4A file. Converting makes a new file: the sound is decoded and written again, so converting from a lossy format never brings back what was lost.',
    layout: 'A stream of sound',
    editable: 'In audio editors',
    created: 'MPEG, 1997',
    bestFor: 'Music on phones and streaming',
  },
  m4a: {
    about: 'M4A is audio (usually AAC or Apple Lossless) in an MP4 file, the format of iTunes, Apple Music and iPhone voice memos. Converting makes a new file: the sound is decoded and written again, so converting from a lossy format never brings back what was lost.',
    layout: 'A stream of sound',
    editable: 'In audio editors',
    created: 'Apple, 2001',
    bestFor: 'Music in iTunes and on iPhones',
  },
  m4b: {
    about: 'M4B is the same as M4A with a different name: audiobooks and podcasts use it so players remember where you stopped and can jump between chapters. Converting makes a new file: the sound is decoded and written again, so converting from a lossy format never brings back what was lost.',
    layout: 'A stream of sound',
    editable: 'In audio editors',
    created: 'Apple, 2005',
    bestFor: 'Audiobooks',
  },
  oga: {
    about: 'OGA is Ogg Vorbis audio: free, open and good at low bit rates. Many Linux players, games and web apps use it. Converting makes a new file: the sound is decoded and written again, so converting from a lossy format never brings back what was lost.',
    layout: 'A stream of sound',
    editable: 'In audio editors',
    created: 'Xiph.Org, 2000',
    bestFor: 'Free and open audio',
  },
  opus: {
    about: 'Opus is the newest open audio format: it sounds better than MP3 and AAC at low bit rates and handles both speech and music. WhatsApp voice messages and Discord use it. Converting makes a new file: the sound is decoded and written again, so converting from a lossy format never brings back what was lost.',
    layout: 'A stream of sound',
    editable: 'In audio editors',
    created: 'IETF, 2012',
    bestFor: 'Voice messages and streaming',
  },
  weba: {
    about: 'WEBA is audio in a WebM file, usually Opus or Vorbis: the audio-only form of WebM, made for web browsers. Converting makes a new file: the sound is decoded and written again, so converting from a lossy format never brings back what was lost.',
    layout: 'A stream of sound',
    editable: 'In audio editors',
    created: 'Google, 2010',
    bestFor: 'Audio on web pages',
  },
  wma: {
    about: 'WMA is Microsoft\'s audio format, once the default of Windows Media Player and many portable players. Converting makes a new file: the sound is decoded and written again, so converting from a lossy format never brings back what was lost.',
    layout: 'A stream of sound',
    editable: 'In audio editors',
    created: 'Microsoft, 1999',
    bestFor: 'Old Windows and portable players',
  },
  aiff: {
    about: 'AIFF is Apple\'s uncompressed audio format, the Mac counterpart of WAV: every sample is kept. Converting makes a new file: the sound is decoded and written again, so converting from a lossy format never brings back what was lost.',
    layout: 'A stream of sound',
    editable: 'In audio editors',
    created: 'Apple, 1988',
    bestFor: 'Audio editing on a Mac',
  },
  aif: {
    about: 'AIF is the short name of AIFF, Apple\'s uncompressed audio format: the same files as .aiff. Converting makes a new file: the sound is decoded and written again, so converting from a lossy format never brings back what was lost.',
    layout: 'A stream of sound',
    editable: 'In audio editors',
    created: 'Apple, 1988',
    bestFor: 'Audio editing on a Mac',
  },
  aifc: {
    about: 'AIFC (AIFF-C) is AIFF that may be compressed or have its samples in the other byte order; older Macs and some editing programs use it. Converting makes a new file: the sound is decoded and written again, so converting from a lossy format never brings back what was lost.',
    layout: 'A stream of sound',
    editable: 'In audio editors',
    created: 'Apple, 1991',
    bestFor: 'Old Mac audio editing',
  },
  ac3: {
    about: 'AC3 is Dolby Digital: the audio of DVDs, many Blu-rays and TV broadcasts, up to 5.1 channels. Files for home cinema equipment use it. Converting makes a new file: the sound is decoded and written again, so converting from a lossy format never brings back what was lost.',
    layout: 'A stream of sound',
    editable: 'In audio editors',
    created: 'Dolby, 1992',
    bestFor: 'Home cinema equipment',
  },
  amr: {
    about: 'AMR is the audio format of mobile phone voice calls and old voice memos: tiny files, made for speech, not music. Converting makes a new file: the sound is decoded and written again, so converting from a lossy format never brings back what was lost.',
    layout: 'A stream of sound',
    editable: 'In audio editors',
    created: '3GPP, 1999',
    bestFor: 'Phone voice recordings',
  },
  au: {
    about: 'AU is the audio format of Sun and NeXT computers, simple and old; Unix tools and some programming libraries still read it. Converting makes a new file: the sound is decoded and written again, so converting from a lossy format never brings back what was lost.',
    layout: 'A stream of sound',
    editable: 'In audio editors',
    created: 'Sun Microsystems, 1992',
    bestFor: 'Unix programs and scientific tools',
  },
  caf: {
    about: 'CAF (Core Audio Format) is Apple\'s audio container: it holds any audio codec and files over 4 GB, and Apple\'s system sounds use it. Converting makes a new file: the sound is decoded and written again, so converting from a lossy format never brings back what was lost.',
    layout: 'A stream of sound',
    editable: 'In audio editors',
    created: 'Apple, 2005',
    bestFor: 'Mac and iOS audio work',
  },
  voc: {
    about: 'VOC is the sound file of Creative Labs\' Sound Blaster cards, the format of DOS games and old sound effects. Converting makes a new file: the sound is decoded and written again, so converting from a lossy format never brings back what was lost.',
    layout: 'A stream of sound',
    editable: 'In audio editors',
    created: 'Creative Labs, 1989',
    bestFor: 'Old DOS games and sound effects',
  },
  dss: {
    about: 'DSS (Digital Speech Standard) is the voice recording format of Olympus and Philips dictation recorders. Converting makes a new file: the sound is decoded and written again, so converting from a lossy format never brings back what was lost.',
    layout: 'A stream of sound',
    editable: 'In audio editors',
    created: 'Olympus, 1990s',
    bestFor: 'Dictation recorders',
  },
  svg: {
    about: 'SVG is the web\'s vector picture format: shapes, paths and text described in XML, so the drawing stays sharp at any size. Every browser draws it, and design programs open it.',
    layout: 'Shapes, paths and text',
    editable: 'In drawing programs',
    created: 'W3C, 2001',
    bestFor: 'Logos, icons and diagrams on the web',
  },
  ttf: {
    about: 'TTF (TrueType) is the font format of Windows and macOS since the 1990s: the letter shapes as curves, with spacing and hints for small sizes. Every operating system, office program and design tool installs it, and browsers load it too.',
    layout: 'Letter shapes (curves)',
    editable: 'In font editors',
    created: 'Apple and Microsoft, 1991',
    bestFor: 'Fonts to install on a computer',
  },
  otf: {
    about: 'OTF (OpenType) is the modern font format by Adobe and Microsoft: it holds PostScript or TrueType outlines and can add ligatures, small capitals and other typographic features. Every operating system installs it.',
    layout: 'Letter shapes (curves)',
    editable: 'In font editors',
    created: 'Adobe and Microsoft, 1996',
    bestFor: 'Fonts for print and design with extra typographic features',
  },
  woff: {
    about: 'WOFF (Web Open Font Format) is a TTF or OTF font compressed for web pages: smaller to download, and every browser loads it with @font-face. It is a web format; operating systems do not install it.',
    layout: 'Letter shapes (curves)',
    editable: 'In font editors',
    created: 'Mozilla, Opera and Microsoft, 2009',
    bestFor: 'Fonts on web pages',
  },
  woff2: {
    about: 'WOFF2 is the newest web font format: it compresses a font about 30% more than WOFF, and every current browser loads it with @font-face. It is a web format; operating systems do not install it.',
    layout: 'Letter shapes (curves)',
    editable: 'In font editors',
    created: 'Google and Mozilla, 2016',
    bestFor: 'The smallest fonts on web pages',
  },
  eot: {
    about: 'EOT (Embedded OpenType) is the web font format of Internet Explorer 6 to 11. No other browser reads it; new sites use WOFF2 instead. It is only needed for very old Internet Explorer.',
    layout: 'Letter shapes (curves)',
    editable: 'In font editors',
    created: 'Microsoft, 1997',
    bestFor: 'Web fonts for old Internet Explorer',
  },
  mp4: {
    about: 'MP4 is the video format that plays everywhere: phones, browsers, TVs and social networks. It usually holds H.264 pictures and AAC sound. Converting makes a new file: the video is decoded and encoded again, so converting from a format that lost detail never brings it back.',
    layout: 'Moving pictures and sound',
    editable: 'In video editors',
    created: 'MPEG, 2001',
    bestFor: 'Video that must play on any device',
  },
  mov: {
    about: 'MOV is Apple\'s QuickTime video format, made by iPhones, Macs and many cameras. It is close kin to MP4 and plays in most programs. Converting makes a new file: the video is decoded and encoded again, so converting from a format that lost detail never brings it back.',
    layout: 'Moving pictures and sound',
    editable: 'In video editors',
    created: 'Apple, 1991',
    bestFor: 'Footage from Apple devices and video editing on a Mac',
  },
  mkv: {
    about: 'MKV (Matroska) is a flexible open container that can hold any number of video, sound and subtitle tracks. Media players love it; phones and some TVs do not. Converting makes a new file: the video is decoded and encoded again, so converting from a format that lost detail never brings it back.',
    layout: 'Moving pictures and sound',
    editable: 'In video editors',
    created: 'Matroska team, 2002',
    bestFor: 'Films with several sound tracks and subtitles',
  },
  avi: {
    about: 'AVI is Microsoft\'s old video container from 1992. Plenty of older cameras, players and editing programs still use it. Converting makes a new file: the video is decoded and encoded again, so converting from a format that lost detail never brings it back.',
    layout: 'Moving pictures and sound',
    editable: 'In video editors',
    created: 'Microsoft, 1992',
    bestFor: 'Old software and players',
  },
  webm: {
    about: 'WebM is a free video format made for the web: VP8 or VP9 pictures with Vorbis or Opus sound, played by every modern browser. Converting makes a new file: the video is decoded and encoded again, so converting from a format that lost detail never brings it back.',
    layout: 'Moving pictures and sound',
    editable: 'In video editors',
    created: 'Google, 2010',
    bestFor: 'Video on web pages',
  },
  wmv: {
    about: 'WMV is Windows Media Video, Microsoft\'s video format for Windows Media Player and old Windows programs. Converting makes a new file: the video is decoded and encoded again, so converting from a format that lost detail never brings it back.',
    layout: 'Moving pictures and sound',
    editable: 'In video editors',
    created: 'Microsoft, 1999',
    bestFor: 'Old Windows software',
  },
  flv: {
    about: 'FLV is Flash Video, the format of the Flash Player era (early YouTube). Few programs make it today. Converting makes a new file: the video is decoded and encoded again, so converting from a format that lost detail never brings it back.',
    layout: 'Moving pictures and sound',
    editable: 'In video editors',
    created: 'Macromedia, 2002',
    bestFor: 'Old Flash players and websites',
  },
  m4v: {
    about: 'M4V is an MP4 video that iTunes and Apple devices use, sometimes with copy protection (which cannot be converted). Converting makes a new file: the video is decoded and encoded again, so converting from a format that lost detail never brings it back.',
    layout: 'Moving pictures and sound',
    editable: 'In video editors',
    created: 'Apple, 2001',
    bestFor: 'Videos from iTunes and Apple TV',
  },
  '3gp': {
    about: '3GP is a small video format made for old mobile phones, with low resolution and heavy compression. Converting makes a new file: the video is decoded and encoded again, so converting from a format that lost detail never brings it back.',
    layout: 'Moving pictures and sound',
    editable: 'In video editors',
    created: '3GPP, 1999',
    bestFor: 'Tiny videos for old phones',
  },
  '3g2': {
    about: '3G2 is the 3GP video format of the CDMA phone networks (3GPP2): small files for old mobile phones. Converting makes a new file: the video is decoded and encoded again, so converting from a format that lost detail never brings it back.',
    layout: 'Moving pictures and sound',
    editable: 'In video editors',
    created: '3GPP2, 2001',
    bestFor: 'Tiny videos for old phones',
  },
  '3gpp': {
    about: '3GPP is another name for 3GP: the small video format of old mobile phones. Converting makes a new file: the video is decoded and encoded again, so converting from a format that lost detail never brings it back.',
    layout: 'Moving pictures and sound',
    editable: 'In video editors',
    created: '3GPP, 1999',
    bestFor: 'Tiny videos for old phones',
  },
  mpg: {
    about: 'MPG is MPEG-1 or MPEG-2 video: the format of video CDs, DVDs, early digital cameras and TV recorders. Converting makes a new file: the video is decoded and encoded again, so converting from a format that lost detail never brings it back.',
    layout: 'Moving pictures and sound',
    editable: 'In video editors',
    created: 'MPEG, 1993',
    bestFor: 'DVD-era video',
  },
  dat: {
    about: 'DAT is the film of a Video CD: MPEG-1 pictures and sound in the files AVSEQ01.DAT, AVSEQ02.DAT… of the disc\'s MPEGAV folder, stored as CD-ROM XA sectors. Most players and editors made today do not open it; as MP4 it plays on any phone, TV or computer. A winmail.dat (or ATT00001.dat) that came with an e-mail is something else: Outlook\'s pack of the mail\'s attachments. Drop it here and its attachments come out, opened in your browser. Other programs also use .dat for their own data, and only Video CD tracks can be converted.',
    layout: 'Moving pictures and sound',
    editable: 'In video editors, once converted',
    created: 'Philips, Sony, JVC and Matsushita, 1993',
    bestFor: 'Films and home videos on Video CDs (VCD)',
  },
  mpeg: {
    about: 'MPEG is MPEG-1 or MPEG-2 video, the same as MPG with a longer name: the format of video CDs, DVDs and early digital cameras. Converting makes a new file: the video is decoded and encoded again, so converting from a format that lost detail never brings it back.',
    layout: 'Moving pictures and sound',
    editable: 'In video editors',
    created: 'MPEG, 1993',
    bestFor: 'DVD-era video',
  },
  mod: {
    about: 'MOD is the format of JVC camcorders: MPEG-2 video from the memory card or hard disk, saved under another name. Converting makes a new file: the video is decoded and encoded again, so converting from a format that lost detail never brings it back.',
    layout: 'Moving pictures and sound',
    editable: 'In video editors',
    created: 'JVC, 2000s',
    bestFor: 'Footage from JVC camcorders',
  },
  vob: {
    about: 'VOB is the video file of a DVD: MPEG-2 pictures and sound (often AC-3) in pieces of up to 1 GB. Copy-protected discs cannot be converted. Converting makes a new file: the video is decoded and encoded again, so converting from a format that lost detail never brings it back.',
    layout: 'Moving pictures and sound',
    editable: 'In video editors',
    created: 'DVD Forum, 1996',
    bestFor: 'Video ripped from a DVD you own',
  },
  ts: {
    about: 'TS is an MPEG transport stream, the format of digital TV broadcasts and of the pieces of streamed video (HLS). Converting makes a new file: the video is decoded and encoded again, so converting from a format that lost detail never brings it back.',
    layout: 'Moving pictures and sound',
    editable: 'In video editors',
    created: 'MPEG, 1995',
    bestFor: 'Recorded digital TV and streaming pieces',
  },
  mts: {
    about: 'MTS is AVCHD video, recorded by many Sony and Panasonic camcorders onto memory cards: H.264 pictures in a transport stream. Converting makes a new file: the video is decoded and encoded again, so converting from a format that lost detail never brings it back.',
    layout: 'Moving pictures and sound',
    editable: 'In video editors',
    created: 'Sony and Panasonic, 2006',
    bestFor: 'Footage from AVCHD camcorders',
  },
  m2ts: {
    about: 'M2TS is the transport stream of Blu-ray discs and AVCHD camcorders: H.264 or MPEG-2 pictures with timestamps added. Converting makes a new file: the video is decoded and encoded again, so converting from a format that lost detail never brings it back.',
    layout: 'Moving pictures and sound',
    editable: 'In video editors',
    created: 'Blu-ray Disc Association, 2006',
    bestFor: 'Blu-ray and camcorder video',
  },
  mxf: {
    about: 'MXF (Material Exchange Format) is the video container of professional cameras and TV stations. Converting makes a new file: the video is decoded and encoded again, so converting from a format that lost detail never brings it back.',
    layout: 'Moving pictures and sound',
    editable: 'In video editors',
    created: 'SMPTE, 2004',
    bestFor: 'Professional camera footage',
  },
  dv: {
    about: 'DV is the video format of digital tape camcorders: little compressed, big files, one picture at a time. Converting makes a new file: the video is decoded and encoded again, so converting from a format that lost detail never brings it back.',
    layout: 'Moving pictures and sound',
    editable: 'In video editors',
    created: 'Sony, Panasonic and others, 1995',
    bestFor: 'Footage from tape camcorders',
  },
  dvr: {
    about: 'DVR-MS is the recording format of Windows Media Center: MPEG-2 pictures inside a Windows Media file. Converting makes a new file: the video is decoded and encoded again, so converting from a format that lost detail never brings it back.',
    layout: 'Moving pictures and sound',
    editable: 'In video editors',
    created: 'Microsoft, 2004',
    bestFor: 'TV recorded with Windows Media Center',
  },
  ogv: {
    about: 'OGV is Ogg Theora video: a free, open format that Linux players and some websites use. Converting makes a new file: the video is decoded and encoded again, so converting from a format that lost detail never brings it back.',
    layout: 'Moving pictures and sound',
    editable: 'In video editors',
    created: 'Xiph.Org, 2004',
    bestFor: 'Free and open video',
  },
  ogg: {
    about: 'OGG is the Ogg container: usually Ogg Vorbis audio, sometimes with Theora video. Only files with video can become video here; the sound can become any audio format. Converting makes a new file: the video is decoded and encoded again, so converting from a format that lost detail never brings it back.',
    layout: 'Moving pictures and sound',
    editable: 'In video editors',
    created: 'Xiph.Org, 2000',
    bestFor: 'Free and open audio and video',
  },
  rm: {
    about: 'RM is RealMedia, the streaming video format of RealPlayer in the 1990s and 2000s. Converting makes a new file: the video is decoded and encoded again, so converting from a format that lost detail never brings it back.',
    layout: 'Moving pictures and sound',
    editable: 'In video editors',
    created: 'RealNetworks, 1997',
    bestFor: 'Old streaming video',
  },
  rmvb: {
    about: 'RMVB is RealMedia with a variable bit rate: the same old RealPlayer video with better quality for its size. Converting makes a new file: the video is decoded and encoded again, so converting from a format that lost detail never brings it back.',
    layout: 'Moving pictures and sound',
    editable: 'In video editors',
    created: 'RealNetworks, 2001',
    bestFor: 'Old streaming video',
  },
  swf: {
    about: 'SWF is a Flash animation or video. Its animations are code, so only the video and pictures of a Flash file can be converted, not games or programs. Converting makes a new file: the video is decoded and encoded again, so converting from a format that lost detail never brings it back.',
    layout: 'Moving pictures and sound',
    editable: 'In video editors',
    created: 'Macromedia, 1996',
    bestFor: 'Old Flash movies',
  },
  cavs: {
    about: 'CAVS is the raw video stream of the Chinese AVS standard. Nothing here can read or prove it, so it cannot be converted. Converting makes a new file: the video is decoded and encoded again, so converting from a format that lost detail never brings it back.',
    layout: 'Moving pictures and sound',
    editable: 'In video editors',
    created: 'AVS Workgroup, 2005',
    bestFor: '(not supported)',
  },
  wtv: {
    about: 'WTV is the recording format of Windows 7 and later Media Center. Nothing here can read or prove it, so it cannot be converted. Converting makes a new file: the video is decoded and encoded again, so converting from a format that lost detail never brings it back.',
    layout: 'Moving pictures and sound',
    editable: 'In video editors',
    created: 'Microsoft, 2009',
    bestFor: '(not supported)',
  },
  svgz: {
    about: 'SVGZ is an SVG compressed with gzip: the same drawing in a smaller file. Browsers and most design programs open it.',
    layout: 'Shapes, paths and text',
    editable: 'In drawing programs',
    created: 'W3C, 2001',
    bestFor: 'Logos and icons that should download quickly',
  },
  ai: {
    about: 'AI is Adobe Illustrator\'s own format. Modern AI files contain a PDF of the drawing, which is what is read here; very old ones, or files saved without PDF compatibility, may not open.',
    layout: 'Shapes, paths and text',
    editable: 'In drawing programs',
    created: 'Adobe, 1987',
    bestFor: 'Illustrator drawings',
  },
  cdr: {
    about: 'CDR is CorelDRAW\'s drawing format. Files from CorelDRAW X3 onwards open; the newest versions may lose some effects. A drawing with more than 300 MB of pictures inside is refused with a reason: shrink the pictures in CorelDRAW (Bitmaps > Resample) and convert again.',
    layout: 'Shapes, paths and text',
    editable: 'In drawing programs',
    created: 'Corel, 1989',
    bestFor: 'CorelDRAW drawings',
  },
  emf: {
    about: 'EMF (Enhanced Metafile) is a Windows vector format that Office programs use for graphics pasted into documents.',
    layout: 'Shapes, paths and text',
    editable: 'In drawing programs',
    created: 'Microsoft, 1993',
    bestFor: 'Graphics inside Word and PowerPoint',
  },
  wmf: {
    about: 'WMF (Windows Metafile) is the older 16-bit Windows vector format, still found in Office clip art.',
    layout: 'Shapes, paths and text',
    editable: 'In drawing programs',
    created: 'Microsoft, 1990',
    bestFor: 'Old Office clip art',
  },
  vsd: {
    about: 'VSD is the drawing format of Microsoft Visio, used for diagrams and flowcharts. Only the first page of a drawing is converted.',
    layout: 'Shapes, paths and text',
    editable: 'In drawing programs',
    created: 'Microsoft (Visio), 1992',
    bestFor: 'Diagrams and flowcharts',
  },
  cgm: {
    about: 'CGM (Computer Graphics Metafile) is an old standard for technical illustrations and CAD exchange.',
    layout: 'Shapes, paths and text',
    editable: 'In drawing programs',
    created: 'ISO, 1987',
    bestFor: 'Technical illustrations',
  },
  sk: {
    about: 'SK is the drawing format of Sketch (later Skencil), an open source drawing program for Linux.',
    layout: 'Shapes, paths and text',
    editable: 'In drawing programs',
    created: 'Bernhard Herzog, 1998',
    bestFor: 'Skencil drawings',
  },
  sk1: {
    about: 'SK1 is the drawing format of sK1, an open source vector drawing program for print design.',
    layout: 'Shapes, paths and text',
    editable: 'In drawing programs',
    created: 'sK1 Project, 2000s',
    bestFor: 'sK1 drawings',
  },
  // ---- what a page becomes, when the output is a picture or drawing ----
  jpg: { about: 'JPG is the most common photo format. A page converted to JPG is a picture of it: the text can no longer be selected, but every device shows it.', layout: 'A picture', editable: 'No', created: 'Joint Photographic Experts Group, 1992', bestFor: 'Pictures of pages for sharing' },
  png: { about: 'PNG keeps every pixel as it was, which keeps the sharp edges of text. A page converted to PNG is a picture of it, with the text no longer selectable.', layout: 'A picture', editable: 'No', created: 'PNG Development Group, 1996', bestFor: 'Sharp pictures of text pages' },
  webp: { about: 'WebP is a web picture format from Google that makes smaller pictures than JPG or PNG. A page converted to WebP is a picture of it.', layout: 'A picture', editable: 'No', created: 'Google, 2010', bestFor: 'Small pictures of pages on websites' },
  avif: { about: 'AVIF is a newer picture format that gives smaller files than JPG or WebP. A page converted to AVIF is a picture of it.', layout: 'A picture', editable: 'No', created: 'Alliance for Open Media, 2019', bestFor: 'The smallest pictures of pages' },
  bmp: { about: 'BMP is the plain bitmap format of Windows. A page converted to BMP is a large, uncompressed picture of it.', layout: 'A picture', editable: 'No', created: 'Microsoft', bestFor: 'Old software that needs bitmaps' },
  gif: { about: 'GIF is a picture format with at most 256 colors. A page converted to GIF is a picture of it, which suits text and simple graphics better than photographs.', layout: 'A picture', editable: 'No', created: 'CompuServe, 1987', bestFor: 'Simple page pictures' },
  ico: { about: 'ICO is the Windows icon format, at most 256 × 256 pixels. A page converted to ICO is a tiny picture of it.', layout: 'A picture', editable: 'No', created: 'Microsoft', bestFor: 'Icons' },
  psd: { about: 'PSD is the working file of Adobe Photoshop. A page converted to PSD is a picture of it on a single layer, for editing in Photoshop.', layout: 'A picture', editable: 'In Photoshop', created: 'Adobe', bestFor: 'Editing a page as a picture' },
  tiff: { about: 'TIFF keeps pictures without losing quality and can hold several pages in one file, which makes it common in scanning and printing.', layout: 'Pictures of pages', editable: 'No', created: 'Aldus, 1986 (now Adobe)', bestFor: 'Archiving and printing pages as pictures' },
  eps: { about: 'EPS (Encapsulated PostScript) is a single-page PostScript graphic that print and design programs place into other documents.', layout: 'A drawing', editable: 'In drawing programs', created: 'Adobe, 1987', bestFor: 'Print and layout work' },
  ps: { about: 'PS (PostScript) is the page description language printers understand. A .ps file describes one or more pages of text and graphics.', layout: FIXED, editable: 'Hard', created: 'Adobe, 1982', bestFor: 'Sending documents to printers' },
  dxf: { about: 'DXF (Drawing Exchange Format) is the CAD format AutoCAD and many other drawing programs exchange. It holds lines, curves and text of a drawing.', layout: 'A drawing', editable: 'In CAD programs', created: 'Autodesk, 1982', bestFor: 'Moving drawings between CAD programs' },
};

function facts(id: string): Facts {
  return FACTS[id] ?? { about: `${id.toUpperCase()} is a document format.`, layout: '—', editable: '—', bestFor: '—' };
}

const label = (id: string) => inputFormat(id)?.label ?? outputFormat(id)?.label ?? id.toUpperCase();
const ext = (id: string) => getDocumentFormat(id)?.extensions[0] ?? getDocumentOnlyOutput(id)?.extension ?? getImageOutput(id)?.extension ?? `.${id}`;
const linksTo = (pages: ConverterPage[]): ContentLink[] => pages.map((p) => ({ label: converterTitle(p) ?? 'Home', path: converterPath(p) }));
const hubPage = (hub: DocumentHub): ConverterPage => ({ from: null, to: null, hub });
/** "Spreadsheet converter": the crumb that leads to a hub. */
const hubCrumb = (hub: DocumentHub) => ({ label: `${HUB_LABELS[hub]} converter`, path: converterPath(hubPage(hub)) });
/** "All spreadsheet formats": the link at the foot of a page. */
const allOf = (hub: DocumentHub) => ({ title: `All ${HUB_LABELS[hub].toLowerCase()} formats`, items: linksTo([hubPage(hub)]) });

const RASTER = ['jpg', 'png', 'webp', 'avif', 'bmp', 'gif', 'ico', 'psd', 'tiff'];
const EBOOK = ['epub', 'mobi', 'azw3', 'lrf', 'oeb', 'pdb'];
const OFFICE = ['abw', 'doc', 'docm', 'docx', 'dot', 'dotx', 'hwp', 'lwp', 'odt', 'pages', 'rtf', 'wpd', 'wps', 'zabw'];
const OLD_WORD_PROCESSORS = ['abw', 'zabw', 'hwp', 'lwp', 'wpd', 'wps', 'pages'];
/** The quality an audio output is written at. */
const AUDIO_QUALITY: Record<string, string> = {
  mp3: 'variable bit rate, about 190 kbit/s',
  aac: '192 kbit/s',
  m4a: '192 kbit/s',
  wma: '192 kbit/s',
};
/** Spreadsheets and presentations, opened by LibreOffice Calc and Impress. */
const SPREADSHEETS = ['csv', 'et', 'numbers', 'ods', 'xls', 'xlsm', 'xlsx'];
const PRESENTATIONS = ['dps', 'key', 'odp', 'pot', 'potx', 'pps', 'ppsx', 'ppt', 'pptm', 'pptx'];
/** The Microsoft Office formats among them: CloudConvert converts these with Office itself, we use LibreOffice. */
const MICROSOFT_OFFICE = ['xls', 'xlsm', 'xlsx', 'pot', 'potx', 'pps', 'ppsx', 'ppt', 'pptm', 'pptx'];
/** Vector graphics, drawn by Inkscape. */
const VECTORS = ['svg', 'svgz', 'ai', 'cdr', 'emf', 'wmf', 'vsd', 'cgm', 'sk', 'sk1'];
/** Audio, read and written by ffmpeg. */
const FONTS = ['ttf', 'otf', 'woff', 'woff2', 'eot'];
const VIDEO_FORMATS = ['mp4', 'mov', 'mkv', 'avi', 'webm', 'wmv', 'flv', 'm4v', '3gp', '3g2', '3gpp', 'mpg', 'mpeg', 'dat', 'mod', 'vob', 'ts', 'mts', 'm2ts', 'mxf', 'dv', 'dvr', 'ogv', 'ogg', 'rm', 'rmvb', 'swf', 'cavs', 'wtv'];
const WRITTEN_VIDEO = ['mp4', 'mov', 'mkv', 'avi', 'webm', 'wmv', 'flv'];
const AUDIO_FORMATS = ['mp3', 'wav', 'flac', 'aac', 'm4a', 'm4b', 'oga', 'opus', 'weba', 'wma', 'aiff', 'aif', 'aifc', 'ac3', 'amr', 'au', 'caf', 'voc', 'dss'];
/** The audio formats that lose sound when they are made. */
const LOSSY_AUDIO = ['mp3', 'aac', 'm4a', 'm4b', 'oga', 'opus', 'weba', 'wma', 'ac3', 'amr'];
/** E-books, read and written by calibre. */
const EBOOKS = ['epub', 'mobi', 'azw3', 'azw', 'azw4', 'prc', 'pdb', 'fb2', 'lit', 'lrf', 'pml', 'rb', 'snb', 'tcr', 'htmlz', 'txtz', 'chm', 'cbz', 'cbr', 'cbc'];
/** The e-books that are pictures of pages. */
const COMICS = ['cbz', 'cbr', 'cbc'];
/** Apple's and Kingsoft's formats, read by LibreOffice's import filters. */
const OTHER_OFFICE = ['numbers', 'key', 'et', 'dps'];

/** A paragraph about a format, for the cards under the drop area. */
export function aboutDocumentFormat(id: string): string {
  return facts(id).about;
}

/** The outputs in the order people look for them: documents, e-books, spreadsheets and slides, drawings, pictures of pages. */
const OUTPUT_ORDER = ['pdf', 'docx', 'doc', 'odt', 'rtf', 'txt', 'md', 'html', 'rst', 'tex', 'xps', 'epub', 'mobi', 'azw3', 'lrf', 'oeb', 'pdb', 'xlsx', 'xls', 'ods', 'csv', 'pptx', 'ppt', 'odp', 'svg', 'eps', 'ps', 'emf', 'wmf', 'dxf', 'jpg', 'png', 'webp', 'avif', 'tiff', 'gif', 'bmp', 'ico', 'psd', 'woff2', 'woff', 'ttf', 'otf', 'eot', 'mp4', 'webm', 'mov', 'mkv', 'avi', 'flv', 'wmv'];
const inOrder = (ids: string[]) => [...ids].sort((a, b) => (OUTPUT_ORDER.indexOf(a) + 1 || 99) - (OUTPUT_ORDER.indexOf(b) + 1 || 99));

const POPULAR_INPUTS = ['docx', 'pdf', 'xlsx', 'pptx', 'svg', 'ai', 'cdr', 'ttf', 'woff2', 'otf', 'mp4', 'mov', 'mkv', 'avi', 'webm', 'wmv', 'flv', 'mp3', 'wav', 'm4a', 'flac', 'epub', 'mobi', 'doc', 'xls', 'ppt', 'csv', 'azw3', 'odt', 'rtf', 'md', 'txt', 'html', 'cbz', 'fb2', 'wpd', 'pages', 'djvu', 'tex'];
const POPULAR_OUTPUTS = ['pdf', 'docx', 'txt', 'html', 'jpg', 'png', 'odt', 'epub', 'md'];

/** The pairs the overview links first. */
export const POPULAR_DOCUMENT_PAIRS: ReadonlyArray<readonly [string, string]> = (
  [
    ['docx', 'pdf'],
    ['pdf', 'docx'],
    ['doc', 'pdf'],
    ['doc', 'docx'],
    ['xlsx', 'pdf'],
    ['pptx', 'pdf'],
    ['csv', 'xlsx'],
    ['xlsx', 'csv'],
    ['xls', 'xlsx'],
    ['ppt', 'pptx'],
    ['pptx', 'jpg'],
    ['xlsx', 'xls'],
    ['svg', 'png'],
    ['svg', 'pdf'],
    ['svg', 'jpg'],
    ['ai', 'svg'],
    ['ai', 'png'],
    ['cdr', 'svg'],
    ['cdr', 'pdf'],
    ['emf', 'png'],
    ['wmf', 'png'],
    ['vsd', 'png'],
    ['svg', 'eps'],
    ['mov', 'mp4'],
    ['mkv', 'mp4'],
    ['avi', 'mp4'],
    ['mp4', 'webm'],
    ['mp4', 'gif'],
    ['mp4', 'mp3'],
    ['webm', 'mp4'],
    ['wmv', 'mp4'],
    ['flv', 'mp4'],
    ['3gp', 'mp4'],
    ['mpg', 'mp4'],
    ['mts', 'mp4'],
    ['vob', 'mp4'],
    ['dat', 'mp4'],
    ['mp4', 'mov'],
    ['mp4', 'avi'],
    ['ttf', 'woff2'],
    ['ttf', 'woff'],
    ['otf', 'woff2'],
    ['woff2', 'ttf'],
    ['woff', 'ttf'],
    ['ttf', 'otf'],
    ['otf', 'ttf'],
    ['eot', 'ttf'],
    ['ttf', 'eot'],
    ['svg', 'ttf'],
    ['mp3', 'wav'],
    ['wav', 'mp3'],
    ['m4a', 'mp3'],
    ['flac', 'mp3'],
    ['mp3', 'm4a'],
    ['wav', 'flac'],
    ['aac', 'mp3'],
    ['opus', 'mp3'],
    ['wma', 'mp3'],
    ['mp3', 'opus'],
    ['flac', 'wav'],
    ['epub', 'pdf'],
    ['epub', 'mobi'],
    ['mobi', 'epub'],
    ['azw3', 'epub'],
    ['epub', 'azw3'],
    ['mobi', 'pdf'],
    ['azw3', 'pdf'],
    ['fb2', 'epub'],
    ['cbz', 'pdf'],
    ['cbr', 'pdf'],
    ['lit', 'epub'],
    ['odt', 'pdf'],
    ['odt', 'docx'],
    ['rtf', 'pdf'],
    ['md', 'pdf'],
    ['md', 'html'],
    ['md', 'docx'],
    ['html', 'pdf'],
    ['html', 'docx'],
    ['txt', 'pdf'],
    ['pdf', 'jpg'],
    ['pdf', 'png'],
    ['pdf', 'txt'],
    ['pdf', 'xlsx'],
    ['pdf', 'pptx'],
    ['pdf', 'md'],
    ['pdf', 'epub'],
    ['docx', 'jpg'],
    ['docx', 'txt'],
    ['docx', 'epub'],
    ['docx', 'md'],
    ['djvu', 'pdf'],
    ['pages', 'pdf'],
    ['pages', 'docx'],
    ['wpd', 'pdf'],
    ['tex', 'pdf'],
    ['rst', 'html'],
  ] as Array<[string, string]>
).filter(([from, to]) => !!documentPair(from, to));

export function documentHeroText(page: ConverterPage): { title: string; text: string } {
  const title = converterTitle(page);
  const more = documentInputsOfHub('document').length - 6;
  if (page.hub && page.hub !== 'image') {
    const n = documentInputsOfHub(page.hub).length;
    return {
      title: title ?? 'Document Converter',
      text:
        HUB_EXTRA[page.hub]?.hero ??
        (page.hub === 'document'
          ? `Convert documents online, for free: Word, PDF, ODT, RTF, Markdown, HTML and ${more} more formats.`
          : `Convert ${HUB_EXAMPLES[page.hub]} online, for free: ${n} formats, nothing to install.`),
    };
  }
  return {
    title: title ?? 'Document Converter',
    text: pageHero(page, page.to && !page.from ? HUB_MANY[hubOfLiveOutput(page.to)] === 'audio files' ? 'audio and video files' : HUB_MANY[hubOfLiveOutput(page.to)] : 'documents') ?? `Convert documents online, for free: Word, PDF, ODT, RTF, Markdown, HTML and ${more} more formats.`,
  };
}

/** Why a conversion has to run on the server, in a few words, for the answers about privacy. */
function serverBecause(from: string, to: string): string {
  if (OFFICE.includes(from) || SPREADSHEETS.includes(from) || PRESENTATIONS.includes(from)) return `, because reading ${an(label(from))} file needs LibreOffice, which does not run in a browser`;
  if (EBOOKS.includes(from)) return `, because reading ${an(label(from))} file needs calibre, which does not run in a browser`;
  if (VIDEO_FORMATS.includes(from) || AUDIO_FORMATS.includes(from)) return `, because our in-browser converter does not read ${label(from)} files`;
  if (FONTS.includes(from) || FONTS.includes(to)) return ', because converting fonts needs FontForge, which does not run in a browser';
  if (VECTORS.includes(from)) return `, because drawing ${an(label(from))} file needs Inkscape, which does not run in a browser`;
  if (from === 'djvu') return ', because reading DjVu needs DjVuLibre, which does not run in a browser';
  if (from === 'tex') return ', because typesetting LaTeX needs TeX, which does not run in a browser';
  if (from === 'pdf' && ['docx', 'doc', 'rtf', 'md', 'xlsx', 'xls', 'pptx', 'ppt'].includes(to)) return `, because rebuilding ${an(label(to))} file from a PDF needs tools that do not run in a browser`;
  if (EBOOK.includes(to)) return ', because making e-books needs calibre, which does not run in a browser';
  if (['svg', 'eps', 'ps', 'emf', 'wmf', 'dxf'].includes(to)) return `, because making ${an(label(to))} file from a PDF needs poppler, Ghostscript or Inkscape, which do not run in a browser`;
  return ', because it needs tools that do not run in a browser';
}

const MEDIA_PRIVACY =
  'The conversion runs inside your browser, with ffmpeg compiled to WebAssembly, so your file stays on your device. Only if your browser cannot finish it are you asked whether to convert it on our server instead; files sent there are deleted 72 hours after the conversion.';

function privacyAnswer(from: string | null, to: string | null): string {
  if (from && to && !documentInBrowser(from, to)) {
    return `This conversion runs on our server${serverBecause(from, to)}. Your file is sent over an encrypted connection, and both it and the result are deleted 72 hours after the conversion. The server has no internet access while it works on your file.`;
  }
  if (from && to && mediaInBrowser(from, to)) return `No. ${MEDIA_PRIVACY}`;
  return `Plain text, Markdown, HTML and Word files, and PDFs turned into pictures or text, are converted inside your browser and never leave your device. Other conversions, and files over ${size(CLIENT_MAX_BYTES)}, are sent to our server over an encrypted connection and deleted 72 hours after the conversion; the server has no internet access while it works on your file. The button says "Upload and convert" whenever that happens.`;
}

/** The answers for a page that covers many conversions (a hub, a "to" page): only claims the browser when some of them run there. */
function manyPrivacyAnswer(inBrowser: boolean, tool: string | null): string {
  if (inBrowser && tool === 'ffmpeg') return `Almost never. ${MEDIA_PRIVACY} A few old formats, such as Flash (SWF), are always converted on the server, and the button says "Upload and convert" when that happens.`;
  if (inBrowser) return privacyAnswer(null, null);
  return `These conversions run on our server${tool ? `, because they need ${tool}, which does not run in a browser` : ''}. Your file is sent over an encrypted connection, and both it and the result are deleted 72 hours after the conversion. The server has no internet access while it works on your file.`;
}

function manySizeAnswer(inBrowser: boolean, limits: ContentLimits, tool: string | null): string {
  if (inBrowser && tool === 'ffmpeg') return mediaSizeAnswer();
  return inBrowser ? sizeAnswer(null, null, limits) : `Up to ${size(limits.maxFileBytes ?? 1024 * 1024 * 1024)} per file. These conversions run on our server, which accepts files up to that size.`;
}

// What people sent here by ChatGPT usually ask, when the generic hub text does not say it (CK-95): the answers go in the
// hero and the first FAQ items, as /extract-jar does (CK-46).
const HUB_EXTRA: Readonly<Partial<Record<DocumentHub, { hero: string; faq: { q: string; a: string }[] }>>> = {
  audio: {
    hero: 'Convert audio to MP3, WAV, FLAC, M4A and more, free, with no sign-up. Drop an audio file, or a video such as MP4 to pull out its sound as MP3.',
    faq: [
      { q: 'Can I convert a video to MP3?', a: 'Yes. Drop a video file (MP4, MKV, MOV, WebM and others) and pick MP3: you get the sound as an MP3 file.' },
      { q: 'Do I need an account to convert audio?', a: 'No. You can convert without signing up or installing anything: drop the file, pick the format and download the result.' },
      { q: 'Which format should I pick?', a: 'MP3 plays everywhere and makes small files. M4A and AAC are about as small, and are what Apple devices use. FLAC and WAV keep the full quality and make large files: pick them to edit the audio or keep an archive copy.' },
    ],
  },
  ebook: {
    hero: 'Convert e-books between EPUB, MOBI, AZW3 and PDF, free, with no sign-up. Make an EPUB for your Kindle or e-reader, or a PDF to read anywhere.',
    faq: [
      { q: 'Which format does my e-reader need?', a: 'Kindle e-readers read AZW3 and MOBI, and Amazon accepts EPUB through its Send to Kindle service. Kobo, Apple Books and most other e-readers read EPUB. If you are not sure, EPUB is the best choice.' },
      { q: 'Can I convert a Kindle book I bought?', a: 'Only if it has no DRM. Books bought in a store are usually copy-protected, and ConvertKitty does not remove DRM, so those cannot be converted. Books you wrote, got free or bought without DRM convert normally.' },
      { q: 'Do I need an account to convert e-books?', a: 'No. You can convert without signing up or installing anything: drop the file, pick the format and download the result.' },
    ],
  },
};

/** The program behind a hub's conversions, for "needs ffmpeg". */
const HUB_TOOL: Readonly<Partial<Record<DocumentHub, string>>> = { audio: 'ffmpeg', video: 'ffmpeg', ebook: 'calibre', vector: 'Inkscape', font: 'FontForge' };

const mediaSizeAnswer = () => `Up to ${size(FREE_PLAN.maxFileBytes)} per file. Your browser reads the file piece by piece, so it does not have to fit in memory; the result does. Long videos take a while: keep the tab open.`;

function sizeAnswer(from: string | null, to: string | null, limits: ContentLimits): string {
  if (from && to && mediaInBrowser(from, to)) return mediaSizeAnswer();
  const server = size(limits.maxFileBytes ?? 1024 * 1024 * 1024);
  const browser = size(CLIENT_MAX_BYTES);
  if (from && to && !documentInBrowser(from, to)) return `Up to ${server} per file. This conversion runs on our server, which accepts files up to that size.`;
  return `Files up to ${browser} are converted right in your browser. Larger files, up to ${server}, are converted on our server.`;
}

type Base = { title: string; heroText: string; updated: string };

function card(id: string, linked: boolean): PageContent['formats'][number] {
  return {
    id,
    label: label(id),
    description: inputFormat(id)?.description ?? outputFormat(id)?.description ?? getImageOutput(id)?.description ?? id,
    about: facts(id).about,
    path: linked && inputFormat(id) ? converterPath({ from: id, to: null }) : null,
  } as PageContent['formats'][number];
}

function compareTable(ids: string[]): PageContent['table'] {
  const f = ids.map(facts);
  return {
    title: ids.length > 1 ? `${ids.map(label).join(' vs ')}: how they compare` : `${label(ids[0]!)} at a glance`,
    head: ['', ...ids.map(label)],
    rows: [
      ['Layout', ...f.map((x) => x.layout)],
      ['Editable', ...f.map((x) => x.editable)],
      ['Created by', ...f.map((x) => x.created ?? '—')],
      ['Best for', ...f.map((x) => x.bestFor)],
    ],
  };
}

/** What changes in this conversion, for the "Good to know" list. Each line is a fact about the formats, not a promise about the document. */
function pairNotes(from: string, to: string): string[] {
  const notes: string[] = [];
  const F = label(from);
  const T = label(to);
  const pair = documentPair(from, to)!;
  const raster = RASTER.includes(to);
  if (OFFICE.includes(from) && !['docx', 'odt'].includes(from) || (OFFICE.includes(from) && to === 'pdf')) {
    notes.push(`The ${F} file is opened by LibreOffice. Fonts it does not have are replaced, so line and page breaks can differ a little from the program that made the file.`);
  }
  if (MICROSOFT_OFFICE.includes(from)) {
    notes.push(`The ${F} file is opened by LibreOffice, not by Microsoft Office. Text, tables, pictures and ordinary charts convert accurately; effects such as SmartArt, animations, some chart styles and fonts LibreOffice does not have can look different from Office, so check a complex file before relying on it.`);
  }
  if (OTHER_OFFICE.includes(from)) notes.push(`${F} is read by LibreOffice's import filter for it; very complex formatting can be simplified.`);
  if (['xlsm', 'pptm'].includes(from)) notes.push('Macros in the file are not run and are not kept.');
  if (SPREADSHEETS.includes(from) && to === 'pdf') notes.push('Every sheet is printed with its own page setup: columns that do not fit the page width continue on further pages, and a long sheet can run to many pages. A cell with wrapped text gets a row tall enough to show it.');
  if (SPREADSHEETS.includes(from) && to === 'csv') notes.push('Only the values are kept, as shown in the cells: formulas are saved as their results, and formatting, charts and pictures are not. The file is UTF-8 with commas. Each sheet is saved as its own CSV file, so a workbook with several sheets comes back as a ZIP.');
  if (from === 'csv') notes.push('The separator (comma, semicolon, tab or pipe) and the text encoding are detected, so files saved by spreadsheet programs in other countries open correctly. Numbers and dates are recognised; leading zeros in numbers are dropped.');
  if (SPREADSHEETS.includes(from) && ['xls', 'xlsx', 'ods'].includes(to)) notes.push(`Cells, formulas, formatting and charts are kept where ${an(T)} file has an equivalent; pivot tables, slicers and functions that are newer than the format can be flattened to their values or lose their formula.`);
  if (SPREADSHEETS.includes(from) && to === 'html') notes.push('Every sheet is in the one HTML file, with its pictures built into it.');
  if (PRESENTATIONS.includes(from) && to === 'pdf') notes.push('Each slide becomes a page of the same shape as the slide. Animations, transitions and speaker notes are not in a PDF.');
  if (PRESENTATIONS.includes(from) && ['ppt', 'pptx', 'odp'].includes(to)) notes.push(`Slides, text, pictures, shapes and tables are kept; animations, transitions and effects ${an(T)} file has no equivalent for can change.`);
  if (PRESENTATIONS.includes(from) && ['pps', 'ppsx'].includes(from)) notes.push('A slide show is a presentation that opens straight into the show; the slides are converted as they are.');
  if (PRESENTATIONS.includes(from) && ['pot', 'potx'].includes(from)) notes.push('A template holds the slide layouts and any slides saved with it; these are converted.');
  if (PRESENTATIONS.includes(from) && to === 'txt') notes.push('Only the text of the slides is kept, slide after slide: layout, pictures and shapes are not.');
  if (PRESENTATIONS.includes(from) && to === 'md') notes.push('The text of the slides is kept, with titles as headings and lists as lists. Pictures and shapes are not included.');
  if (PRESENTATIONS.includes(from) && to === 'eps') notes.push(`Each slide is saved as its own EPS file, together in a ZIP when there is more than one.`);
  if (PRESENTATIONS.includes(from) && to === 'emf') notes.push('Only the first slide is converted to EMF.');
  if (PRESENTATIONS.includes(from) && to === 'html') notes.push('The text is placed on each slide over the slide\'s own pictures, so the page looks like the slide. The result is one HTML file.');
  if (VECTORS.includes(from) && !FONTS.includes(to)) {
    notes.push(`The ${F} drawing is drawn by Inkscape. ${['svg', 'svgz'].includes(from) ? 'Fonts the server does not have are replaced, so text can change shape; convert the text to outlines first when it matters. ' : ''}Only the first page is converted.`);
    if (['svg', 'svgz'].includes(from)) notes.push('For safety, anything in an SVG that points to another file, scripts, embedded web pages and style sheets from elsewhere are left out; the drawing itself is unchanged.');
    if (RASTER.includes(to) && !['svg'].includes(to)) notes.push(`The drawing becomes a picture of ${['svg', 'svgz'].includes(from) ? 'the size it asks for (96 dots per inch)' : 'its page (96 dots per inch)'}: set the size or the dots per inch in Options. A picture cannot be scaled up without blurring, which is what a drawing is for.`);
    if (['pdf', 'eps', 'ps', 'emf', 'wmf', 'svg', 'dxf'].includes(to) && from !== to) notes.push(`The shapes stay shapes in the ${T}, so it stays sharp at any size.${to === 'dxf' ? ' DXF holds lines and curves, not pictures or gradients, so those are simplified.' : ''}`);
    if (from === 'ai') notes.push('An Illustrator file saved without PDF compatibility cannot be read.');
    if (from === 'vsd') notes.push('Diagrams made of many pages give only the first page.');
  }
  if (VIDEO_FORMATS.includes(from)) {
    if (from === 'dat') notes.push('Take the films from the MPEGAV folder of the disc (AVSEQ01.DAT, AVSEQ02.DAT…), one file for each. The files in the CDI, EXT, SEGMENT and VCD folders are the disc\'s menus and player program, not the film.');
    if (WRITTEN_VIDEO.includes(to)) {
      notes.push(`The video is decoded and written as ${an(T)} file by ffmpeg: ${to === 'webm' ? 'VP9 pictures and Opus sound' : to === 'avi' ? 'MPEG-4 pictures and MP3 sound' : to === 'wmv' ? 'Windows Media pictures and sound' : 'H.264 pictures and AAC sound'}, at a fixed quality. The first picture track and the first sound track are kept; subtitles and other tracks are left out.`);
      notes.push('Pictures wider than 1080p are made 1920 pixels wide. Interlaced video (DVD, TV, camcorders) is deinterlaced.');
      if (mediaInBrowser(from, to)) notes.push('Your own computer does the work, so a long video takes a while. The page shows how much is left; keep the tab open until it is done.');
      else notes.push(`The server converts about as much video as it can in ${Math.round(FREE_PLAN.maxRunSeconds / 60)} minutes: a long or large video is refused at once with how long it would take, and can be cut shorter first.`);
    } else if (to === 'gif' || to === 'webp') {
      notes.push(`The video becomes an animated ${T} of its first 30 seconds, at 10 pictures a second and at most 480 pixels wide, with no sound. ${to === 'gif' ? 'GIF has only 256 colors, so photos look grainy.' : 'WebP keeps more colors than GIF at a smaller size.'}`);
    } else {
      notes.push(`The sound of the video is made into ${an(T)} file; the pictures are left out. Only the first sound track is converted.`);
    }
    if (['vob', 'm4v'].includes(from)) notes.push('Copy-protected video (a commercial DVD, an iTunes purchase) cannot be converted: ConvertKitty does not remove copy protection.');
    if (from === 'swf') notes.push('Only the video and pictures inside the Flash file are converted, not its animation code.');
    if (from === 'ogg') notes.push('A file with sound only has no video: it can become an audio format, not a video.');
  }
  if (FONTS.includes(to) && (FONTS.includes(from) || from === 'svg')) {
    notes.push(`The font is converted by FontForge: the letter shapes, spacing and kerning are kept. Hinting (the instructions that sharpen small text) is made again or left out, which modern screens do not show.`);
    if (from === 'svg') notes.push('Only an SVG font can be converted, a file whose letters are <glyph> shapes inside a <font>. An SVG drawing is not a font. For safety, references to other files in the SVG are left out.');
    if (['woff', 'woff2', 'eot'].includes(from) && ['ttf', 'otf'].includes(to)) notes.push(`${F} is a web format; the ${T} is a font you can install on a computer. Check that the font's licence allows it: some fonts are licensed for web use only.`);
    if (['woff', 'woff2'].includes(to)) notes.push(`${T} is for web pages: load it with @font-face in your style sheet. Operating systems do not install it.`);
    if (to === 'eot') notes.push('EOT is read only by Internet Explorer 6 to 11. Every other browser uses WOFF or WOFF2.');
    if (from === 'eot') notes.push('An EOT file made by Microsoft\'s tool with compression (MTX) cannot be read; plain EOT files, which most are, can.');
    if (from === 'otf' && to === 'ttf') notes.push('OpenType fonts with PostScript outlines get TrueType outlines: cubic curves become quadratic ones, which is almost invisible, but OpenType features written for the PostScript outlines can be simplified.');
    if (from === 'ttf' && to === 'otf') notes.push('The TrueType outlines are kept as they are inside an OpenType font file.');
    notes.push('Check the font\'s licence before converting and using it: ConvertKitty does not look at what the licence allows.');
  }
  if (FONTS.includes(from) && to === 'svg') {
    notes.push('The SVG is an SVG font: every letter is a shape inside a <font>, which only old Safari and iOS read. It is not a picture of text.');
    notes.push('Check the font\'s licence before converting and using it: ConvertKitty does not look at what the licence allows.');
  }
  if (AUDIO_FORMATS.includes(from)) {
    notes.push(LOSSY_AUDIO.includes(to) ? `The sound is decoded and written as ${an(T)} file at a fixed quality (${AUDIO_QUALITY[to] ?? 'a good bit rate'}).` : `The sound is decoded and written as ${an(T)} file, every sample kept.`);
    if (LOSSY_AUDIO.includes(from) && !LOSSY_AUDIO.includes(to)) notes.push(`${F} lost detail when it was made, and ${T} cannot bring it back: the file gets bigger but sounds the same as the ${F}.`);
    if (LOSSY_AUDIO.includes(from) && LOSSY_AUDIO.includes(to)) notes.push('Both are lossy, so converting costs a little quality each time: keep the original and convert from it when you can.');
    notes.push('Tags such as title and artist are kept where the new format has room for them. Only the first audio track is converted; pictures and video are left out.');
  }
  if (EBOOKS.includes(from)) {
    notes.push(`The ${F} e-book is converted by calibre. Copy-protected (DRM) e-books cannot be converted: ConvertKitty does not remove DRM, so use books you have bought without it or that are free of it.`);
    if (COMICS.includes(from)) notes.push(`A comic book is a picture for each page, so the ${T} holds the pictures, not text.${to === 'rtf' ? ' There is no text to take out of pictures, so the file is nearly empty.' : ''}`);
    if (!COMICS.includes(from) && ['txt', 'rtf'].includes(to)) notes.push('Only the text is kept: pictures, fonts and the table of contents are not.');
    if (to === 'pdf') notes.push('The e-book is typeset on pages of a standard size. The text flows to fit them, so page breaks are not those of a printed book.');
    if (from === 'azw4') notes.push('A Print Replica book keeps its pages as a PDF; the text is taken from them.');
    if (from === 'chm') notes.push('The pages of the help file are put in order by its table of contents.');
    if (to === 'lrf') notes.push('LRF is Sony\'s old format: pictures are reduced and some styles are simplified.');
  }
  if (OLD_WORD_PROCESSORS.includes(from)) notes.push(`${F} is read by LibreOffice's import filter for it; very complex formatting can be simplified.`);
  if (from === 'pages') notes.push('Only Pages files saved by recent versions of Pages can be read; LibreOffice does not support every one.');
  if (from === 'docm') notes.push('Macros in the document are not run and are not kept.');
  if (to === 'pdf' && OFFICE.includes(from)) notes.push(`The ${T} has the text and pictures of the ${F} file on pages of the same size.`);
  if (to === 'pdf' && pair.settings.includes('pages')) notes.push('Choose which pages to convert in Options, for example 1-3,5.');
  if (pair.settings.includes('pdfa')) notes.push('Tick PDF/A in Options for a file meant for long-term archiving: it embeds its fonts and avoids features that may stop working in future.');
  if (raster && from !== 'pdf') notes.push(`Each page becomes a picture. A document with more than one page comes back as a ZIP with ${an(T)} for each page, drawn at 150 dots per inch unless you choose otherwise in Options.`);
  if (raster && from === 'pdf') notes.push(`Each page of the PDF becomes ${an(T)} picture${to === 'tiff' ? ' (one TIFF file holds all the pages)' : ', and a PDF with several pages comes back as a ZIP'}. Pages are drawn at 150 dots per inch unless you choose otherwise in Options, and at most 200 pages are converted at once.`);
  if (raster) notes.push('The text in the pictures cannot be selected or searched.');
  if (to === 'xps') notes.push('The document is first made into a PDF, then written as XPS, so it keeps the look of the PDF.');
  if (to === 'txt') notes.push('Only the text is kept: fonts, colors, tables and pictures are not.');
  if (to === 'html' && OFFICE.includes(from)) notes.push('The result is one HTML file with its pictures built into it.');
  if (to === 'md') notes.push(from === 'pdf' ? 'Headings are guessed from the size of the text, and tables become Markdown tables. A scanned PDF has no text to convert.' : 'Headings, lists, tables, bold and italic are kept as Markdown; pictures in the document are not included.');
  if (to === 'rtf' || to === 'doc' || to === 'odt') notes.push(`The ${T} is made so that word processors can edit it.`);
  if (from === 'pdf' && ['docx', 'doc', 'rtf'].includes(to)) notes.push('Text, pictures and tables are rebuilt from the way the PDF places them on its pages. Simple documents come out well; complex layouts need touching up, and a scanned PDF (a picture of text) has no text to convert.');
  if (from === 'pdf' && to === 'txt') notes.push('The text is taken from the PDF in reading order. A scanned PDF has no text layer, so nothing comes out; ConvertKitty does not read text from pictures.');
  if (from === 'pdf' && to === 'html') notes.push('The text is placed on each page over the page\'s own pictures, so the page looks like the PDF. The result is one HTML file.');
  if (from === 'pdf' && ['xlsx', 'xls'].includes(to)) notes.push('Tables the PDF draws as grids are found and put on a sheet each. A PDF with no table gets one sheet with its text, a line to a row.');
  if (from === 'pdf' && ['pptx', 'ppt'].includes(to)) notes.push('Each page becomes a slide with the page as a picture, so the text on the slides cannot be edited.');
  if (from === 'pdf' && ['svg', 'eps'].includes(to)) notes.push(`Each page is saved as its own ${T} file, together in a ZIP when there is more than one.`);
  if (from === 'pdf' && ['emf', 'wmf', 'dxf'].includes(to)) notes.push(`Only the first page is converted to ${T}.${to === 'dxf' ? ' DXF holds lines and curves, not pictures, so bitmaps in the PDF may be left out.' : ''}`);
  if (from === 'pdf' && EBOOK.includes(to)) notes.push('A PDF has fixed pages, not paragraphs, so the e-book may break lines where the PDF did. Documents that began as Word files or text give far better e-books.');
  if (EBOOK.includes(to) && from !== 'pdf') notes.push(`The ${T} e-book is made by calibre from the text, headings and pictures of the ${F} file; a cover is not created.`);
  if (to === 'oeb') notes.push('An OEB e-book is a folder of files, so it comes back as a ZIP of that folder.');
  if (from === 'djvu') notes.push('Each page of the DjVu file becomes a page of the PDF as a picture; text recognised in the DjVu file is not carried over.');
  if (from === 'txt') notes.push('The text is converted as it is: a blank line starts a new paragraph, and marks like # and * are not treated as Markdown.');
  if (from === 'md') notes.push('The Markdown is read as GitHub-style Markdown (headings, lists, tables, links, code). Pictures it links to are not downloaded.');
  if (from === 'rst') notes.push('The reStructuredText is converted by pandoc, which handles the standard markup; directives that need Sphinx are skipped.');
  if (from === 'tex' && to !== 'pdf') notes.push('LaTeX is converted by pandoc, which understands the common commands, math and tables but not every package.');
  if (from === 'tex' && to === 'pdf') notes.push('The file is typeset with pdfLaTeX, without internet access. Standard packages work; a document that needs a package that is not installed fails.');
  if (from === 'html' && to === 'pdf') notes.push('The page is printed by WeasyPrint. JavaScript is not run, and pictures and style sheets that are on other websites are not loaded: save the page with its pictures built in.');
  if (from === 'html' && !['pdf', ...RASTER].includes(to)) notes.push('Scripts, forms and styles from other websites are ignored; the text, headings, lists, tables and links are kept.');
  if (['md', 'txt', 'html', 'rst'].includes(from) && (to === 'pdf' || raster)) notes.push('Pages are A4 with margins.');
  if (from === 'txt' && to === 'md') notes.push('A text file is already valid Markdown, so the text is not changed; only the file name is.');
  return notes;
}

/** "Will the output be the same as the input?", answered for what the files are: a video is not a page of text. */
function sameAnswer(from: string, to: string, pages: boolean): string {
  const F = label(from);
  const T = label(to);
  if (VIDEO_FORMATS.includes(from)) {
    if (WRITTEN_VIDEO.includes(to)) return `The picture and sound are decoded and encoded again at a fixed quality, so the ${T} looks and sounds very close to the ${F} but is not bit for bit the same. Sizes up to 1080p are kept; the first picture track and the first sound track are kept.`;
    if (to === 'gif' || to === 'webp') return `No: it is a short animation of the first 30 seconds at 10 pictures a second, at most 480 pixels wide, with no sound. ${to === 'gif' ? 'GIF has only 256 colors.' : ''}`.trim();
    return `Only the sound is kept: the pictures are left out, and the ${T} is made from the first sound track.`;
  }
  if (AUDIO_FORMATS.includes(from)) return LOSSY_AUDIO.includes(to) ? `It sounds very close: the sound is encoded again as ${T} at a fixed quality, so a little detail is lost, and tags such as title and artist are kept where ${T} has room for them.` : `Yes for the sound: every sample is kept, and tags such as title and artist are kept where ${T} has room for them.${LOSSY_AUDIO.includes(from) ? ` The ${F} lost detail when it was made, and ${T} cannot bring it back.` : ''}`;
  if (FONTS.includes(from) || FONTS.includes(to)) return `Yes: the letter shapes, spacing and kerning are kept. Hinting, the instructions that sharpen small text on old screens, is made again or left out, and you will not see the difference on modern screens.`;
  if (VECTORS.includes(from) && !RASTER.includes(to)) return `The shapes stay shapes, so the ${T} looks like the ${F} at any size. Fonts the converter does not have are replaced, and effects the ${T} cannot hold are simplified.`;
  if (VECTORS.includes(from)) return `The drawing becomes a picture of one size, so it looks the same at that size but cannot be scaled up without blurring.`;
  if (EBOOKS.includes(from)) return to === 'txt' || to === 'rtf' ? `Only the text is kept: pictures, fonts and the table of contents are not.` : `The text, chapters and pictures are kept. The look can differ: ${T} readers use their own fonts and page sizes, so page breaks move.`;
  if (to === 'txt') return `No: ${an(T)} file holds only the text. Fonts, colors, tables and pictures are not kept.`;
  if (PRESENTATIONS.includes(from) && PRESENTATIONS.includes(to)) return `The slides look the same: their text, pictures, shapes and tables are kept. Animations, transitions and effects ${an(T)} file has no equivalent for can change.`;
  if (pages || RASTER.includes(to) || to === 'pdf' || to === 'xps') return `The pages keep their text, pictures and layout. A ${F} file that uses fonts the converter does not have is shown with similar ones, so lines can break in different places.`;
  return `The text and structure are kept: headings, lists, tables, bold and italic. Exact page layout, fonts and spacing may differ, because ${T} ${facts(to).layout === FLOWING ? 'is flowing text, not fixed pages' : 'works differently from ' + F}.`;
}

/**
 * How long a conversion takes, from real visitors' conversions on the live server (November 2026) or our own tests (October 2026;
 * two processor cores, and the live server has three):
 * a number that can be checked is what an answer can be quoted with. Null where nothing was measured.
 */
function speedAnswer(from: string, to: string): string | null {
  const F = label(from);
  const T = label(to);
  const seconds = (n: number) => `${n} seconds`;
  const real = measuredSpeed(from, to, F, T);
  if (real) return real;
  if (from === 'dat' && WRITTEN_VIDEO.includes(to)) return `In our tests a two-minute Video CD track took about 9 seconds to become an MP4 file, so a whole 74-minute disc takes about 6 minutes. Uploading the file (about 10 MB a minute of film) usually takes longer than that on a slow connection.`;
  if (VIDEO_FORMATS.includes(from) && (WRITTEN_VIDEO.includes(to) || to === 'gif' || to === 'webp')) {
    const time: Record<string, number> = { mp4: 26, mov: 26, mkv: 26, flv: 26, webm: 38, avi: 13, wmv: 16, gif: 10, webp: 9 };
    const note = to === 'gif' || to === 'webp' ? ' (only the first 30 seconds are used)' : '';
    return `In our tests a one-minute 1080p video at 8 Mbit/s took about ${seconds(time[to]!)} to become ${an(T)} file${note}. Time grows with length and picture size and shrinks for smaller pictures; a video that would need more than about ${Math.round((FREE_PLAN.maxRunSeconds * 0.8) / 60)} minutes is refused at once, with the time it would take.`;
  }
  if (AUDIO_FORMATS.includes(from) && AUDIO_FORMATS.includes(to)) return `In our tests a one-hour WAV recording became an M4A file in about 46 seconds. A song of a few minutes takes a few seconds.`;
  if (EBOOKS.includes(from) && !COMICS.includes(from)) {
    const book = to === 'txt' ? 'about 3 seconds' : to === 'pdf' ? 'about two minutes' : ['mobi', 'azw3'].includes(to) ? 'about 44 seconds' : null;
    return book ? `In our tests a 4 MB novel of 400 chapters took ${book} to become ${an(T)} file${to === 'pdf' ? ' of 2,000 pages' : ''}. Most books are far smaller and take a few seconds.` : null;
  }
  if (COMICS.includes(from) && ['pdf', 'epub'].includes(to)) return `In our tests a 334 MB comic of 250 pages took about ${to === 'pdf' ? 70 : 73} seconds to become ${an(T)} file.`;
  if (FONTS.includes(from) && FONTS.includes(to)) return `In our tests even a font with 60,000 glyphs took between 1 and 9 seconds to convert; ordinary fonts finish in a moment.`;
  return null;
}

/** What to call the files of a hub in a link heading ("Convert other videos to WEBM"). */
const HUB_SINGLE: Readonly<Record<DocumentHub, string>> = { document: 'document', spreadsheet: 'spreadsheet', presentation: 'presentation', ebook: 'e-book', audio: 'audio file', video: 'video', vector: 'vector graphic', font: 'font' };
const HUB_MANY: Readonly<Record<DocumentHub, string>> = { document: 'documents', spreadsheet: 'spreadsheets', presentation: 'presentations', ebook: 'e-books', audio: 'audio files', video: 'videos', vector: 'vector graphics', font: 'fonts' };

function pairContent(from: string, to: string, limits: ContentLimits, base: Base): PageContent {
  const F = label(from);
  const T = label(to);
  const local = documentInBrowser(from, to);
  const pair = documentPair(from, to)!;
  const speed = speedAnswer(from, to);
  // The first lines answer the question an assistant was asked ("can I convert KEY to PPTX, free, how big, what is kept,
  // how long"), so a visitor it sends here, and the assistant itself, finds the answer before the instructions.
  const answer = `ConvertKitty converts ${F} to ${T} for free, with no sign-up and no watermark, for files up to ${size(limits.maxFileBytes ?? 1024 * 1024 * 1024)}. ${sameAnswer(from, to, pair.settings.includes('pages'))}${speed ? ` ${speed}` : ''}`;
  const lead = `${answer} To convert ${F} to ${T}, select or drop your ${ext(from)} file above, check that ${T} is chosen as the output, and click Convert. ${
    local ? `Files up to ${size(clientMaxBytes(from, to))} are converted right in your browser, so they never leave your device.` : `This conversion runs on our server, and your files are deleted 72 hours later.`
  }`;

  const faq = [
    { q: `Is converting ${F} to ${T} free?`, a: freeAnswer(limits) },
    { q: `Are my ${F} files uploaded anywhere?`, a: privacyAnswer(from, to) },
    { q: `How large can the ${F} file be?`, a: sizeAnswer(from, to, limits) },
    { q: `Will the ${T} look the same as the ${F}?`, a: sameAnswer(from, to, pair.settings.includes('pages')) },
    { q: `Can I convert several ${F} files at once?`, a: `Yes. Add as many files as you like; they are converted one after another, and each one gets its own Download button.` },
  ];
  if (speed) faq.push({ q: `How long does converting ${F} to ${T} take?`, a: speed });
  if (pair.settings.length) faq.push({ q: `Can I choose pages or quality for the ${T}?`, a: `Yes. Click Options next to the file. Only the settings that make sense for ${F} to ${T} are shown${pair.settings.includes('pages') ? ', including which pages to convert' : ''}.` });

  const otherOutputs = outputsFor(from).filter((id) => id !== to);
  const otherInputs = POPULAR_INPUTS.filter((id) => id !== from && documentPair(id, to)).slice(0, 10);
  const hub = hubOfInput(from);
  return {
    ...base,
    breadcrumbs: [
      { label: 'Home', path: '/' },
      hubCrumb(hub),
      { label: `${F} Converter`, path: converterPath({ from, to: null }) },
      { label: `${F} to ${T}`, path: converterPath({ from, to }) },
    ],
    lead,
    formats: [card(from, true), card(to, true)].filter((c, i, all) => all.findIndex((x) => x.id === c.id) === i),
    steps: {
      title: `How to convert ${F} to ${T}`,
      items: [
        `Click Select File, or drop your ${ext(from)} files anywhere on this page. You can add several at once.`,
        `Check that ${T} is chosen as the output format. On this page it is picked for you.`,
        `Click Convert. When a file has to go to our server, the button says Upload and convert instead.`,
        `Click Download next to each file when it's done.`,
      ],
    },
    table: compareTable([from, to]),
    notes: pairNotes(from, to),
    faq,
    links: [
      { title: `Convert ${F} to other formats`, items: linksTo([{ from, to: null }, ...otherOutputs.map((id) => ({ from, to: id }))]) },
      { title: `Convert other ${otherInputs.every((id) => hubOfInput(id) === hub) || hub === 'document' ? HUB_MANY[hub] : 'files'} to ${T}`, items: linksTo([{ from: null, to }, ...otherInputs.map((id) => ({ from: id, to }))]) },
      allOf(hub),
    ],
  };
}

/** The outputs a format page names first in its answer, when the format can become them: what people convert to most. */
const LEAD_OUTPUTS: readonly string[] = ['docx', 'jpg', 'pdf', 'mp3', 'mp4', 'epub', 'png', 'xlsx', 'pptx'];

function fromContent(from: string, limits: ContentLimits, base: Base): PageContent {
  const F = label(from);
  const outputs = inOrder(outputsFor(from));
  const local = outputs.filter((to) => documentInBrowser(from, to));
  const hub = hubOfInput(from);
  // The first lines answer what an assistant was asked ("convert PDF free, how big, which formats"), like the pair pages do.
  const named = [...LEAD_OUTPUTS.filter((to) => outputs.includes(to)), ...outputs.filter((to) => !LEAD_OUTPUTS.includes(to))].slice(0, 4);
  const rest = outputs.length - named.length;
  const answer = `ConvertKitty converts ${F} files to ${named.map(label).join(', ')}${rest > 0 ? ` and ${rest} other formats` : ''} for free, with no sign-up and no watermark, for files up to ${size(limits.maxFileBytes ?? 1024 * 1024 * 1024)}.`;
  const lead = `${answer} ${facts(from).about} ${F} files can be saved as ${outputs.map(label).join(', ')}${
    local.length ? `, and some of these conversions run right in your browser, so your documents stay on your device` : ', on our server'
  }.`;
  return {
    ...base,
    breadcrumbs: [
      { label: 'Home', path: '/' },
      hubCrumb(hub),
      { label: `${F} Converter`, path: converterPath({ from, to: null }) },
    ],
    lead,
    formats: [card(from, false)],
    steps: {
      title: `How to convert ${an(F)} file`,
      items: [
        `Click Select File, or drop your ${ext(from)} files anywhere on this page.`,
        `Pick the format you want next to each file, for example ${label(outputs.includes('pdf') ? 'pdf' : outputs[0]!)}.`,
        `Click Convert, then Download when it's done.`,
      ],
    },
    table: compareTable([from]),
    notes: [],
    faq: [
      { q: `What is ${an(F)} file?`, a: facts(from).about },
      { q: `How do I open ${an(F)} file?`, a: openAnswer(from) },
      { q: `Is converting ${F} files free?`, a: freeAnswer(limits) },
      { q: `Are my ${F} files uploaded anywhere?`, a: privacyAnswer(from, local.length ? null : outputs[0]!) },
      { q: `How big can ${an(F)} file be?`, a: manySizeAnswer(local.length > 0, limits, HUB_TOOL[hub] ?? null) },
    ],
    links: [
      { title: `Convert ${F} to`, items: linksTo(outputs.map((to) => ({ from, to }))) },
      { title: `Other ${HUB_LABELS[hub].toLowerCase()} converters`, items: linksTo([hubPage(hub), ...[...POPULAR_INPUTS, ...documentInputsOfHub(hub).map((f) => f.id)].filter((id, i, all) => id !== from && hubOfInput(id) === hub && LIVE_DOCUMENT_INPUTS.some((f) => f.id === id) && all.indexOf(id) === i).slice(0, 10).map((id) => ({ from: id, to: null }))]) },
    ],
  };
}

/** How to open a file of this format, as an answer to a question people ask. */
function openAnswer(id: string): string {
  const F = label(id);
  const convert = (to: string) => `To read it anywhere, convert it to ${label(to)} here.`;
  switch (id) {
    case 'docx':
    case 'doc':
    case 'dot':
    case 'dotx':
    case 'docm':
      return `Microsoft Word opens ${F} files, and so do LibreOffice, Google Docs and Apple Pages. ${convert('pdf')}`;
    case 'odt':
      return `LibreOffice and OpenOffice open ${F} files, and so do recent versions of Word and Google Docs. ${convert('pdf')}`;
    case 'rtf':
      return `Almost every word processor opens ${F} files, including Word, LibreOffice, WordPad and TextEdit. ${convert('pdf')}`;
    case 'pdf':
      return `Every web browser and phone opens ${F} files. To edit one, convert it to DOCX; to pull the text out, convert it to TXT.`;
    case 'djvu':
      return `${F} files open in DjVu viewers such as DjVuLibre, SumatraPDF and Okular, but not in browsers. ${convert('pdf')}`;
    case 'pages':
      return `${F} files open in Apple Pages on a Mac, iPhone or iPad, and on iCloud.com. ${convert('docx')}`;
    case 'md':
      return `${F} files are plain text: any text editor opens them, and many tools show them formatted. To get a formatted page, convert it to HTML or PDF here.`;
    case 'txt':
      return `${F} files open in any text editor, on any device. To get a formatted document, convert it to DOCX or PDF here.`;
    case 'html':
      return `${F} files open in any web browser. To get a document, convert it to PDF or DOCX here.`;
    case 'rst':
    case 'tex':
      return `${F} files are plain text: any text editor opens them. To see the formatted result, convert it to PDF or HTML here.`;
    case 'wpd':
      return `Corel WordPerfect opens ${F} files, and so does LibreOffice. ${convert('pdf')}`;
    case 'wps':
      return `Microsoft Works opened ${F} files, but it is no longer sold; LibreOffice opens many of them. ${convert('docx')}`;
    case 'hwp':
      return `Hancom Office opens ${F} files, and LibreOffice opens many of them. ${convert('pdf')}`;
    case 'lwp':
      return `Lotus Word Pro opened ${F} files, but it is no longer sold; LibreOffice opens many of them. ${convert('docx')}`;
    case 'abw':
    case 'zabw':
      return `AbiWord opens ${F} files, and so does LibreOffice. ${convert('docx')}`;
    case 'xlsx':
    case 'xls':
    case 'xlsm':
      return `Microsoft Excel opens ${F} files, and so do LibreOffice Calc, Google Sheets and Apple Numbers. ${convert('pdf')}`;
    case 'ods':
      return `LibreOffice Calc and OpenOffice open ${F} files, and so do Excel and Google Sheets. ${convert('xlsx')}`;
    case 'csv':
      return `${F} files open in any spreadsheet program (Excel, LibreOffice Calc, Google Sheets, Numbers) and in any text editor. To get a spreadsheet with formatting, convert it to XLSX here.`;
    case 'numbers':
      return `${F} files open in Apple Numbers on a Mac, iPhone or iPad, and on iCloud.com. ${convert('xlsx')}`;
    case 'et':
      return `WPS Office opens ${F} files, and so does LibreOffice Calc. ${convert('xlsx')}`;
    case 'pptx':
    case 'ppt':
    case 'pptm':
    case 'ppsx':
    case 'pps':
    case 'potx':
    case 'pot':
      return `Microsoft PowerPoint opens ${F} files, and so do LibreOffice Impress, Google Slides and Apple Keynote. ${convert('pdf')}`;
    case 'odp':
      return `LibreOffice Impress and OpenOffice open ${F} files, and so do PowerPoint and Google Slides. ${convert('pdf')}`;
    case 'mp3':
    case 'wav':
    case 'flac':
    case 'aac':
    case 'm4a':
    case 'm4b':
    case 'oga':
    case 'opus':
    case 'weba':
    case 'wma':
    case 'aiff':
    case 'aif':
    case 'aifc':
    case 'ac3':
    case 'amr':
    case 'au':
    case 'caf':
    case 'voc':
    case 'dss':
      return `Most media players open ${F} files: VLC plays almost every audio format, and the player on your phone or computer handles the common ones. ${convert('mp3')}`;
    case 'svg':
    case 'svgz':
    case 'ai':
    case 'cdr':
    case 'emf':
    case 'wmf':
    case 'vsd':
    case 'cgm':
    case 'sk':
    case 'sk1':
      return `${F} files open in design programs such as Inkscape (free), Illustrator, CorelDRAW and Affinity Designer, and ${id === 'svg' || id === 'svgz' ? 'in every web browser' : 'in Office programs and viewers'}. ${convert('png')}`;
    case 'ttf':
    case 'otf':
      return `Double-click a ${F} file to install it on Windows or a Mac, or open it in a font viewer or an editor such as FontForge. Programs list the font after you restart them. To use it on a web page, convert it to WOFF2 here.`;
    case 'woff':
    case 'woff2':
      return `${F} fonts are for web pages: a browser loads one through @font-face. To install the font on a computer or use it in an office program, convert it to TTF here.`;
    case 'eot':
      return `${F} fonts are read by Internet Explorer 6 to 11 and by FontForge. To install the font on a computer, convert it to TTF here; to use it on a web page in other browsers, convert it to WOFF2.`;
    case 'dat':
      return `It depends on where it came from. A winmail.dat or ATT00001.dat attached to an e-mail is Outlook's pack of the mail's attachments: drop it on this page and the files inside come out, opened in your browser, nothing uploaded. A DAT from a Video CD's MPEGAV folder (AVSEQ01.DAT) is a film: VLC plays it, and for a phone, a TV or a video editor, convert it to MP4. ${convert('mp4')}`;
    case 'mp4':
    case 'mov':
    case 'mkv':
    case 'avi':
    case 'webm':
    case 'wmv':
    case 'flv':
    case 'm4v':
    case '3gp':
    case '3g2':
    case '3gpp':
      return `VLC plays Video CD ${F} files straight from the disc's MPEGAV folder. For a phone, a TV or a video editor, convert the film to MP4. ${convert('mp4')}`;
    case 'mpg':
    case 'mpeg':
    case 'mod':
    case 'vob':
    case 'ts':
    case 'mts':
    case 'm2ts':
    case 'mxf':
    case 'dv':
    case 'dvr':
    case 'ogv':
    case 'ogg':
    case 'rm':
    case 'rmvb':
    case 'swf':
    case 'cavs':
    case 'wtv':
      return `VLC plays almost every video format, ${F} included, and so does the player on most computers. For a phone or a TV, MP4 is the safest choice. ${convert('mp4')}`;
    case 'epub':
      return `Almost every e-reader and reading app opens ${F} files (Kobo, Apple Books, Google Play Books, Calibre), and Kindles do since 2022. ${convert('pdf')}`;
    case 'mobi':
    case 'azw':
    case 'azw3':
    case 'azw4':
    case 'prc':
      return `Kindle e-readers and Kindle apps open ${F} files, and so do Calibre and many reading apps. ${convert('epub')}`;
    case 'fb2':
    case 'pml':
    case 'rb':
    case 'snb':
    case 'tcr':
    case 'pdb':
    case 'lit':
    case 'lrf':
      return `${F} files open in Calibre and in a few reading apps, and on the old e-readers made for them. ${convert('epub')}`;
    case 'htmlz':
      return `${F} files open in Calibre; unzip one and its HTML opens in any web browser. ${convert('epub')}`;
    case 'txtz':
      return `${F} files open in Calibre; unzip one and its text opens in any text editor. ${convert('epub')}`;
    case 'chm':
      return `${F} files open in the Windows help viewer, in Calibre and in apps such as KchmViewer. ${convert('epub')}`;
    case 'cbz':
    case 'cbr':
    case 'cbc':
      return `Comic readers such as CDisplay, YACReader, Comic Rack and Calibre open ${F} files. ${convert('pdf')}`;
    case 'key':
      return `${F} files open in Apple Keynote on a Mac, iPhone or iPad, and on iCloud.com. ${convert('pptx')}`;
    case 'dps':
      return `WPS Office opens ${F} files, and so does LibreOffice Impress. ${convert('pptx')}`;
  }
  return `Most word processors open ${F} files. ${convert('pdf')}`;
}

function toContent(to: string, limits: ContentLimits, base: Base): PageContent {
  const T = label(to);
  const inputs = (isMediaOutput(to) ? inputsFor(to) : documentInputsFor(to)).filter((id) => id !== to);
  const famous = POPULAR_INPUTS.filter((id) => id !== to && inputs.includes(id)).slice(0, 4);
  const toHub = hubOfLiveOutput(to);
  const thing = toHub === 'audio' ? 'audio or video file' : HUB_SINGLE[toHub];
  const inBrowser = inputs.some((id) => documentInBrowser(id, to));
  const lead = `${famous.map(label).join(', ')} and ${inputs.length - famous.length} other ${thing} formats can be converted to ${T}: drop your files above, and ${T} is already chosen as the output. ${
    inBrowser ? `${HUB_TOOL[toHub] === 'ffmpeg' ? 'Nearly all of them' : 'Some conversions'} run right in your browser, so your ${thing}s stay on your device.` : 'Files are converted on our server and deleted 72 hours later.'
  }`;
  return {
    ...base,
    breadcrumbs: [
      { label: 'Home', path: '/' },
      hubCrumb(hubOfLiveOutput(to)),
      { label: `Convert to ${T}`, path: converterPath({ from: null, to }) },
    ],
    lead,
    formats: [card(to, false)],
    steps: {
      title: `How to convert ${thing}s to ${T}`,
      items: [
        `Click Select File, or drop your ${thing}s anywhere on this page. Any of the ${inputs.length} supported formats works.`,
        `${T} is already chosen as the output on this page.`,
        `Click Convert, then Download when it's done.`,
      ],
    },
    table: compareTable([to]),
    notes: [],
    faq: [
      { q: `Why convert to ${T}?`, a: `${facts(to).about} Best for: ${facts(to).bestFor}.` },
      { q: `Which ${thing} formats can be converted to ${T}?`, a: `${inputs.map(label).join(', ')}.` },
      { q: `Is converting to ${T} free?`, a: freeAnswer(limits) },
      { q: `Are my ${thing}s uploaded anywhere?`, a: manyPrivacyAnswer(inBrowser, HUB_TOOL[toHub] ?? null) },
    ],
    links: [
      { title: `Convert to ${T} from`, items: linksTo(inputs.map((from) => ({ from, to }))) },
      allOf(hubOfLiveOutput(to)),
    ],
  };
}

function hubContent(hub: DocumentHub, limits: ContentLimits, base: Base): PageContent {
  const inputs = documentInputsOfHub(hub);
  const groups = (Object.keys(DOCUMENT_GROUP_LABELS) as DocumentGroup[])
    .filter((group) => hubOfGroup(group) === hub)
    .map((group) => ({
      title: `${DOCUMENT_GROUP_LABELS[group]}: convert from`,
      items: linksTo(inputs.filter((fmt) => fmt.group === group).map((fmt) => ({ from: fmt.id, to: null }))),
    }))
    .filter((g) => g.items.length);
  const outputs = inOrder([...new Set(inputs.flatMap((fmt) => outputsFor(fmt.id)))]);
  const own = (to: string) => hubOfLiveOutput(to) === hub;
  const noun = HUB_LABELS[hub].toLowerCase();
  const inBrowser = inputs.some((f) => outputsFor(f.id).some((to) => documentInBrowser(f.id, to)));
  const others = LIVE_DOCUMENT_HUBS.filter((h) => h !== hub);
  const pages = hub === 'document' || hub === 'spreadsheet' || hub === 'presentation' || hub === 'ebook';
  const lead =
    hub === 'document'
      ? `ConvertKitty is a free online document converter. It reads ${inputs.length} formats, including Word (DOC and DOCX), PDF, ODT, RTF, Markdown, HTML, LaTeX, WordPerfect and Pages, and saves them as ${outputs.map(label).join(', ')}. Plain text and PDF conversions run in your browser where they can; the rest are done on our server and deleted after 72 hours.`
      : `ConvertKitty is a free online ${noun} converter. It reads ${inputs.length} formats, including ${HUB_EXAMPLES[hub]}, and saves them as ${outputs.map(label).join(', ')}. ${
          inBrowser ? `${HUB_TOOL[hub] === 'ffmpeg' ? 'Nearly all' : 'Some'} conversions run in your browser; the rest are` : 'Conversions are'
        } done on our server, and your files are deleted 72 hours later.`;
  return {
    ...base,
    breadcrumbs: [{ label: 'Home', path: '/' }, hubCrumb(hub)],
    lead,
    formats: [],
    steps: {
      title: `How to convert ${HUB_ONE[hub]}`,
      items: [
        `Click Select File, or drop your files anywhere on this page.`,
        `Pick the format you want next to each file: ${(POPULAR_DOCUMENT_OUTPUTS_BY_HUB[hub] ?? outputs.slice(0, 3)).filter((to) => outputs.includes(to)).slice(0, 3).map(label).join(', ') || outputs.slice(0, 3).map(label).join(', ')} or another.`,
        'Click Convert, then Download when it is done.',
      ],
    },
    table: null,
    notes: [],
    faq: [
      ...(HUB_EXTRA[hub]?.faq.slice(0, 1) ?? []),
      { q: `Which ${noun} formats can I convert?`, a: `${inputs.map((f) => f.label).join(', ')}.` },
      ...(HUB_EXTRA[hub]?.faq.slice(1) ?? []),
      { q: `Are my ${noun} files uploaded anywhere?`, a: manyPrivacyAnswer(inBrowser, HUB_TOOL[hub] ?? null) },
      { q: `Is converting ${noun} files free?`, a: freeAnswer(limits) },
      { q: `How large can my ${noun} files be?`, a: manySizeAnswer(inBrowser, limits, HUB_TOOL[hub] ?? null) },
      ...(pages ? [{ q: 'Can I choose which pages to convert?', a: 'Yes. For conversions to PDF and to pictures, click Options next to a file and write the pages, for example 1-3,5.' }] : []),
      { q: 'Does it work on my phone?', a: 'Yes. ConvertKitty runs in any modern web browser, on a computer or a phone, with nothing to install.' },
    ],
    links: [
      { title: 'Popular conversions', items: linksTo(POPULAR_DOCUMENT_PAIRS.filter(([from]) => hubOfInput(from) === hub).map(([from, to]) => ({ from, to }))) },
      ...groups,
      { title: `Convert ${HUB_TAB_LABELS[hub].toLowerCase()} to`, items: linksTo(DOCUMENT_ONLY_OUTPUT_IDS.filter(own).map((to) => ({ from: null, to }))) },
      {
        title: 'Other converters',
        items: [
          ...others.map((h) => ({ label: `${HUB_LABELS[h]} converter`, path: converterPath(hubPage(h)) })),
          { label: 'Image converter', path: converterPath({ from: null, to: null, hub: 'image' }) },
          { label: 'ZIP, RAR, 7Z and other archives', path: '/archive-converter' },
        ],
      },
    ].filter((g) => g.items.length),
  };
}

/** The outputs a hub's steps name first. */
const POPULAR_DOCUMENT_OUTPUTS_BY_HUB: Partial<Record<DocumentHub, string[]>> = {
  document: ['pdf', 'docx', 'txt'],
  spreadsheet: ['pdf', 'xlsx', 'csv'],
  presentation: ['pdf', 'pptx', 'jpg'],
  ebook: ['epub', 'pdf', 'mobi'],
  audio: ['mp3', 'wav', 'flac'],
  video: ['mp4', 'webm', 'gif'],
  vector: ['svg', 'png', 'pdf'],
  font: ['woff2', 'ttf', 'otf'],
};

/** Everything below the drop area for one document page. */
export function documentPageContent(page: ConverterPage, limits: ContentLimits = {}): PageContent {
  const { from, to } = page;
  const hero = documentHeroText(page);
  const base = { title: hero.title, heroText: hero.text, updated: CONTENT_UPDATED };
  if (page.hub && page.hub !== 'image') return hubContent(page.hub, limits, base);
  if (from && to) return pairContent(from, to, limits, base);
  if (from) return fromContent(from, limits, base);
  return toContent(to!, limits, base);
}
