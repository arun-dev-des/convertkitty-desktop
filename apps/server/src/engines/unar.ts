import { CAPABILITIES, ConvertError, type ArchiveFormat, type EntryInfo } from '@converter/shared';
import { run, which } from '../exec.ts';
import type { Engine, EngineOptions } from './types.ts';

/** The Unarchiver's CLI (unar + lsar). Covers legacy formats 7-Zip and libarchive don't: ACE, ALZ, ARC. */
export class UnarEngine implements Engine {
  readonly id = 'unar' as const;
  private unar: string | null = null;
  private lsar: string | null = null;

  async detect(): Promise<string | null> {
    this.unar = await which('unar');
    this.lsar = await which('lsar');
    if (!this.unar || !this.lsar) return null;
    return `unar ${this.unar}`;
  }

  canRead(fmt: ArchiveFormat): boolean {
    if (!this.unar) return false;
    // A second opinion on RAR after bsdtar (rar's engine order is sevenzip, bsdtar, unar): libarchive 3.6 fails on PPMd data that unar
    // reads (ERR-0053). It is not in the measured table because unar 1.10 can't read every RAR (a solid RAR5 fixture fails), and a
    // failure here only leaves bsdtar's diagnosis in place.
    return CAPABILITIES.engines.unar.read.includes(fmt.id) || fmt.id === 'rar';
  }

  async list(input: string, _fmt: ArchiveFormat, opts: EngineOptions): Promise<EntryInfo[]> {
    const args = ['-j', ...(opts.password ? ['-p', opts.password] : []), input];
    const { code, output } = await run(this.lsar!, args, { cwd: opts.jobDir, timeoutMs: opts.timeoutMs });
    if (code !== 0) throw new ConvertError(classify(output));
    let parsed: { lsarContents?: Array<Record<string, unknown>> };
    try {
      parsed = JSON.parse(output.join('\n'));
    } catch {
      throw new ConvertError('ENGINE_FAILED', 'Could not read the archive listing.');
    }
    return (parsed.lsarContents ?? []).map((e) => ({
      path: String(e.XADFileName ?? ''),
      size: Number(e.XADFileSize ?? 0),
      isDir: e.XADIsDirectory === true || e.XADIsDirectory === 1,
      isLink: e.XADIsLink === true || e.XADIsLink === 1,
    }));
  }

  async extract(input: string, outDir: string, _fmt: ArchiveFormat, opts: EngineOptions): Promise<string[]> {
    // -D: no wrapper folder, -f: overwrite, -q: quiet.
    const args = ['-q', '-f', '-D', '-o', outDir, ...(opts.password ? ['-p', opts.password] : []), input];
    const { code, output } = await run(this.unar!, args, {
      cwd: opts.jobDir,
      timeoutMs: opts.timeoutMs,
      watch: { dir: outDir, maxBytes: opts.maxBytes },
    });
    if (code !== 0) throw new ConvertError(classify(output));
    return [];
  }
}

function classify(output: string[]) {
  const text = output.join('\n');
  if (/password|encrypt/i.test(text)) return 'ENCRYPTED' as const;
  if (/Couldn't recognize|not a supported/i.test(text)) return 'UNSUPPORTED_FORMAT' as const;
  if (/corrupt|damaged|checksum|truncated/i.test(text)) return 'CORRUPT' as const;
  return 'ENGINE_FAILED' as const;
}
