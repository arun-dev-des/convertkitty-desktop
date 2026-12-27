/**
 * Puts the larger programs of the app together for each kind of computer, from their makers' own downloads (checked against the sums in
 * programs.json): LibreOffice, Inkscape, calibre, FontForge, pandoc, LibRaw, Python with a few packages, and Ghostscript, MuPDF, Poppler,
 * DjVuLibre and libjxl from conda-forge (for Windows, FontForge and DjVuLibre from MSYS2).
 *
 *   node scripts/programs.ts darwin-x64 [part…]        parts: office inkscape calibre fontforge pandoc raw python unix eot
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, copyFileSync, createReadStream, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { copyWithLibraries, msys2 } from './windows.ts';

type System = 'darwin-x64' | 'darwin-arm64' | 'win32-x64';
const root = path.join(import.meta.dirname, '..');
const cache = path.join(root, 'tools/cache');
const listFile = path.join(import.meta.dirname, 'programs.json');
const list = JSON.parse(readFileSync(listFile, 'utf8')) as Record<string, { url: string; sha256?: string }>;
const [system, ...only] = process.argv.slice(2) as [System, ...string[]];
const target = path.join(root, 'tools', system);
const arm = system === 'darwin-arm64';
const win = system === 'win32-x64';
mkdirSync(target, { recursive: true });

const sh = (cmd: string, args: string[], opts = {}) => execFileSync(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'], ...opts });

async function sum(file: string) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer);
  return hash.digest('hex');
}
/** A download, from the cache or the web; its sum is noted the first time and demanded ever after. */
async function get(name: string): Promise<string> {
  const entry = list[name];
  if (!entry) throw new Error(`programs.json has no ${name}`);
  const file = path.join(cache, name);
  mkdirSync(cache, { recursive: true });
  if (!existsSync(file)) {
    sh('curl', ['-sfL', '--retry', '3', '-o', `${file}.part`, entry.url]);
    renameSync(`${file}.part`, file);
  }
  const got = await sum(file);
  if (!entry.sha256) {
    entry.sha256 = got;
    writeFileSync(listFile, `${JSON.stringify(list, null, 2)}\n`);
  } else if (entry.sha256 !== got) throw new Error(`${name} is not the file expected (${got})`);
  return file;
}
function fromDmg(dmg: string, app: string, name = app) {
  const at = mkdtempSync(path.join(os.tmpdir(), 'kitty-dmg-'));
  sh('/bin/sh', ['-c', 'yes | hdiutil attach -nobrowse -readonly -noverify -mountpoint "$1" "$2" > /dev/null', 'sh', at, dmg]);
  try {
    rmSync(path.join(target, name), { recursive: true, force: true });
    sh('ditto', [path.join(at, app), path.join(target, name)]);
  } finally {
    sh('hdiutil', ['detach', at, '-force']);
  }
}
const drop = (base: string, ...names: string[]) => names.forEach((n) => rmSync(path.join(target, base, n), { recursive: true, force: true }));
/** Where a file of this name is, the least deep one first. */
function find(dir: string, name: string): string {
  const found = readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) => path.basename(f).toLowerCase() === name).sort((a, b) => a.length - b.length)[0];
  if (!found) throw new Error(`${name} is not in ${dir}`);
  return path.join(dir, found);
}
function copyDir(from: string, name: string) {
  rmSync(path.join(target, name), { recursive: true, force: true });
  cpSync(from, path.join(target, name), { recursive: true });
}
/** The libraries nobody brought must be Windows' own. */
function ownWindows(names: string[]) {
  const known = /^(api-ms-win-.*|advapi32|bcrypt|comctl32|comdlg32|crypt32|dnsapi|dwmapi|dwrite|gdi32|gdiplus|hid|imm32|iphlpapi|kernel32|msimg32|msvcrt|ncrypt|ole32|oleaut32|opengl32|rpcrt4|secur32|setupapi|shell32|shlwapi|user32|userenv|usp10|version|winmm|wldap32|ws2_32)\.dll$|^winspool\.drv$/;
  const missing = names.filter((n) => !known.test(n));
  if (missing.length) throw new Error(`missing: ${missing.join(', ')}`);
}
/** Inkscape 1.4.4's DXF writer stops at a drawing whose first line begins at the corner: it compares with a colour it has not set yet. */
function mendDxf(extensions: string) {
  const file = path.join(target, extensions, 'dxf_outlines.py');
  const before = '        self.poly = [[0.0, 0.0]]  # LWPOLYLINE data\n';
  const text = readFileSync(file, 'utf8');
  if (text.split(before).length !== 2) throw new Error('dxf_outlines.py is not the one expected');
  writeFileSync(file, text.replace(before, `${before}        self.color_LWPOLY = None  # changed for ConvertKitty: these two were read before they were set\n        self.layer_LWPOLY = "0"\n`));
}
const isMachO = (file: string) => {
  const b = readFileSync(file).subarray(0, 4).toString('hex');
  return ['cffaedfe', 'cafebabe'].includes(b);
};
/** Every file and folder under `dir`, links left alone (frameworks link to themselves in circles). */
function walk(dir: string, found: { files: string[]; dirs: string[] } = { files: [], dirs: [] }) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      found.dirs.push(full);
      walk(full, found);
    } else if (entry.isFile()) found.files.push(full);
  }
  return found;
}
const programsIn = (dir: string) => walk(dir).files.filter((f) => statSync(f).size >= 4096 && isMachO(f));
/** Keeps one chip's code of files that carry both. */
function thin(dir: string) {
  const want = arm ? 'arm64' : 'x86_64';
  for (const file of programsIn(dir)) {
    const archs = sh('lipo', ['-archs', file]).trim().split(' ');
    if (archs.length > 1 && archs.includes(want)) sh('lipo', ['-thin', want, file, '-output', file]);
  }
}
/**
 * Signs what was changed again, from the inside out. macOS calls a program whose files don't match its signature damaged, and offers to
 * throw it away: this must come before the program is ever started. The makers' entitlements are kept. (A release is signed once more,
 * with the owner's certificate.)
 */
function sign(name: string) {
  // They work in the background: no icon in the Dock, no "quit unexpectedly, reopen?" (after which macOS asks a question at the next start and
  // the conversion waits for the answer), and never offered for opening files. Their own identity keeps them apart from the same program
  // installed by the person.
  sh('plutil', ['-replace', 'CFBundleIdentifier', '-string', `com.convertkitty.tools.${name.replace('.app', '')}`, path.join(target, name, 'Contents/Info.plist')]);
  for (const bundle of [path.join(target, name), ...walk(path.join(target, name)).dirs.filter((d) => d.endsWith('.app'))]) {
    const plist = path.join(bundle, 'Contents/Info.plist');
    if (!existsSync(plist)) continue;
    sh('plutil', ['-replace', 'LSBackgroundOnly', '-bool', 'true', plist]);
    for (const key of ['CFBundleDocumentTypes', 'UTExportedTypeDeclarations', 'UTImportedTypeDeclarations', 'CFBundleURLTypes', 'NSServices']) {
      try {
        sh('plutil', ['-remove', key, plist]);
      } catch {
        // it has none
      }
    }
  }
  const at = path.join(target, name);
  const again = ['--force', '--sign', '-', '--timestamp=none', '--preserve-metadata=identifier,entitlements'];
  const depth = (f: string) => f.split(path.sep).length;
  const files = programsIn(at).sort((a, b) => depth(b) - depth(a));
  for (let i = 0; i < files.length; i += 100) sh('codesign', [...again, ...files.slice(i, i + 100)]);
  const bundles = walk(at).dirs.filter((d) => /\.(app|xpc|bundle)$/.test(d) || /\.framework\/Versions\/[^/]+$/.test(d)).sort((a, b) => depth(b) - depth(a));
  for (const bundle of [...bundles, ...(name.endsWith('.app') ? [at] : [])]) {
    try {
      sh('codesign', [...again.slice(0, -1), '--preserve-metadata=entitlements', bundle]);
    } catch (err) {
      if (bundle === at) throw err; // folders that only look like bundles don't matter
    }
  }
}

/** Unpacks a Windows installer (MSI) with its folders, which 7-Zip can't tell. */
async function fromMsi(msi: string): Promise<string> {
  const at = path.join(cache, `${path.basename(msi)}-unpacked`);
  if (existsSync(at)) return at;
  const tool = path.join(cache, 'msitools');
  if (!existsSync(tool)) conda(tool, `osx-${process.arch === 'arm64' ? 'arm64' : '64'}`, ['msitools']);
  const fresh = `${at}-new`;
  rmSync(fresh, { recursive: true, force: true });
  sh(path.join(tool, 'bin/msiextract'), ['-C', fresh, msi]);
  renameSync(fresh, at);
  return at;
}
/** Fetches packages of conda-forge, for any system. */
function conda(to: string, platform: string, packages: string[]) {
  sh(path.join(cache, 'mm/bin/micromamba'), ['create', '-y', '-q', '-p', to, '-c', 'conda-forge', '--platform', platform, ...packages], { env: { ...process.env, MAMBA_ROOT_PREFIX: path.join(cache, 'mm/root') } });
}

/** Copies what a Mac program loads from a conda environment, and what that loads, into `to`. */
function libraries(env: string, to: string, except: RegExp = /^$/) {
  const done = new Set<string>();
  const follow = (file: string) => {
    for (const line of sh('otool', ['-L', file]).split('\n').slice(1)) {
      const name = /^\s+(?:@rpath|@loader_path(?:\/\.\.\/lib)?|@executable_path\/\.\.\/lib)\/(\S+)/.exec(line)?.[1] ?? (line.includes(env) ? path.basename(line.trim().split(' ')[0]!) : null);
      if (!name || done.has(name) || except.test(name)) continue;
      done.add(name);
      const from = path.join(env, 'lib', name);
      if (!existsSync(from)) throw new Error(`${name}, needed by ${file}, is missing`);
      copyFileSync(realpathSync(from), path.join(to, name));
      follow(from);
    }
  };
  return follow;
}

/** The licence of every conda package that has a file in `dirs`, with a list of them. */
function licences(env: string, dirs: string[], to: string) {
  const names = new Set(dirs.flatMap((d) => readdirSync(d)));
  const lines: string[] = [];
  rmSync(to, { recursive: true, force: true });
  mkdirSync(to, { recursive: true });
  for (const file of readdirSync(path.join(env, 'conda-meta')).filter((f) => f.endsWith('.json')).sort()) {
    const p = JSON.parse(readFileSync(path.join(env, 'conda-meta', file), 'utf8')) as { name: string; version: string; license?: string; url: string; files: string[]; extracted_package_dir: string };
    if (!p.files.some((f) => names.has(path.basename(f)))) continue;
    lines.push(`${p.name} ${p.version}   ${p.license ?? 'see its files'}   ${p.url}`);
    const own = path.join(p.extracted_package_dir, 'info/licenses');
    if (existsSync(own)) cpSync(own, path.join(to, p.name), { recursive: true });
  }
  writeFileSync(path.join(to, 'LIST.txt'), `From conda-forge. How each was built, and where its source code is: https://github.com/conda-forge/<name>-feedstock\n\n${lines.join('\n')}\n`);
}

/** One set of button pictures instead of ten: no button is ever shown. */
const fewerIcons = (config: string) => readdirSync(path.join(target, config)).filter((n) => /^images_(?!colibre\.zip|helpimg)/.test(n)).forEach((n) => drop(config, n));

const PARTS: Record<string, () => Promise<void>> = {
  async office() {
    if (win) {
      const at = await fromMsi(await get('LibreOffice_26.2.7_Win_x86-64.msi'));
      copyDir(path.dirname(path.dirname(find(at, 'soffice.com'))), 'LibreOffice');
      // Microsoft's C++ runtime, which its installer puts into Windows: here it stays beside the programs, as Microsoft allows.
      const runtime = readdirSync(path.join(at, 'System64')).filter((n) => /^(msvcp140|vcruntime140|concrt140).*\.dll$/i.test(n));
      if (!runtime.length) throw new Error('no C++ runtime in the installer');
      for (const n of runtime) for (const to of ['LibreOffice/program', '.', 'python']) if (existsSync(path.join(target, to))) copyFileSync(path.join(at, 'System64', n), path.join(target, to, n));
      drop('LibreOffice', 'help', 'share/gallery', 'share/wizards', 'share/extensions', 'share/template', 'readmes', 'System', 'System64', 'Fonts', 'program/resource');
      fewerIcons('LibreOffice/share/config');
      // Its windows in other languages.
      for (const n of readdirSync(path.join(target, 'LibreOffice/share/registry'))) if (/^Langpack-(?!en-US)/.test(n)) drop('LibreOffice/share/registry', n);
      return;
    }
    fromDmg(await get(arm ? 'LibreOffice_26.2.7_MacOS_aarch64.dmg' : 'LibreOffice_26.2.7_MacOS_x86-64.dmg'), 'LibreOffice.app');
    // Its own help, clip art, dictionaries, wizards and sample templates: nobody opens LibreOffice's window here.
    drop('LibreOffice.app/Contents/Resources', 'help', 'gallery', 'wizards', 'extensions', 'template', 'readmes');
    fewerIcons('LibreOffice.app/Contents/Resources/config');
    sign('LibreOffice.app');
  },
  async inkscape() {
    if (win) {
      const at = path.join(cache, 'inkscape-win');
      if (!existsSync(at)) sh(path.join(root, `tools/${process.platform}-${process.arch}/7zz`), ['x', '-y', '-bd', `-o${at}`, await get('inkscape-1.4.4_2026-05-05_dcaf3e7-x64.7z')]);
      copyDir(path.dirname(path.dirname(find(at, 'inkscape.com'))), 'Inkscape');
      drop('Inkscape', 'share/inkscape/tutorials', 'share/inkscape/examples', 'share/inkscape/screens', 'share/inkscape/doc', 'share/locale', 'share/doc', 'share/man', 'share/gtk-doc', 'share/gir-1.0', 'lib/libinkscape_base.dll.a');
      mendDxf('Inkscape/share/inkscape/extensions');
      return;
    }
    fromDmg(await get(arm ? 'Inkscape-1.4.4_arm64.dmg' : 'Inkscape-1.4.4_x86_64.dmg'), 'Inkscape.app');
    drop('Inkscape.app/Contents/Resources/share/inkscape', 'tutorials', 'examples', 'screens', 'doc');
    drop('Inkscape.app/Contents/Resources/share', 'locale', 'doc', 'man', 'gtk-doc', 'gir-1.0');
    mendDxf('Inkscape.app/Contents/Resources/share/inkscape/extensions');
    sign('Inkscape.app');
  },
  async calibre() {
    if (win) {
      const at = await fromMsi(await get('calibre-64bit-9.21.0.msi'));
      copyDir(path.dirname(find(at, 'ebook-convert.exe')), 'calibre');
      drop('calibre', 'app/resources/localization/locales.zip', 'app/resources/langtool', 'app/share/espeak-ng-data', 'app/resources/qtwebengine_devtools_resources.pak');
      return;
    }
    fromDmg(await get('calibre-9.21.0.dmg'), 'calibre.app');
    // Its grammar checker and its voice. (Its reader window stays: calibre starts its helpers from inside it.)
    drop('calibre.app/Contents/Resources', 'resources/localization/locales.zip', 'resources/langtool', 'espeak-ng-data');
    thin(path.join(target, 'calibre.app'));
    sign('calibre.app');
  },
  async fontforge() {
    if (win) {
      const at = await msys2(['fontforge', 'djvulibre'], path.join(cache, 'msys2'));
      rmSync(path.join(target, 'fontforge'), { recursive: true, force: true });
      ownWindows(copyWithLibraries(path.join(at, 'bin'), ['fontforge.exe', 'ddjvu.exe'], path.join(target, 'fontforge/bin')));
      cpSync(path.join(at, 'share/fontforge'), path.join(target, 'fontforge/share/fontforge'), { recursive: true });
      cpSync(path.join(at, 'share/licenses'), path.join(target, 'fontforge/licences'), { recursive: true });
      const python = readdirSync(path.join(at, 'lib')).find((n) => /^python3\.\d+$/.test(n))!;
      cpSync(path.join(at, 'lib', python), path.join(target, 'fontforge/lib', python), { recursive: true, filter: (f) => !/\/(site-packages|test|idlelib|tkinter|ensurepip|turtledemo|__pycache__|config-[^/]*)(\/|$)/.test(f.slice(at.length)) });
      return;
    }
    // Its own download has a window nobody needs here, and runs on Intel only: this builds the part that converts, for either chip. It uses
    // the app's Python, and finds it by standing beside it.
    const platform = arm ? 'osx-arm64' : 'osx-64';
    const env = path.join(cache, `font-${platform}`);
    if (!existsSync(env)) conda(env, platform, ['glib', 'freetype', 'libxml2-devel', 'giflib', 'libjpeg-turbo', 'libpng', 'libtiff', 'woff2', 'zlib', 'libiconv', 'gettext', 'python=3.12']);
    const here = path.join(cache, 'font-osx-64');
    if (!existsSync(here)) throw new Error('build the Intel set first: its Python runs the build');
    const tools = path.join(cache, 'buildtools');
    if (!existsSync(tools)) conda(tools, 'osx-64', ['cmake', 'ninja', 'pkg-config']);
    const at = mkdtempSync(path.join(os.tmpdir(), 'kitty-font-'));
    sh('tar', ['-xf', await get('fontforge-20251009.tar.xz'), '-C', at, '--strip-components', '1']);
    const chip = arm ? 'arm64' : 'x86_64';
    const link = `-L${env}/lib -lintl -Wl,-headerpad_max_install_names`;
    const own = { env: { PATH: `${tools}/bin:/usr/bin:/bin`, HOME: at, PKG_CONFIG_LIBDIR: `${env}/lib/pkgconfig:${env}/share/pkgconfig` } };
    const options = {
      CMAKE_BUILD_TYPE: 'Release', CMAKE_SYSTEM_PROCESSOR: chip, CMAKE_OSX_ARCHITECTURES: chip, CMAKE_OSX_DEPLOYMENT_TARGET: '13.0',
      CMAKE_PREFIX_PATH: env, CMAKE_FIND_ROOT_PATH: env, CMAKE_IGNORE_PREFIX_PATH: `/usr/local;/opt/homebrew;${tools}`,
      CMAKE_C_FLAGS: `-I${env}/include -w`, CMAKE_CXX_FLAGS: `-I${env}/include -w`, CMAKE_EXE_LINKER_FLAGS: link, CMAKE_SHARED_LINKER_FLAGS: link,
      ENABLE_GUI: 'OFF', ENABLE_PYTHON_EXTENSION: 'OFF', ENABLE_DOCS: 'OFF', ENABLE_LIBSPIRO: 'OFF', ENABLE_LIBREADLINE: 'OFF', ENABLE_WOFF2: 'ON',
      Python3_EXECUTABLE: `${here}/bin/python3.12`, Python3_INCLUDE_DIR: `${env}/include/python3.12`, Python3_LIBRARY: `${env}/lib/libpython3.12.dylib`,
    };
    const build = path.join(at, 'build');
    sh(path.join(tools, 'bin/cmake'), ['-G', 'Ninja', '-S', at, '-B', build, ...Object.entries(options).map(([k, v]) => `-D${k}=${v}`)], own);
    sh(path.join(tools, 'bin/ninja'), ['-C', build, 'fontforgeexe'], own);
    const python = path.join(target, 'python');
    const lib = path.join(python, 'lib/fontforge');
    rmSync(lib, { recursive: true, force: true });
    mkdirSync(lib);
    const program = path.join(python, 'bin/fontforge');
    copyFileSync(path.join(build, 'bin/fontforge'), program);
    copyFileSync(path.join(build, 'lib/libfontforge.4.dylib'), path.join(lib, 'libfontforge.4.dylib'));
    const follow = libraries(env, lib, /^lib(python|fontforge)/);
    follow(program);
    follow(path.join(lib, 'libfontforge.4.dylib'));
    for (const [file, places] of [[program, ['@executable_path/../lib/fontforge', '@executable_path/../lib']], [path.join(lib, 'libfontforge.4.dylib'), ['@loader_path', '@loader_path/..']]] as const) {
      for (const [, old] of sh('otool', ['-l', file]).matchAll(/cmd LC_RPATH\n.*\n\s+path (.*) \(offset/g)) sh('install_name_tool', ['-delete_rpath', old!, file]);
      for (const place of places) sh('install_name_tool', ['-add_rpath', place, file]);
    }
    for (const file of [program, path.join(lib, 'libfontforge.4.dylib')]) {
      const name = sh('otool', ['-L', file]).split('\n').map((l) => l.trim().split(' ')[0]!).find((n) => n.includes('libpython3.12'));
      if (name) sh('install_name_tool', ['-change', name, '@rpath/libpython3.12.dylib', file]);
    }
    licences(env, [lib], path.join(lib, 'licences'));
    copyFileSync(path.join(at, 'LICENSE'), path.join(lib, 'licences/FontForge.txt'));
    for (const file of [program, ...readdirSync(lib).filter((n) => n.endsWith('.dylib')).map((n) => path.join(lib, n))]) sh('codesign', ['--force', '--sign', '-', file]);
    rmSync(at, { recursive: true });
  },
  async pandoc() {
    const zip = await get(win ? 'pandoc-3.15-windows-x86_64.zip' : arm ? 'pandoc-3.15-arm64-macOS.zip' : 'pandoc-3.15-x86_64-macOS.zip');
    const at = mkdtempSync(path.join(os.tmpdir(), 'kitty-pandoc-'));
    sh('unzip', ['-q', zip, '-d', at]);
    const exe = win ? 'pandoc.exe' : 'pandoc';
    const file = readdirSync(at, { recursive: true, withFileTypes: true }).find((e) => e.isFile() && e.name === exe)!;
    copyFileSync(path.join(file.parentPath, exe), path.join(target, exe));
    chmodSync(path.join(target, exe), 0o755);
    rmSync(at, { recursive: true });
  },
  /** Python with the packages of the PDF converters, and those programs' sources beside them. */
  async python() {
    const build = `cpython-3.12.16+20261215-${win ? 'x86_64-pc-windows-msvc' : arm ? 'aarch64-apple-darwin' : 'x86_64-apple-darwin'}-install_only_stripped.tar.gz`;
    const at = path.join(target, 'python');
    rmSync(at, { recursive: true, force: true });
    sh('tar', ['-xzf', await get(build), '-C', target]);
    const lib = win ? path.join(at, 'Lib') : path.join(at, 'lib/python3.12');
    const packages = path.join(lib, 'site-packages');
    // The Python that fetches: a fresh one for this computer, because the finished sets have no pip.
    const fresh = mkdtempSync(path.join(os.tmpdir(), 'kitty-pip-'));
    sh('tar', ['-xzf', await get(`cpython-3.12.16+20261215-${process.arch === 'arm64' ? 'aarch64' : 'x86_64'}-apple-darwin-install_only_stripped.tar.gz`), '-C', fresh]);
    const own = path.join(fresh, 'python/bin/python3.12');
    const platforms = win ? ['win_amd64'] : arm ? ['macosx_14_0_arm64', 'macosx_13_0_arm64', 'macosx_12_0_arm64', 'macosx_11_0_arm64', 'macosx_10_9_universal2', 'macosx_10_13_universal2'] : ['macosx_14_0_x86_64', 'macosx_13_0_x86_64', 'macosx_12_0_x86_64', 'macosx_11_0_x86_64', 'macosx_10_13_x86_64', 'macosx_10_9_x86_64', 'macosx_10_9_universal2', 'macosx_10_13_universal2'];
    // The versions of the server, without sums: those are of the Linux builds.
    const wanted = readFileSync(path.join(root, '../server/requirements-documents.txt'), 'utf8').match(/^[\w.-]+==[\w.]+/gm)!;
    // (cryptography has no builds for Intel Macs after 48)
    const hwp = readFileSync(path.join(root, '../server/requirements-hwp.txt'), 'utf8').match(/^[\w.-]+==[\w.]+/gm)!;
    sh(own, ['-m', 'pip', 'install', '--quiet', '--no-deps', '--only-binary=:all:', '--no-compile', '--target', packages, '--upgrade', '--python-version', '3.12', '--implementation', 'cp', ...platforms.flatMap((p) => ['--platform', p]), ...wanted, ...hwp.filter((r) => !r.startsWith('pyhwp')).map((r) => (!win && !arm ? r.replace(/^cryptography==.*/, 'cryptography==48.0.1') : r))]);
    // pyhwp comes as a source package: pure Python, the same everywhere.
    sh(own, ['-m', 'pip', 'install', '--quiet', '--no-deps', '--no-compile', '--no-binary', 'pyhwp', '--target', packages, '--upgrade', ...hwp.filter((r) => r.startsWith('pyhwp'))]);
    for (const junk of ['pip', 'idlelib', 'tkinter', 'turtledemo', 'test', 'ensurepip', 'lib2to3']) for (const base of [lib, packages]) rmSync(path.join(base, junk), { recursive: true, force: true });
    // acefile is one file; its optional speed-up in C is left out.
    sh('tar', ['-xzf', await get('acefile-0.6.14.tar.gz'), '-C', fresh]);
    copyFileSync(path.join(fresh, 'acefile-0.6.14/acefile.py'), path.join(packages, 'acefile.py'));
    rmSync(fresh, { recursive: true });
    for (const name of readdirSync(packages)) if (/^pip-.*dist-info$/.test(name)) rmSync(path.join(packages, name), { recursive: true });
    if (!win) for (const junk of ['include', 'share', 'lib/tcl8.6', 'lib/tk8.6', 'lib/tcl9.0', 'lib/tk9.0', 'lib/itcl4.3.2', 'lib/thread3.0.1', 'lib/tcl9', 'lib/pkgconfig']) rmSync(path.join(at, junk), { recursive: true, force: true });
  },
  /** Ghostscript, MuPDF, Poppler, DjVuLibre and libjxl, with the libraries they load and nothing else. */
  async unix() {
    const platform = win ? 'win-64' : arm ? 'osx-arm64' : 'osx-64';
    const env = path.join(cache, `conda-${platform}`);
    if (!existsSync(env)) conda(env, platform, ['poppler', 'ghostscript', 'mupdf', 'libjxl-tools', ...(win ? [] : ['djvulibre'])]);
    const at = path.join(target, 'unix');
    rmSync(at, { recursive: true, force: true });
    if (win) {
      const lib = path.join(env, 'Library');
      ownWindows(copyWithLibraries(path.join(lib, 'bin'), ['gswin64c.exe', 'gsdll64.dll', 'mutool.exe', 'djxl.exe', ...['info', 'toppm', 'totext', 'tohtml', 'tops', 'tocairo', 'images', 'fonts', 'separate', 'unite'].map((n) => `pdf${n}.exe`)], path.join(at, 'bin')));
      for (const share of ['poppler']) if (existsSync(path.join(lib, 'share', share))) cpSync(path.join(lib, 'share', share), path.join(at, 'share', share), { recursive: true });
      licences(env, [path.join(at, 'bin')], path.join(at, 'licences'));
      return;
    }
    const wanted = ['gs', 'mutool', 'ddjvu', 'djxl', 'pdfinfo', 'pdftoppm', 'pdftotext', 'pdftohtml', 'pdftops', 'pdftocairo', 'pdfimages', 'pdffonts', 'pdfseparate', 'pdfunite'];
    mkdirSync(path.join(at, 'bin'), { recursive: true });
    mkdirSync(path.join(at, 'lib'), { recursive: true });
    const follow = libraries(env, path.join(at, 'lib'));
    for (const name of wanted) {
      copyFileSync(realpathSync(path.join(env, 'bin', name)), path.join(at, 'bin', name));
      follow(path.join(env, 'bin', name));
    }
    // (Ghostscript carries its files and fonts inside itself.)
    for (const share of ['poppler', 'djvu']) if (existsSync(path.join(env, 'share', share))) cpSync(path.join(env, 'share', share), path.join(at, 'share', share), { recursive: true, dereference: true });
    licences(env, [path.join(at, 'bin'), path.join(at, 'lib')], path.join(at, 'licences'));
    // Fonts: the Mac's own.
    mkdirSync(path.join(at, 'etc'), { recursive: true });
    writeFileSync(path.join(at, 'etc/fonts.conf'), '<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "fonts.dtd"><fontconfig><dir>/System/Library/Fonts</dir><dir>/Library/Fonts</dir><dir>~/Library/Fonts</dir><dir prefix="relative">../../LibreOffice.app/Contents/Resources/fonts/truetype</dir><cachedir prefix="xdg">convertkitty-fonts</cachedir></fontconfig>\n');
  },
  /** LibRaw's developer of camera files, built here for the chip wanted, as the server's was. */
  async raw() {
    if (win) {
      const at = mkdtempSync(path.join(os.tmpdir(), 'kitty-raw-'));
      sh('unzip', ['-q', await get('LibRaw-0.22.3-Win64.zip'), '-d', at]);
      for (const e of readdirSync(at, { recursive: true, withFileTypes: true })) if (e.isFile() && /^(dcraw_emu\.exe|libraw\.dll)$/i.test(e.name)) copyFileSync(path.join(e.parentPath, e.name), path.join(target, e.name));
      rmSync(at, { recursive: true });
      return;
    }
    const at = mkdtempSync(path.join(os.tmpdir(), 'kitty-raw-'));
    sh('tar', ['-xzf', await get('LibRaw-0.22.3.tar.gz'), '-C', at, '--strip-components', '1']);
    const triple = arm ? 'arm64-apple-macos13' : 'x86_64-apple-macos13';
    const sources = readdirSync(path.join(at, 'src'), { recursive: true, withFileTypes: true }).filter((e) => e.isFile() && /\.cpp$/.test(e.name) && !/_ph\.cpp$/.test(e.name)).map((e) => path.join(e.parentPath, e.name));
    const sdk = sh('xcrun', ['--show-sdk-path']).trim();
    sh('/bin/sh', ['-c', `cd "$1" && shift && printf '%s\\n' "$@" | xargs -P 6 -n 6 sh -c 'exec clang++ -c -O3 -std=c++11 -w -target ${triple} -isysroot ${sdk} -DUSE_ZLIB -DUSE_X3FTOOLS -I. "$@"' sh`, 'sh', at, ...sources, path.join(at, 'samples/dcraw_emu.cpp')]);
    const objects = readdirSync(at).filter((n) => n.endsWith('.o')).map((n) => path.join(at, n));
    sh('clang++', ['-target', triple, '-isysroot', sdk, '-o', path.join(target, 'dcraw_emu'), ...objects, '-lz']);
    rmSync(at, { recursive: true });
  },
  /** libeot, which unpacks compressed EOT fonts. It uses variables it never set, so every variable starts at zero. */
  async eot() {
    const at = mkdtempSync(path.join(os.tmpdir(), 'kitty-eot-'));
    sh('tar', ['-xzf', await get('libeot-0.01.tar.gz'), '-C', at, '--strip-components', '1']);
    writeFileSync(path.join(at, 'inc/err.h'), '');
    const sources = readdirSync(path.join(at, 'src'), { recursive: true, withFileTypes: true }).filter((e) => e.isFile() && e.name.endsWith('.c') && e.name !== 'eot2ttf.c').map((e) => path.join(e.parentPath, e.name));
    const flags = ['-O1', '-w', '-ftrivial-auto-var-init=zero', '-DDECOMPRESS_ON', `-I${path.join(at, 'inc')}`, path.join(root, 'native/eot2ttf.c'), ...sources];
    if (win) {
      const zig = path.join(cache, 'zig');
      if (!existsSync(zig)) {
        mkdirSync(zig);
        sh('tar', ['-xf', await get('zig-x86_64-macos-0.17.1.tar.xz'), '-C', zig, '--strip-components', '1']);
      }
      sh(path.join(zig, 'zig'), ['cc', '-target', 'x86_64-windows-gnu', '-s', ...flags, '-o', path.join(target, 'eot2ttf.exe')]);
      rmSync(path.join(target, 'eot2ttf.pdb'), { force: true });
    } else sh('clang', ['-target', arm ? 'arm64-apple-macos13' : 'x86_64-apple-macos13', '-isysroot', sh('xcrun', ['--show-sdk-path']).trim(), ...flags, '-o', path.join(target, 'eot2ttf')]);
    rmSync(at, { recursive: true });
  },
};

for (const part of only.length ? only : ['pandoc', 'raw', 'eot', 'unix', 'python', 'office', 'inkscape', 'calibre', 'fontforge']) {
  const began = Date.now();
  await PARTS[part]!();
  console.log(system, part, `${Math.round((Date.now() - began) / 1000)} s`);
}
