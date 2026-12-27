/**
 * 7-Zip command building and output parsing, shared by the browser worker (7z-wasm)
 * and the server (native 7zz, or 7z-wasm as a fallback).
 */
import { OUTPUT_RECIPES } from './formats.ts';
import type { EntryInfo } from './safety.ts';
import { ConvertError, type ErrorCode } from './types.ts';

/**
 * Passed as the password when the user gave none, so 7-Zip fails with "Wrong password"
 * on encrypted archives instead of waiting for an interactive prompt.
 */
export const NO_PASSWORD = '__no_password_given__';

export function passwordSwitch(password?: string): string {
  return `-p${password || NO_PASSWORD}`;
}

/**
 * Opens the archive as its own format where 7-Zip would otherwise look past it: a real .deb is shown as its data.tar.*
 * unpacked, a single entry without a name, so the package seemed empty. As plain "ar" it holds control.tar.* and data.tar.*
 * (7-Zip leaves out the 4-byte debian-binary marker). `from` is the format of `archive` itself, not of an outer layer.
 */
export function typeSwitch(from?: string): string[] {
  return from === 'deb' ? ['-tar'] : [];
}

/** `7zz l -slt <archive>` */
export function listArgs(archive: string, password?: string, from?: string): string[] {
  return ['l', '-slt', '-sccUTF-8', passwordSwitch(password), ...typeSwitch(from), '--', archive];
}

/**
 * `7zz x <archive> -o<dir>`. 7-Zip already refuses links that point outside the output
 * directory (unless -snld is given, which we never do). -aou renames entries on name clashes.
 */
export function extractArgs(archive: string, outDir: string, password?: string, from?: string): string[] {
  return ['x', '-y', '-aou', '-sccUTF-8', passwordSwitch(password), ...typeSwitch(from), `-o${outDir}`, '--', archive];
}

/**
 * `7zz x <archive> -o<dir>` for chosen entries only; a folder brings everything in it. The paths are read from `listFile`
 * (one per line, UTF-8) so any number of them fits, and -spd makes names like "a*b.txt" match literally.
 */
export function extractPathsArgs(archive: string, outDir: string, listFile: string, password?: string, from?: string): string[] {
  return ['x', '-y', '-aou', '-spd', '-sccUTF-8', '-scsUTF-8', passwordSwitch(password), ...typeSwitch(from), `-o${outDir}`, `-i@${listFile}`, '--', archive];
}

/**
 * How hard to compress an archive that holds `bytes` of data. 7-Zip's usual setting (5) is already close to the best: measured on a
 * 20 MB source tree, the best deflate setting saves 1.3% and takes 7 times as long, the best LZMA setting saves 0.2% for 9% more
 * time. So the best settings are used where they are quick, on small archives, and the usual one beyond; time is what the visitor
 * waits and what credits count.
 */
export function compressionLevel(method: 'deflate' | 'lzma' | 'bzip2', bytes: number | undefined): number {
  const mb = (bytes ?? 0) / (1024 * 1024);
  if (method === 'deflate') return mb <= 8 ? 9 : mb <= 32 ? 7 : 5;
  if (method === 'bzip2') return mb <= 64 ? 7 : 5;
  return mb <= 64 ? 9 : mb <= 256 ? 7 : 5;
}

/** The compression switches for one 7-Zip archive type. The dictionary is capped at 32 MB so the browser's memory is not exhausted. */
function compressionSwitches(type: 'zip' | '7z' | 'tar' | 'gzip' | 'bzip2' | 'xz', bytes: number | undefined): string[] {
  switch (type) {
    case 'zip':
    case 'gzip':
      return [`-mx=${compressionLevel('deflate', bytes)}`];
    case '7z':
    case 'xz':
      return [`-mx=${compressionLevel('lzma', bytes)}`, '-md=32m'];
    case 'bzip2':
      return [`-mx=${compressionLevel('bzip2', bytes)}`];
    case 'tar':
      return [];
  }
}

/**
 * Commands that pack `names` (paths relative to the current directory) into `output`.
 * `tmpTar` is used as the intermediate for tar.gz / tar.bz2 / tar.xz. `bytes` is how much data goes in (it decides how hard to
 * compress, see compressionLevel). -spd turns off wildcard matching so names like "a*b.txt" are taken literally.
 */
export function packCommands(to: string, output: string, names: string[], tmpTar: string, bytes?: number): string[][] {
  const recipe = OUTPUT_RECIPES[to];
  if (!recipe) throw new ConvertError('UNSUPPORTED_CONVERSION', `Cannot write ${to}.`);
  const common = ['-y', '-spd', '-sccUTF-8'];
  const typeSwitch = `-t${recipe.archiveType}`;
  const extra = recipe.archiveType === 'zip' ? ['-mcu=on'] : [];
  if (!recipe.compress) {
    return [['a', typeSwitch, ...common, ...extra, ...compressionSwitches(recipe.archiveType, bytes), '--', output, ...names]];
  }
  const compress = recipe.compress === 'gzip' ? 'gzip' : recipe.compress;
  return [
    ['a', typeSwitch, ...common, '--', tmpTar, ...names],
    ['a', `-t${recipe.compress}`, ...common, ...compressionSwitches(compress, bytes), '--', output, tmpTar],
  ];
}

export interface SltListing {
  type?: string;
  physicalSize?: number;
  entries: EntryInfo[];
  /** True when any entry reports "Encrypted = +". */
  encrypted: boolean;
}

/**
 * True when a 7z archive's header is encrypted (created with -mhe). 7-Zip compiled to WASM
 * can't report "Wrong password" for these (its C++ exception escapes), so we check the bytes:
 * the next-header is an encoded header (0x17) whose coder is AES-256 (06 F1 07 01).
 */
export function isHeaderEncrypted7z(read: (offset: number, length: number) => Uint8Array): boolean {
  const start = read(0, 32);
  if (start.length < 32 || start[0] !== 0x37 || start[1] !== 0x7a) return false;
  const view = new DataView(start.buffer, start.byteOffset, start.byteLength);
  const offset = Number(view.getBigUint64(12, true));
  const size = Number(view.getBigUint64(20, true));
  if (!size || size > 1 << 20) return false;
  const header = read(32 + offset, Math.min(size, 4096));
  if (header[0] !== 0x17) return false;
  for (let i = 0; i + 3 < header.length; i++) {
    if (header[i] === 0x06 && header[i + 1] === 0xf1 && header[i + 2] === 0x07 && header[i + 3] === 0x01) return true;
  }
  return false;
}

/** Parses `7zz l -slt` output into the archive type and its entries. */
export function parseSlt(lines: string[]): SltListing {
  const result: SltListing = { entries: [], encrypted: false };
  let i = lines.findIndex((l) => l.trim() === '--');
  // Archive properties sit between "--" and "----------".
  for (i = i < 0 ? 0 : i + 1; i < lines.length; i++) {
    const line = lines[i]!;
    if (line.startsWith('----------')) break;
    const [k, v] = splitProp(line);
    if (k === 'Type' && !result.type) result.type = v;
    if (k === 'Physical Size') result.physicalSize = Number(v);
  }
  let block: Record<string, string> = {};
  const flush = () => {
    if (block.Path !== undefined) {
      if (block.Encrypted === '+') result.encrypted = true;
      const attrs = block.Attributes ?? '';
      const unixMode = attrs.trim().split(/\s+/).pop() ?? '';
      result.entries.push({
        path: block.Path,
        size: Number(block.Size || 0),
        isDir: block.Folder === '+' || attrs.startsWith('D') || unixMode.startsWith('d'),
        isLink: Boolean(block['Symbolic Link']) || unixMode.startsWith('l'),
      });
    }
    block = {};
  };
  for (i++; i < lines.length; i++) {
    const line = lines[i]!;
    if (line.trim() === '') flush();
    else {
      const [k, v] = splitProp(line);
      if (k) block[k] = v;
    }
  }
  flush();
  return result;
}

function splitProp(line: string): [string, string] {
  const idx = line.indexOf(' = ');
  if (idx < 0) return line.endsWith(' =') ? [line.slice(0, -2), ''] : ['', ''];
  return [line.slice(0, idx), line.slice(idx + 3)];
}

const IGNORED_LINK = /Dangerous (symbolic )?link path was ignored/i;

/**
 * Decides whether a non-zero 7-Zip exit is still usable. 7-Zip exits non-zero when it
 * refuses an unsafe symlink; that's the behaviour we want, so it becomes a warning.
 */
export function interpretExit(code: number, output: string[]): { ok: boolean; warnings: string[]; code?: ErrorCode } {
  const errors = output.filter((l) => /ERROR|Error:|error/i.test(l) && !/^Sub items Errors|^Archives with Errors/.test(l));
  const linkWarnings = errors.filter((l) => IGNORED_LINK.test(l));
  if (code === 0) return { ok: true, warnings: linkWarnings.map(skippedLinkWarning) };
  const real = errors.filter((l) => !IGNORED_LINK.test(l) && !/Headers Error/.test(l));
  if (linkWarnings.length > 0 && real.length === 0) {
    return { ok: true, warnings: linkWarnings.map(skippedLinkWarning) };
  }
  return { ok: false, warnings: [], code: classifyFailure(output) };
}

function skippedLinkWarning(line: string): string {
  const m = line.match(/ignored\s*:\s*(.+?)\s*:/);
  return `Skipped a link that pointed outside the archive${m ? `: ${m[1]}` : ''}.`;
}

export function classifyFailure(output: string[]): ErrorCode {
  const text = output.join('\n');
  if (/Wrong password|encrypted archive|password/i.test(text)) return 'ENCRYPTED';
  if (/Can not open the file as archive|Unsupported|Can't open as archive/i.test(text)) return 'UNSUPPORTED_FORMAT';
  if (/Data Error|CRC Failed|Unexpected end|Headers Error|is not archive/i.test(text)) return 'CORRUPT';
  if (/out of memory|Cannot allocate memory|ENOMEM/i.test(text)) return 'OUT_OF_MEMORY';
  return 'ENGINE_FAILED';
}
