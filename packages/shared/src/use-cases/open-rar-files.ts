import { FREE_PLAN } from '../plan.ts';
import { CLIENT_MAX_BYTES } from '../route.ts';
import { size, type ContentSection } from '../content.ts';
import { converterPath } from '../pages.ts';
import { USE_CASES_PATH, link, pair, seconds, type UseCase } from './kit.ts';

/**
 * Twelve real RAR and 7Z files from the real-file collection (corpus/samples.json: rarfile's and py7zr's test files), opened with the extractor
 * on this page in Chrome on 8 November 2026. "Opened" means the list of files showed; "Download all as ZIP" was also tried on the oldest RAR, a
 * RAR 5, an LZMA2+BCJ2 7Z and the Zstandard 7Z (which listed but could not be unpacked). Times are from dropping the file to the list showing.
 */
const RAR_TEST: ReadonlyArray<readonly [archive: string, result: string, ms: number]> = [
  ['RAR 1.5 (1990s), with a comment', 'Opened, files saved', 287],
  ['RAR 2, made on Unix', 'Opened', 257],
  ['RAR 3, with a comment', 'Opened', 258],
  ['RAR 3, keeping file owners', 'Opened', 258],
  ['RAR 5, with file times', 'Opened, files saved', 254],
  ['RAR 3, password-protected', 'Asked for the password', 271],
  ['RAR 5, password-protected', 'Asked for the password', 272],
  ['7Z, LZMA2 with BCJ2 (19 files)', 'Opened, files saved', 281],
  ['7Z, solid, file names with umlauts', 'Opened', 259],
  ['7Z, not solid, file names with umlauts', 'Opened', 256],
  ['7Z, LZMA with the SPARC filter', 'Opened', 257],
  ['7Z, Zstandard compression', 'Listed, but files can’t be unpacked', 252],
];

export const OPEN_RAR_FILES: UseCase = {
  slug: 'open-rar-files',
  title: 'Open RAR on Mac, iPhone & Android, No App | ConvertKitty',
  description: 'Open RAR and 7Z files on a Mac, iPhone, iPad, Android phone or Chromebook in your browser, free and with nothing to install. Password-protected ones too.',
  heading: 'How do I open a RAR file on a Mac, iPhone or Android phone?',
  heroText: 'Drop the RAR or 7Z file here: it opens right in your browser, with no app to install, and you save the files you need. It works the same on a Mac, iPhone, iPad, Android phone and PC.',
  name: 'Open RAR and 7Z files on a Mac, iPhone or Android',
  summary: 'What each device opens on its own, how to open the rest in a browser with no app, and what to do about passwords and split archives.',
  from: 'rar',
  to: null,
  tool: 'extract',
  linkedFrom: ['extract:rar', 'extract:7z', 'rar>zip', 'rar>7z', '7z>zip', 'rar', '7z'],
  updated: '2026-11-08',
  content: (limits) => {
    const browser = size(CLIENT_MAX_BYTES);
    const server = size(limits.maxFileBytes ?? FREE_PLAN.maxFileBytes);
    const sections: ContentSection[] = [
      {
        id: 'your-device',
        title: 'Can your device open RAR files on its own?',
        paragraphs: [
          'RAR is WinRAR’s format, and most devices don’t open it out of the box. Here is what each one can do by itself, and what to use when it can’t.',
        ],
        table: {
          head: ['Device', 'RAR', '7Z', 'With a password', 'If it can’t'],
          rows: [
            ['Windows 11 (version 23H2 or newer)', 'Yes, in File Explorer', 'Yes', 'No', 'Use the extractor on this page'],
            ['Windows 10', 'No', 'No', 'No', 'Use the extractor on this page'],
            ['Mac (Archive Utility)', 'No', 'No', 'No', 'Use the extractor on this page'],
            ['iPhone and iPad (Files app)', 'No', 'No', 'No', 'Use the extractor in Safari'],
            ['Chromebook (Files app)', 'Yes', 'Yes', 'Not for 7Z', 'Use the extractor in Chrome'],
            ['Android phone', 'Depends on the phone’s file app', 'Depends', 'Usually no', 'Use the extractor in Chrome'],
          ],
        },
        tip: 'The extractor on this page runs inside your browser, so it works the same on every one of these devices, and archives up to 200 MB never leave your device.',
      },
      {
        id: 'mac',
        title: 'Open a RAR file on a Mac',
        paragraphs: ['A Mac’s built-in Archive Utility opens ZIP files but not RAR or 7Z, so double-clicking a RAR does nothing useful. Either open it here, with nothing to install:'],
        list: {
          ordered: true,
          items: [
            'Drag the RAR file onto the top of this page (or click Select File). It opens at once, in Safari or Chrome.',
            'Click **Save** next to a file to keep just that one, or tick several and click **Download selected as ZIP**.',
            'Or click **Download all as ZIP**: macOS opens the ZIP with a double-click.',
          ],
        },
        tip: 'If you open RAR files every day, a free Mac app saves a step: The Unarchiver and Keka both open RAR and 7Z with a double-click.',
      },
      {
        id: 'iphone',
        title: 'Open a RAR file on an iPhone or iPad, with no app',
        paragraphs: ['The Files app on an iPhone or iPad unzips ZIP files but can’t open RAR. Safari can, with this page:'],
        list: {
          ordered: true,
          items: [
            'Open this page in Safari and tap **Select File**.',
            'Tap **Choose File** and find the RAR in the Files app (your downloads are in its Downloads folder).',
            'The list of files appears. Tap **Save** next to a file: Safari puts it in the Downloads folder of the Files app.',
          ],
        },
      },
      {
        id: 'android',
        title: 'Open a RAR file on Android',
        paragraphs: ['Some Android phones’ file apps open RAR files and some don’t. With this page it works on any of them:'],
        list: {
          ordered: true,
          items: [
            'Open this page in Chrome and tap **Select File**.',
            'Choose the RAR file, usually in **Downloads**.',
            'Tap **Save** next to the files you need. They go to your Downloads folder.',
          ],
        },
      },
      {
        id: 'windows',
        title: 'On Windows',
        paragraphs: [
          'Windows 11 opens RAR and 7Z files in File Explorer since the 23H2 update, from September 2023: double-click the archive, or right-click it and choose **Extract All**. It can’t open password-protected archives, though, and it is slow with large ones. Windows 10 can’t open RAR at all.',
          'For either case, the extractor on this page works in Edge or Chrome, asks for passwords, and needs no install. 7-Zip is the free app to install if you work with archives a lot.',
        ],
      },
      {
        id: 'password',
        title: 'Password-protected RAR files',
        paragraphs: [
          'When a RAR or 7Z file has a password, the extractor asks for it and then opens the files, all in your browser. Without the right password the files can’t be read: the encryption is what keeps them private, and no tool can open them legitimately. Ask whoever sent the archive.',
        ],
      },
      {
        id: 'our-test',
        title: 'We tested it: twelve real archives',
        paragraphs: [
          `We opened twelve real RAR and 7Z files with the extractor on this page, from a RAR 1.5 file made in the 1990s to RAR 5 and several kinds of 7Z, in Chrome on a laptop. Eleven opened in about a quarter of a second each, and the password-protected ones asked for their password. One kind failed: a 7Z compressed with **Zstandard**, which only special builds of 7-Zip make. Its list of files showed, but the files couldn’t be unpacked.`,
        ],
        table: {
          head: ['Archive', 'Result', 'Time to open'],
          rows: RAR_TEST.map(([archive, result, ms]) => [archive, result, seconds(ms)]),
        },
        tip: 'Tested on 8 November 2026 with real test files from the rarfile and py7zr projects. Bigger archives take longer: the time grows with the size of the file.',
      },
      {
        id: 'problems',
        title: 'When a RAR file won’t open',
        list: {
          items: [
            '**“The archive is damaged” or “unexpected end of archive”:** the download most likely stopped part-way, so the end of the file is missing. Download it again and compare its size with the size on the website.',
            '**Split archives (.part1.rar, .part2.rar, .r00, .7z.001):** ConvertKitty opens single-file archives only. Put all the parts in one folder and open the first part with 7-Zip on Windows, or The Unarchiver or Keka on a Mac.',
            '**A 7Z made with Zstandard:** the list of files shows but the files can’t be unpacked. Ask the sender for a normal 7Z or a ZIP.',
            `**A file bigger than ${browser}:** it is opened on our server instead (up to ${server}); you get all the files back in one ZIP, and the archive is deleted after 72 hours.`,
            '**Wrong password:** the extractor says so; passwords are case-sensitive, so check Caps Lock.',
          ],
        },
      },
      {
        id: 'convert',
        title: 'Should you convert RAR to ZIP?',
        paragraphs: [
          `If you are going to share the files or open them again later, yes: every computer and phone opens ZIP without an app. ${link('rar', 'zip', 'RAR to ZIP')} keeps every file exactly as it was. To make a smaller archive instead, ${link('rar', '7z', 'RAR to 7Z')} usually compresses better.`,
        ],
      },
      {
        id: 'how-it-works',
        title: 'How the extractor on this page works',
        paragraphs: [
          `ConvertKitty runs 7-Zip, compiled to WebAssembly, inside your browser. Archives up to ${browser} are opened on your device and never uploaded: nothing to install, no account, free. Larger archives, up to ${server}, are opened on our server, sent back as one ZIP and deleted 72 hours later.`,
        ],
      },
    ];

    return {
      lead: 'Open the RAR file in your browser with the extractor at the top of this page: it lists everything inside, and you save single files or all of them as a ZIP. Nothing is installed and files up to 200 MB never leave your device. A Mac, iPhone and iPad can’t open RAR files on their own; Windows 11 and Chromebooks can, except password-protected ones.',
      formats: [],
      sections,
      steps: null,
      table: null,
      notes: [],
      faq: [
        { q: 'How do I open a RAR file on a Mac for free?', a: 'Open it with the RAR extractor on ConvertKitty in Safari or Chrome: it lists the files and lets you save one or all of them, with nothing to install. A Mac’s built-in Archive Utility can’t open RAR. Free apps such as The Unarchiver and Keka can, if you’d rather install one.' },
        { q: 'How do I open a RAR file on an iPhone without an app?', a: 'Open ConvertKitty’s RAR extractor in Safari, tap Select File and choose the RAR from the Files app. The files inside are listed, and you save the ones you need. The iPhone’s Files app unzips ZIP files but can’t open RAR.' },
        { q: 'How do I open a RAR file on Android?', a: 'Open ConvertKitty’s RAR extractor in Chrome, tap Select File and choose the RAR from your Downloads. Tap Save next to the files you need. It works on any Android phone, whatever its file app supports.' },
        { q: 'Can Windows 11 open RAR files?', a: 'Yes. Since the 23H2 update (September 2023), Windows 11 opens RAR and 7Z files in File Explorer. It can’t open password-protected archives, though. Windows 10 can’t open RAR files at all without an app.' },
        { q: 'How do I open a password-protected RAR file?', a: 'Open it in ConvertKitty’s extractor and type the password when it asks; the files then open in your browser. Without the right password the files can’t be read by any tool, because they are encrypted.' },
        { q: 'How do I open a split RAR file (.part1.rar, .r00)?', a: 'Put all the parts in one folder and open the first part with 7-Zip (Windows) or The Unarchiver or Keka (Mac); they join the parts as they unpack. ConvertKitty opens single-file archives only.' },
        { q: 'Is it safe to open RAR files online?', a: `With ConvertKitty, archives up to ${browser} are opened inside your browser and never uploaded. Only larger ones go to our server, over an encrypted connection, and are deleted 72 hours later. As with any download, only open files from people you trust.` },
        { q: 'Why does my RAR file say it is damaged?', a: 'Usually the download stopped part-way and the end of the file is missing. Download it again and check that its size matches the one on the website. Split archives also look damaged when a part is missing.' },
        { q: 'Should I convert RAR to ZIP?', a: 'Yes, if you will share the files or keep them: every computer and phone opens ZIP without an app, and converting keeps every file exactly the same. ConvertKitty converts RAR to ZIP in your browser for files up to 200 MB.' },
      ],
      sources: [
        { label: 'Windows 11 can now extract RAR and 7-Zip archives (23H2)', url: 'https://pureinfotech.com/window-11-extract-rar-7zip-archival-formats/', publisher: 'Pureinfotech' },
        { label: 'Windows 11 gets native RAR support: how it compares', url: 'https://www.neowin.net/news/windows-11-gets-native-rar-support-here-is-how-it-compares-to-winrar-and-other-apps/', publisher: 'Neowin' },
        { label: 'ChromeOS can now open 7z, ISO, RAR and other archive formats', url: 'https://chromeunboxed.com/chromeos-archive-mount-update-release', publisher: 'Chrome Unboxed' },
        { label: 'How to open RAR files on an iPhone', url: 'https://www.makeuseof.com/how-to-open-rar-files-ios/', publisher: 'MakeUseOf' },
        { label: 'The Unarchiver (free Mac app)', url: 'https://theunarchiver.com/', publisher: 'MacPaw' },
        { label: 'Keka (free Mac app)', url: 'https://www.keka.io/', publisher: 'Keka' },
        { label: '7-Zip (free Windows app)', url: 'https://www.7-zip.org/', publisher: '7-Zip' },
        { label: 'RAR and WinRAR', url: 'https://www.rarlab.com/', publisher: 'RARLAB' },
      ],
      links: [
        { title: 'Tools for this', items: [{ label: 'Extract RAR Files', path: converterPath({ from: 'rar', to: null, extract: true }) }, { label: 'Extract 7Z Files', path: converterPath({ from: '7z', to: null, extract: true }) }, { label: 'Extract Files from Any Archive', path: converterPath({ from: null, to: null, extract: true }) }, pair('rar', 'zip'), pair('7z', 'zip'), pair('rar', '7z')] },
        { title: 'More', items: [{ label: 'Archive Converter', path: '/archive-converter' }, { label: 'Use cases', path: USE_CASES_PATH }] },
      ],
    };
  },
};

