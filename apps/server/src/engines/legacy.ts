import { CAPABILITIES, ConvertError, type ArchiveFormat, type EntryInfo, type ErrorCode } from '@converter/shared';
import { run, which } from '../exec.ts';
import type { Engine, EngineOptions } from './types.ts';

type ToolName = 'nomarch' | 'unalz' | 'acefile-unace';

/** Which dedicated extractor reads which format. */
const TOOL_FOR: Record<string, ToolName> = { arc: 'nomarch', alz: 'unalz', ace: 'acefile-unace' };

/**
 * Single-format extractors for old formats that 7-Zip and libarchive can't read, used when
 * `unar` isn't available (it's the broader choice where it is installed):
 *   ARC → nomarch, ALZ → unalz, ACE → acefile (pure-Python reader for ACE 1.0 and 2.0).
 */
export class LegacyEngine implements Engine {
  readonly id = 'legacy' as const;
  private bins = new Map<ToolName, string>();

  async detect(): Promise<string | null> {
    for (const name of new Set(Object.values(TOOL_FOR))) {
      const bin = await which(name);
      if (bin) this.bins.set(name, bin);
    }
    return this.bins.size ? [...this.bins.keys()].sort().join(', ') : null;
  }

  canRead(fmt: ArchiveFormat): boolean {
    const tool = TOOL_FOR[fmt.id];
    return !!tool && this.bins.has(tool) && CAPABILITIES.engines.legacy.read.includes(fmt.id);
  }

  async list(input: string, fmt: ArchiveFormat, opts: EngineOptions): Promise<EntryInfo[]> {
    const tool = TOOL_FOR[fmt.id]!;
    const args: Record<ToolName, string[]> = {
      nomarch: ['-l', '-v', input],
      unalz: ['-l', ...pw('-pwd', opts), input],
      'acefile-unace': ['--list', '-v', '-b', ...pw('-p', opts), '--', input],
    };
    const { code, output } = await run(this.bins.get(tool)!, args[tool], { cwd: opts.jobDir, timeoutMs: opts.timeoutMs });
    if (code !== 0) throw new ConvertError(classify(output));
    const entries = PARSE[tool](output);
    if (entries.length === 0) throw new ConvertError('EMPTY_ARCHIVE');
    return entries;
  }

  async extract(input: string, outDir: string, fmt: ArchiveFormat, opts: EngineOptions): Promise<string[]> {
    const tool = TOOL_FOR[fmt.id]!;
    // nomarch has no output-directory option and writes to the current directory.
    const cwd = tool === 'nomarch' ? outDir : opts.jobDir;
    const args: Record<ToolName, string[]> = {
      nomarch: ['-U', input], // -U keeps the original filename case
      unalz: ['-d', outDir, ...pw('-pwd', opts), input],
      'acefile-unace': ['--extract', '-b', '-d', outDir, ...pw('-p', opts), '--', input],
    };
    const { code, output } = await run(this.bins.get(tool)!, args[tool], {
      cwd,
      timeoutMs: opts.timeoutMs,
      watch: { dir: outDir, maxBytes: opts.maxBytes },
    });
    if (code !== 0) throw new ConvertError(classify(output));
    return [];
  }
}

const pw = (flag: string, opts: EngineOptions) => (opts.password ? [flag, opts.password] : []);

const bytes = (s: string | undefined) => Number(s ?? 0);

/** Each parser returns every entry; sizes may be upper bounds when a tool's columns are ambiguous. */
const PARSE: Record<ToolName, (lines: string[]) => EntryInfo[]> = {
  // "t.txt        \t2 (Stored)\t        2         2  2013-02-22 14:48  1597"
  nomarch: (lines) =>
    lines.flatMap((line) => {
      const m = /^(.+?)\s*\t(\d+) \([^)]*\)\s+(\d+)\s+(\d+)\s+\d{4}-\d\d-\d\d /.exec(line);
      if (!m) return [];
      // The column meaning isn't documented, so use the largest number as the size.
      const size = Math.max(bytes(m[2]), bytes(m[3]), bytes(m[4]));
      return [{ path: m[1]!, size, isDir: false, isLink: false }];
    }),
  // "A___            2            4 12/14/12 22:22:48  t/t.txt"
  unalz: (lines) =>
    lines.flatMap((line) => {
      const m = /^(\S{4})\s+(\d+)\s+\d+\s+\d+\/\d+\/\d+ \d+:\d+:\d+\s+(.+)$/.exec(line);
      return m ? [{ path: m[3]!, size: bytes(m[2]), isDir: m[1]!.includes('D'), isLink: false }] : [];
    }),
  // "03a f           2          2  100%  2012-08-04 13:46:52  t/t.txt"
  'acefile-unace': (lines) =>
    lines.flatMap((line) => {
      const m = /^\s*\S+\s+([a-z])\s+(\d+)\s+\d+\s+\d+%\s+\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\s+(.+)$/.exec(line);
      return m ? [{ path: m[3]!, size: bytes(m[2]), isDir: m[1] === 'd', isLink: false }] : [];
    }),
};

function classify(output: string[]): ErrorCode {
  const text = output.join('\n');
  if (/password|encrypt/i.test(text)) return 'ENCRYPTED';
  if (/not an? .*(archive|\.arc file)|bad (magic|first header)|unknown (format|archive)|not alz|invalid (archive|header)/i.test(text)) return 'UNSUPPORTED_FORMAT';
  if (/crc|corrupt|damaged|truncated|unexpected end|checksum|bad data/i.test(text)) return 'CORRUPT';
  return 'ENGINE_FAILED';
}
