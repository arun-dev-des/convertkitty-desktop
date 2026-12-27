/**
 * Packs the app for one kind of computer:   node scripts/dist.ts darwin-x64 | darwin-arm64 | win32-x64
 *
 * With a "Developer ID Application" certificate in the keychain the Mac app is signed with it, and with a saved notary password as well
 * (xcrun notarytool store-credentials convertkitty) Apple checks it, so that it opens on any Mac. Without one it is signed for this Mac only.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { build, Platform, Arch, type Configuration } from 'electron-builder';
import { signApp } from './sign.ts';

const root = path.join(import.meta.dirname, '..');
const system = process.argv[2] ?? `${process.platform}-${process.arch}`;
const win = system === 'win32-x64';
const needed = win
  ? ['7z.exe', '7z.dll', 'ffmpeg.exe', 'ffprobe.exe', 'pandoc.exe', 'dcraw_emu.exe', 'eot2ttf.exe', 'python/python.exe', 'unix/bin/gswin64c.exe', 'unix/bin/gsdll64.dll', 'unix/bin/mutool.exe', 'fontforge/bin/fontforge.exe', 'fontforge/bin/ddjvu.exe', 'Inkscape/bin/inkscape.com', 'calibre/ebook-convert.exe', 'LibreOffice/program/soffice.com']
  : ['7zz', 'ffmpeg', 'ffprobe', 'pandoc', 'dcraw_emu', 'eot2ttf', 'python/bin/python3.12', 'unix/bin/gs', 'unix/bin/mutool', 'unix/bin/ddjvu', 'python/bin/fontforge', 'Inkscape.app', 'calibre.app', 'LibreOffice.app'];
const missing = needed.filter((n) => !existsSync(path.join(root, 'tools', system, n)));
if (missing.length) throw new Error(`tools/${system} lacks ${missing.join(', ')}: run scripts/tools.ts and scripts/programs.ts first`);

execFileSync('node', [path.join(root, 'scripts/build.ts')], { stdio: 'inherit' });
const quiet = (cmd: string, args: string[]) => {
  try {
    return execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return '';
  }
};
const certificate = !win && /"(Developer ID Application: [^"]+)"/.exec(quiet('security', ['find-identity', '-v', '-p', 'codesigning']))?.[1];
const notary = certificate && quiet('xcrun', ['notarytool', 'history', '--keychain-profile', 'convertkitty']) !== '';
console.log(win ? 'Windows' : certificate ? `Signed as ${certificate}${notary ? ', checked by Apple' : ', NOT checked by Apple (no notary password saved)'}` : 'Signed for this Mac only: no Developer ID certificate');
if (notary) process.env.APPLE_KEYCHAIN_PROFILE = 'convertkitty';
// package.json takes the programs from here. (Its own ${platform} is the computer that packs, not the one it packs for.)
process.env.KITTY_SYSTEM = system;
if (win) process.env.ELECTRON_BUILDER_COMPRESSION_LEVEL ??= '5';
const config: Configuration = win ? {} : { mac: { identity: certificate ? certificate.replace('Developer ID Application: ', '') : '-', notarize: !!notary, sign: ({ app }) => signApp(app, certificate || '-', path.join(root, 'build/entitlements.plist')) } };
const made = await build({ projectDir: root, publish: 'never', targets: (win ? Platform.WINDOWS : Platform.MAC).createTarget(win ? 'nsis' : 'dmg', system.endsWith('arm64') ? Arch.arm64 : Arch.x64), config });
const inside = path.join(root, 'release', win ? 'win-unpacked/resources/tools' : `${system.endsWith('arm64') ? 'mac-arm64' : 'mac'}/ConvertKitty.app/Contents/Resources/tools`);
const strange = [...needed.filter((n) => !existsSync(path.join(inside, n))), ...readdirSync(inside).filter((n) => !existsSync(path.join(root, 'tools', system, n)))];
if (strange.length) throw new Error(`The packed app has the wrong programs inside: ${strange.join(', ')}`);
// Apple checked the app before it went into the disk image; the image is what people download, so it is signed and checked as well.
if (certificate)
  for (const dmg of made.filter((f) => f.endsWith('.dmg'))) {
    execFileSync('codesign', ['--force', '--timestamp', '--sign', certificate, dmg], { stdio: 'inherit' });
    if (!notary) continue;
    execFileSync('xcrun', ['notarytool', 'submit', dmg, '--keychain-profile', 'convertkitty', '--wait'], { stdio: 'inherit' });
    execFileSync('xcrun', ['stapler', 'staple', dmg], { stdio: 'inherit' });
  }
for (const file of made.filter((f) => /\.(dmg|exe)$/.test(f))) console.log(`${path.basename(file)}: ${Math.round(statSync(file).size / 1e6)} MB, sha256 ${createHash('sha256').update(readFileSync(file)).digest('hex')}`);
