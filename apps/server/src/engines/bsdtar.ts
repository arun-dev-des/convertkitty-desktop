import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { CAPABILITIES, ConvertError, type ArchiveFormat, type EntryInfo } from '@converter/shared';
import { run, which } from '../exec.ts';
import type { Engine, EngineOptions } from './types.ts';

/** libarchive's bsdtar. Handles tar + compression filters in one pass, plus zip/7z/rar/iso/cab/cpio/lha. */
export class BsdtarEngine implements Engine {
  readonly id = 'bsdtar' as const;
  private bin: string | null = null;

  async detect(): Promise<string | null> {
    this.bin = await which('bsdtar');
    if (!this.bin) return null;
    try {
      const { stdout } = await promisify(execFile)(this.bin, ['--version'], { timeout: 5000 });
      return stdout.trim();
    } catch {
      this.bin = null;
      return null;
    }
  }

  canRead(fmt: ArchiveFormat): boolean {
    return !!this.bin && CAPABILITIES.engines.bsdtar.read.includes(fmt.id);
  }

  private passphrase(opts: EngineOptions) {
    return opts.password ? ['--passphrase', opts.password] : [];
  }

  async list(input: string, _fmt: ArchiveFormat, opts: EngineOptions): Promise<EntryInfo[]> {
    const { code, output } = await run(this.bin!, ['-tv', '--numeric-owner', ...this.passphrase(opts), '-f', input], {
      cwd: opts.jobDir,
      timeoutMs: opts.timeoutMs,
    });
    if (code !== 0) throw new ConvertError(classify(output));
    return output.map(parseListLine).filter((e): e is EntryInfo => !!e);
  }

  async extract(input: string, outDir: string, _fmt: ArchiveFormat, opts: EngineOptions): Promise<string[]> {
    // bsdtar already refuses ".." and absolute paths unless -P is given; we never pass -P.
    const args = [
      '-x',
      '--no-same-owner',
      '--no-same-permissions',
      '--no-xattrs',
      '--no-acls',
      '--no-fflags',
      ...this.passphrase(opts),
      '-f',
      input,
      '-C',
      outDir,
    ];
    const { code, output } = await run(this.bin!, args, {
      cwd: opts.jobDir,
      timeoutMs: opts.timeoutMs,
      watch: { dir: outDir, maxBytes: opts.maxBytes },
    });
    if (code !== 0) throw new ConvertError(classify(output));
    return [];
  }
}

// e.g. "-rw-r--r--  0 501    20          6 Oct 11 02:15 ./a.txt"
const LINE = /^([-dlbcpsh?][^\s]{9,}\S*)\s+\d+\s+\S+\s+\S+\s+(\d+)\s+\S+\s+\d+\s+[\d:]+\s(.*)$/;

export function parseListLine(line: string): EntryInfo | undefined {
  const m = LINE.exec(line);
  if (!m) return undefined;
  const [, mode, size, rawName] = m as unknown as [string, string, string, string];
  let name = rawName;
  if (mode.startsWith('l')) name = name.replace(/ -> .*$/, '');
  name = name.replace(/ link to .*$/, '');
  return { path: unescapeName(name), size: Number(size), isDir: mode.startsWith('d'), isLink: mode.startsWith('l') };
}

/** bsdtar prints non-printable bytes as "\ooo" octal escapes (and "\\" for a backslash) outside UTF-8 locales. */
export function unescapeName(name: string): string {
  if (!name.includes('\\')) return name;
  const bytes: number[] = [];
  for (let i = 0; i < name.length; i++) {
    const oct = name.slice(i + 1, i + 4);
    if (name[i] === '\\' && /^[0-7]{3}$/.test(oct)) {
      bytes.push(parseInt(oct, 8));
      i += 3;
    } else if (name[i] === '\\' && name[i + 1] === '\\') {
      bytes.push(0x5c);
      i += 1;
    } else {
      bytes.push(...Buffer.from(name[i]!, 'utf8'));
    }
  }
  return Buffer.from(bytes).toString('utf8');
}

function classify(output: string[]) {
  const text = output.join('\n');
  if (/passphrase|encrypt/i.test(text)) return 'ENCRYPTED' as const;
  if (/Unrecognized archive format|not supported/i.test(text)) return 'UNSUPPORTED_FORMAT' as const;
  if (/Truncated|Damaged|corrupt|Unexpected EOF|crc/i.test(text)) return 'CORRUPT' as const;
  return 'ENGINE_FAILED' as const;
}
