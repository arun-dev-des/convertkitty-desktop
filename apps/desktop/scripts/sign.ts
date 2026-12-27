/**
 * Signs the finished Mac app: every program and library inside it, innermost first, then the app itself. electron-builder's own signer follows
 * links in circles and signs every binary file, pictures included, which runs out of open files with 25,000 of them.
 */
import { execFile } from 'node:child_process';
import { closeSync, openSync, readdirSync, readFileSync, readSync, existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const EXECUTE = 2;

/** What kind of Mac program a file is (2: started by itself, others: loaded by one), or 0. */
export function machO(file: string): number {
  const fd = openSync(file, 'r');
  try {
    const head = Buffer.alloc(4096);
    const size = readSync(fd, head, 0, head.length, 0);
    if (size < 32) return 0;
    let at = 0;
    // Built for two chips: the first one tells. (A Java class starts with the same four bytes, then a version number of 45 or more.)
    if (head.readUInt32BE(0) === 0xcafebabe) {
      if (head.readUInt32BE(4) > 8) return 0;
      at = head.readUInt32BE(16);
      if (readSync(fd, head, 0, 32, at) < 32) return 0;
    }
    return head.readUInt32LE(0) === 0xfeedfacf ? head.readUInt32LE(12) : 0;
  } finally {
    closeSync(fd);
  }
}

const BUNDLE = /\.(app|framework|xpc|appex|bundle|plugin|mdimporter|qlgenerator)$/;
const CODE = /^Contents\/(Frameworks|SharedFrameworks|PlugIns|Plug-ins|XPCServices|Helpers|MacOS)\//;
const infoOf = (dir: string) => ['Contents/Info.plist', 'Resources/Info.plist', 'Versions/Current/Resources/Info.plist'].map((f) => path.join(dir, f)).find(existsSync);

/** `identity`: the certificate's name, or "-" for this Mac only. */
export async function signApp(app: string, identity: string, entitlements: string) {
  const programs: string[] = [];
  const libraries: string[] = [];
  const others: string[] = [];
  const bundles: string[] = [];
  const mains = new Set<string>();
  const walk = async (dir: string, owner = '') => {
    const info = BUNDLE.test(dir) && infoOf(dir);
    if (info) {
      bundles.push(dir);
      owner = dir;
      // A bundle's main program is signed with the bundle.
      const text = readFileSync(info);
      const xml = text.subarray(0, 6).toString() === 'bplist' ? (await run('plutil', ['-convert', 'xml1', '-o', '-', info])).stdout : text.toString();
      const name = /<key>CFBundleExecutable<\/key>\s*<string>([^<]+)</.exec(xml)?.[1];
      if (name) for (const place of ['Contents/MacOS', '.', ...(existsSync(path.join(dir, 'Versions')) ? readdirSync(path.join(dir, 'Versions')).map((v) => `Versions/${v}`) : [])]) mains.add(path.join(dir, place, name));
    }
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) await walk(file, owner);
      else if (entry.isFile()) {
        const kind = machO(file);
        if (kind === 1) throw new Error(`${file} is a half-made program: leave it out`);
        if (kind) (kind === EXECUTE ? programs : libraries).push(file);
        // Where macOS expects programs, anything else needs a signature as well (kept beside the file, as an extended attribute).
        else if (owner.endsWith('.app') && CODE.test(path.relative(owner, file))) others.push(file);
      }
    }
  };
  await walk(app);
  const base = ['--force', '--sign', identity, '--options', 'runtime', identity === '-' ? '--timestamp=none' : '--timestamp'];
  const rights = ['--entitlements', entitlements];
  const sign = async (files: string[], args: string[], together: number) => {
    const lots: string[][] = [];
    for (let i = 0; i < files.length; i += together) lots.push(files.slice(i, i + together));
    await Promise.all(Array.from({ length: Math.min(4, os.cpus().length) }, async () => {
      for (let lot = lots.shift(); lot; lot = lots.shift()) await run('codesign', [...base, ...args, ...lot], { maxBuffer: 1 << 26 }).catch((e: { stderr?: string }) => {
        throw new Error(`codesign: ${(e.stderr ?? String(e)).split('\n').filter((l) => !/replacing existing signature/.test(l)).join('\n')}`);
      });
    }));
  };
  await sign(libraries.filter((f) => !mains.has(f)), [], 25);
  await sign(others, [], 25);
  await sign(programs.filter((f) => !mains.has(f)), rights, 25);
  const depth = (f: string) => f.split('/').length;
  for (const bundle of bundles.sort((a, b) => depth(b) - depth(a))) await sign([bundle], bundle.endsWith('.framework') ? [] : rights, 1);
  await run('codesign', ['--verify', '--deep', '--strict', app], { maxBuffer: 1 << 26 });
  console.log(`Signed ${libraries.length} libraries, ${programs.length} programs, ${others.length} other files and ${bundles.length} bundles`);
}
