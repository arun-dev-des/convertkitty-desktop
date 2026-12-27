/** Where the programs that came with the app are. */
import { execFile } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const exe = process.platform === 'win32' ? '.exe' : '';
/** Inside the installed app they are in Resources/tools; while developing, in apps/desktop/tools/<system>-<chip>. */
function folder(): string {
  const packed = process.resourcesPath ? path.join(process.resourcesPath, 'tools') : '';
  if (packed && existsSync(packed)) return packed;
  return path.join(process.env.CONVERTKITTY_DESKTOP ?? path.join(import.meta.dirname, '..'), 'tools', `${process.platform}-${process.arch}`);
}
const dir = folder();
const mac = process.platform === 'darwin';

/**
 * No program the app starts can reach the network, whatever a file asks for (a document can name a picture on the web, a playlist can name a
 * server). macOS enforces it. On Windows the programs are told to use a proxy that doesn't exist, which those that can fetch anything obey.
 */
const NO_NETWORK = '(version 1)(allow default)(deny network*)(allow network* (local unix-socket))(allow network* (remote unix-socket))' +
  // Nor a place in the Dock: Inkscape's window library asks for one even when no window opens.
  '(deny mach-lookup (global-name "com.apple.coreservices.launchservicesd"))';
export const offline = mac ? ['/usr/bin/sandbox-exec', '-p', NO_NETWORK] : null;
/** The larger programs work on copies in the temporary folder: they can't write anywhere in the person's own. */
const NO_WRITING = `(deny file-write* (subpath ${JSON.stringify(realpathSync(os.homedir()))}))`;
const NOWHERE = 'http://127.0.0.1:9';
const PROXY = Object.fromEntries(['http_proxy', 'https_proxy', 'ftp_proxy', 'all_proxy', 'HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY'].map((k) => [k, NOWHERE]));

/** Tells the converters shared with the website's server where everything is. Nothing is ever taken from the computer's own programs. */
export function setUpTools() {
  const dist = process.env.CONVERTKITTY_DIST ?? import.meta.dirname;
  const unpacked = dist.replace(/app\.asar(?=[\\/]|$)/, 'app.asar.unpacked');
  const t = (...parts: string[]) => path.join(dir, ...parts);
  const env: Record<string, string> = mac
    ? {
        SOFFICE_PATH: t('LibreOffice.app/Contents/MacOS/soffice'),
        INKSCAPE_PATH: t('Inkscape.app/Contents/MacOS/inkscape'),
        EBOOK_CONVERT_PATH: t('calibre.app/Contents/MacOS/ebook-convert'),
        FONTFORGE_PATH: t('python/bin/fontforge'),
        DOC_PYTHON: t('python/bin/python3.12'),
        GS_PATH: t('unix/bin/gs'),
        MUTOOL_PATH: t('unix/bin/mutool'),
        PDFTOPPM_PATH: t('unix/bin/pdftoppm'),
        DDJVU_PATH: t('unix/bin/ddjvu'),
        DJXL_PATH: t('unix/bin/djxl'),
        DCRAW_EMU_PATH: t('dcraw_emu'),
      }
    : {
        SOFFICE_PATH: t('LibreOffice/program/soffice.com'),
        INKSCAPE_PATH: t('Inkscape/bin/inkscape.com'),
        EBOOK_CONVERT_PATH: t('calibre/ebook-convert.exe'),
        FONTFORGE_PATH: t('fontforge/bin/fontforge.exe'),
        DOC_PYTHON: t('python/python.exe'),
        GS_PATH: t('unix/bin/gswin64c.exe'),
        MUTOOL_PATH: t('unix/bin/mutool.exe'),
        PDFTOPPM_PATH: t('unix/bin/pdftoppm.exe'),
        DDJVU_PATH: t('fontforge/bin/ddjvu.exe'),
        DJXL_PATH: t('unix/bin/djxl.exe'),
        DCRAW_EMU_PATH: t('dcraw_emu.exe'),
      };
  // Never "reopen windows": none of these has one, and macOS would ask first.
  if (mac) for (const name of ['Inkscape', 'LibreOffice', 'calibre']) execFile('/usr/bin/defaults', ['write', `com.convertkitty.tools.${name}`, 'ApplePersistenceIgnoreState', '-bool', 'true'], () => undefined);
  // (calibre's own browser can't lock itself in once more inside the lock above)
  const common = { ...PROXY, PYTHONDONTWRITEBYTECODE: '1', QTWEBENGINE_DISABLE_SANDBOX: '1' };
  Object.assign(process.env, env, {
    PANDOC_PATH: t(`pandoc${exe}`),
    FFMPEG_PATH: tools.ffmpeg,
    CONVERTER_PY_DIR: path.join(unpacked, 'py'),
    OFFICE_PROFILE_ONCE: '1',
    IMAGE_RUNNER_PATH: path.join(dist, 'runner.js'),
    IMAGE_WASM_DIR: path.join(dist, 'wasm'),
    PATH: [dir, ...(mac ? [t('unix/bin'), '/usr/bin', '/bin'] : [t('unix/bin'), path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32')])].join(path.delimiter),
    CONVERTER_TOOL_ENV: JSON.stringify(mac ? { LANG: 'en_US.UTF-8', LC_ALL: 'en_US.UTF-8', FONTCONFIG_FILE: t('unix/etc/fonts.conf'), ...common } : common),
    ...(offline ? { CONVERTER_WRAP: JSON.stringify([...offline.slice(0, 2), NO_NETWORK + NO_WRITING]) } : {}),
  });
}
export const tools = {
  ffmpeg: path.join(dir, `ffmpeg${exe}`),
  ffprobe: path.join(dir, `ffprobe${exe}`),
  sevenzip: path.join(dir, mac ? '7zz' : '7z.exe'),
  python: mac ? path.join(dir, 'python/bin/python3.12') : path.join(dir, 'python/python.exe'),
};
