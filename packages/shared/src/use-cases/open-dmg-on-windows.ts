import { FREE_PLAN } from '../plan.ts';
import { CLIENT_MAX_BYTES } from '../route.ts';
import { size, type ContentSection } from '../content.ts';
import { converterPath } from '../pages.ts';
import { USE_CASES_PATH, link, pair, seconds, type UseCase } from './kit.ts';

/**
 * Six DMGs made on a Mac with hdiutil on 8 November 2026 (a text file, a picture and a folder in each), opened with /extract-dmg in Chrome:
 * the five unencrypted kinds listed and downloaded as one ZIP; the encrypted one failed with a generic error and an offer to try the server,
 * whose 7-Zip can't open it either, so it is now refused at once with the reason (magic.ts). Times are from dropping the file to the list.
 */
const DMG_TEST: ReadonlyArray<readonly [kind: string, result: string, ms: number]> = [
  ['Compressed (zlib), Mac OS Extended (HFS+)', 'Opened, all files saved', 238],
  ['Compressed (LZFSE), HFS+', 'Opened, all files saved', 240],
  ['Compressed (bzip2), HFS+', 'Opened, all files saved', 242],
  ['Uncompressed (read-only), HFS+', 'Opened, all files saved', 241],
  ['Compressed (zlib), APFS', 'Opened, all files saved', 266],
  ['Encrypted (AES-128, with a password)', 'Refused, with the reason', 259],
];

export const OPEN_DMG_ON_WINDOWS: UseCase = {
  slug: 'open-dmg-on-windows',
  title: 'Open DMG Files on Windows 11 Free, No App | ConvertKitty',
  description: 'Open a Mac DMG file on Windows, an iPad or Android in your browser and save the files inside, free. Why the Mac app inside won’t run, and DMG to ISO or EXE.',
  heading: 'How do I open a DMG file on Windows?',
  heroText: 'Drop the DMG here: it opens in your browser and shows the files inside, which you save one by one or all as a ZIP. Nothing to install, on Windows, an iPad or Android.',
  name: 'Open a Mac DMG file on Windows',
  summary: 'What a DMG is, how to get the files out on Windows, an iPad or Android, why the Mac app inside won’t run, and DMG to ISO or EXE.',
  from: 'dmg',
  to: null,
  tool: 'extract',
  linkedFrom: ['extract:dmg', 'dmg>zip', 'dmg>7z', 'dmg'],
  updated: '2026-11-08',
  content: (limits) => {
    const browser = size(CLIENT_MAX_BYTES);
    const server = size(limits.maxFileBytes ?? FREE_PLAN.maxFileBytes);
    const minutes = Math.round(FREE_PLAN.maxRunSeconds / 60);
    const sections: ContentSection[] = [
      {
        id: 'what-is-dmg',
        title: 'What is a DMG file, and what’s inside?',
        paragraphs: [
          'A **DMG** is an Apple disk image: a whole drive packed into one file, the way most Mac apps are downloaded. On a Mac it opens like a USB stick. Windows has no program for it (not even Windows 11, which opens ZIP, RAR and 7Z), so double-clicking a DMG does nothing useful.',
          'What you find inside decides what you can do with it:',
        ],
        table: {
          head: ['Inside the DMG', 'Useful on Windows?', 'What to do'],
          rows: [
            ['A Mac app (a folder ending in .app)', 'No: Mac apps don’t run on Windows', 'Download the Windows version from the app’s maker'],
            ['Documents, photos, music, fonts', 'Yes', 'Open the DMG here and save the files'],
            ['An installer package (.pkg)', 'No, except for the files it carries', 'Get the Windows installer instead'],
            ['A macOS installer', 'No', 'Only for installing macOS on a Mac'],
          ],
        },
      },
      {
        id: 'windows',
        title: 'Open a DMG file on Windows',
        list: {
          ordered: true,
          items: [
            'Drop the DMG at the top of this page, or click Select File. It opens in your browser (Edge, Chrome or Firefox).',
            'The files and folders inside are listed. Click **Save** next to a file to keep just that one.',
            'Or click **Download all as ZIP**: Windows opens ZIP files with a double-click.',
          ],
        },
        tip: 'Disk images formatted as Mac OS Extended also show two system folders named “HFS+ Private Data”. They belong to the disk itself, not to the files you want: leave them out.',
      },
      {
        id: 'ipad-android',
        title: 'Open a DMG file on an iPad, iPhone or Android phone',
        paragraphs: [
          'Neither iPadOS nor Android opens DMG files on its own, but this page works in Safari and Chrome on a phone or tablet: tap **Select File**, choose the DMG, and save the files you need. A Mac app inside still won’t run on a phone or iPad.',
        ],
      },
      {
        id: 'iso-exe',
        title: 'Can a DMG become an ISO or an EXE?',
        paragraphs: [
          '**DMG to EXE:** no tool can do that. A Mac app and a Windows program are built for different systems, so there is nothing to convert; the maker’s Windows version is the only way.',
          '**DMG to ISO:** ConvertKitty doesn’t make disk images, only archives. On a Mac, Apple’s own command `hdiutil convert file.dmg -format UDTO -o file` makes a CD/DVD master that you can rename to .iso. To get at the files on Windows, you don’t need an ISO: open the DMG here.',
          `**DMG to ZIP:** yes, and it is the easiest way to pass the files on: ${link('dmg', 'zip', 'DMG to ZIP')} keeps every file and folder.`,
        ],
      },
      {
        id: 'encrypted',
        title: 'Password-protected (encrypted) DMG files',
        paragraphs: [
          'A DMG made with a password in Disk Utility is encrypted, and ConvertKitty can’t open encrypted disk images, in the browser or on our server. The page tells you straight away when that is the case. Open it on a Mac with the password and copy the files out, or ask the sender for an unencrypted copy or a ZIP.',
        ],
      },
      {
        id: 'our-test',
        title: 'We tested it: six kinds of DMG',
        paragraphs: [
          'We made six DMGs on a Mac with Apple’s own tool, one of each kind macOS creates, each holding a text file, a picture and a folder, and opened them with the extractor on this page in Chrome. All five unencrypted kinds opened in about a quarter of a second, including the newer APFS and LZFSE ones, and **Download all as ZIP** gave back every file. The encrypted one is refused with the reason.',
        ],
        table: {
          head: ['DMG', 'Result', 'Time to open'],
          rows: DMG_TEST.map(([kind, result, ms]) => [kind, result, seconds(ms)]),
        },
        tip: 'Tested on 8 November 2026 with small DMGs; a large app download takes longer to open, in proportion to its size. Two visitors’ 218 MB DMGs were converted to ZIP on our server in about 6 seconds each, plus the upload.',
      },
      {
        id: 'problems',
        title: 'When a DMG won’t open',
        list: {
          items: [
            '**“The DMG is encrypted”:** it has a password; see above.',
            '**The download stopped part-way:** a DMG that is cut short can’t be read. Download it again and compare its size with the one on the website.',
            `**It is bigger than ${browser}:** it is opened on our server instead (up to ${server}, for up to ${minutes} minutes); you get all the files back in one ZIP, and the DMG is deleted after 72 hours.`,
            '**You only see an .app folder:** that is a Mac app. Its insides are program files that Windows can’t run; look for the Windows version instead.',
          ],
        },
      },
      {
        id: 'how-it-works',
        title: 'How the extractor on this page works',
        paragraphs: [
          `ConvertKitty runs 7-Zip, compiled to WebAssembly, inside your browser. DMG files up to ${browser} are opened on your device and never uploaded: free, with nothing to install and no account. Larger ones are opened on our server, where they are deleted 72 hours later.`,
        ],
      },
    ];

    return {
      lead: 'Open the DMG with the extractor at the top of this page: it runs in your browser, lists the files inside, and lets you save them one by one or all as a ZIP. Nothing is installed, and DMGs up to 200 MB never leave your computer. A Mac app inside the DMG still won’t run on Windows: download the Windows version from its maker instead.',
      formats: [],
      sections,
      steps: null,
      table: null,
      notes: [],
      faq: [
        { q: 'How do I open a DMG file on Windows 11?', a: 'Open it with ConvertKitty’s DMG extractor in Edge or Chrome: it lists the files inside and lets you save single files or all of them as a ZIP. Windows 11 opens ZIP, RAR and 7Z by itself, but not DMG.' },
        { q: 'Can I install or run a DMG file on Windows?', a: 'No. A DMG usually holds a Mac app, and Mac apps are built for macOS, so they don’t run on Windows even after you take the files out. Download the Windows version (an .exe or .msi) from the app’s maker.' },
        { q: 'Can I convert a DMG to EXE?', a: 'No tool can, because a Mac app and a Windows program are built for different systems. The only way is the Windows version of the program, from its maker.' },
        { q: 'Can I convert a DMG to ISO?', a: 'Not with ConvertKitty, which makes archives, not disk images. On a Mac, run hdiutil convert file.dmg -format UDTO -o file and rename the .cdr it makes to .iso. To reach the files on Windows, open the DMG directly instead.' },
        { q: 'How do I get files out of a DMG without a Mac?', a: 'Drop the DMG on ConvertKitty’s DMG extractor and save the files you need, or convert the whole DMG to ZIP. Documents, pictures, music and fonts inside work normally on Windows.' },
        { q: 'Can I open a DMG on an iPad or Android phone?', a: 'Yes. Open ConvertKitty’s DMG extractor in Safari or Chrome, choose the DMG and save the files inside. A Mac app inside won’t run on a phone or tablet.' },
        { q: 'Can I open a password-protected DMG?', a: 'Not with ConvertKitty: encrypted disk images can’t be opened here, and the page says so straight away. Open it on a Mac with the password and copy the files out, or ask the sender for an unencrypted copy.' },
        { q: 'Which kinds of DMG can be opened?', a: 'Compressed and uncompressed DMGs, with zlib, bzip2 or LZFSE compression, formatted as Mac OS Extended (HFS+) or APFS: every kind macOS makes except encrypted ones. All five opened in our test.' },
        { q: 'Is there a size limit for DMG files?', a: `DMGs up to ${browser} open in your browser; larger ones, up to ${server}, are opened on our server and come back as one ZIP. Files on the server are deleted after 72 hours.` },
      ],
      sources: [
        { label: 'Apple Disk Image', url: 'https://en.wikipedia.org/wiki/Apple_Disk_Image', publisher: 'Wikipedia' },
        { label: 'hdiutil manual (convert, -format UDTO)', url: 'https://ss64.com/mac/hdiutil.html', publisher: 'SS64' },
        { label: 'Windows 11 can now extract RAR and 7-Zip archives (but not DMG)', url: 'https://pureinfotech.com/window-11-extract-rar-7zip-archival-formats/', publisher: 'Pureinfotech' },
        { label: '7-Zip, which opens DMG on Windows and in this page', url: 'https://www.7-zip.org/', publisher: '7-Zip' },
      ],
      links: [
        { title: 'Tools for this', items: [{ label: 'Extract DMG Files', path: converterPath({ from: 'dmg', to: null, extract: true }) }, pair('dmg', 'zip'), pair('dmg', '7z'), pair('iso', 'zip'), { label: 'Extract Files from Any Archive', path: converterPath({ from: null, to: null, extract: true }) }] },
        { title: 'More', items: [{ label: 'Open RAR and 7Z files', path: `${USE_CASES_PATH}/open-rar-files` }, { label: 'Use cases', path: USE_CASES_PATH }] },
      ],
    };
  },
};
