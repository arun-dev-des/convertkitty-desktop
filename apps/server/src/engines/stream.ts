import path from 'node:path';
import { ConvertError, streamInnerName, type ArchiveFormat } from '@converter/shared';
import { run, which } from '../exec.ts';
import type { Engine, EngineOptions } from './types.ts';

interface Tool {
  cmd: string;
  /** Arguments to decompress `input` to stdout. */
  args: (input: string) => string[];
}

const gzip: Tool = { cmd: 'gzip', args: (i) => ['-dc', '--', i] };
const bzip2: Tool = { cmd: 'bzip2', args: (i) => ['-dc', '--', i] };
const lzop: Tool = { cmd: 'lzop', args: (i) => ['-dc', '--', i] };

/** Decompressors per format, in preference order. rzip can't write to stdout, so it's special-cased. */
const TOOLS: Record<string, Tool[]> = {
  gz: [gzip],
  bz: [bzip2],
  bz2: [bzip2],
  xz: [{ cmd: 'xz', args: (i) => ['-dc', '--', i] }],
  lzma: [{ cmd: 'xz', args: (i) => ['--format=lzma', '-dc', '--', i] }],
  lz: [{ cmd: 'lzip', args: (i) => ['-dc', '--', i] }],
  lzo: [lzop],
  'tar.lzo': [lzop],
  tzo: [lzop],
  // gzip first: it decodes .Z data under any name, while BSD uncompress insists on a ".Z" suffix.
  z: [gzip, { cmd: 'uncompress', args: (i) => ['-c', '--', i] }],
  rz: [{ cmd: 'rzip', args: () => [] }],
};

/**
 * Single-stream decompressors (gzip, bzip2, xz, lzip, lzop, rzip, uncompress).
 * Can't list contents, so the output size is capped while it is written instead.
 */
export class StreamEngine implements Engine {
  readonly id = 'stream' as const;
  private available = new Map<string, string>();

  async detect(): Promise<string | null> {
    const names = new Set(Object.values(TOOLS).flatMap((tools) => tools.map((t) => t.cmd)));
    for (const name of names) {
      const bin = await which(name);
      if (bin) this.available.set(name, bin);
    }
    return this.available.size ? [...this.available.keys()].sort().join(', ') : null;
  }

  private toolFor(fmt: ArchiveFormat): Tool | undefined {
    return TOOLS[fmt.id]?.find((t) => this.available.has(t.cmd));
  }

  canRead(fmt: ArchiveFormat): boolean {
    return !!this.toolFor(fmt);
  }

  async extract(input: string, outDir: string, fmt: ArchiveFormat, opts: EngineOptions): Promise<string[]> {
    const tool = this.toolFor(fmt);
    if (!tool) throw new ConvertError('UNSUPPORTED_FORMAT');
    let inner = streamInnerName(path.basename(input), fmt.id);
    if (fmt.kind === 'compound') inner += '.tar';
    const outFile = path.join(outDir, inner);
    const bin = this.available.get(tool.cmd)!;

    const result =
      tool.cmd === 'rzip'
        ? await run(bin, ['-d', '-k', '-o', outFile, '--', input], {
            cwd: opts.jobDir,
            timeoutMs: opts.timeoutMs,
            watch: { dir: outDir, maxBytes: opts.maxBytes },
          })
        : await run(bin, tool.args(input), {
            cwd: opts.jobDir,
            timeoutMs: opts.timeoutMs,
            stdoutTo: { file: outFile, maxBytes: opts.maxBytes },
          });
    if (result.code !== 0) {
      const text = result.output.join('\n');
      throw new ConvertError(/not in .* format|unknown|magic/i.test(text) ? 'UNSUPPORTED_FORMAT' : 'CORRUPT');
    }
    return [];
  }
}
