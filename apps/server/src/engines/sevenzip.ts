import { execFile } from 'node:child_process';
import os from 'node:os';
import { closeSync, openSync, readSync } from 'node:fs';
import { promisify } from 'node:util';
import {
  CAPABILITIES,
  ConvertError,
  extractArgs,
  interpretExit,
  isHeaderEncrypted7z,
  listArgs,
  packCommands,
  parseSlt,
  type ArchiveFormat,
} from '@converter/shared';
import { config } from '../config.ts';
import { run, which } from '../exec.ts';
import type { Engine, EngineOptions } from './types.ts';

/** "7-Zip 23.01 (x64)", "7-Zip (z) 26.04 (x64)", "7-Zip [64] 16.02": the first dotted number on the banner line. */
const VERSION_RE = /7-Zip[^\n]*?(\d+\.\d+)/;

/**
 * Whether `7zz i` lists the RAR format ("  ...flags...  Rar  rar r00 ..."). Debian's 7zip package is built without the non-free RAR code,
 * so the server's 7zz can't read RAR at all, although the browser's 7-Zip (whose results fill the shared capabilities) can (ERR-0053).
 */
export const listsRar = (info: string): boolean => /^ +\S+ +Rar +/m.test(info);

function readAt(file: string, offset: number, length: number): Uint8Array {
  const fd = openSync(file, 'r');
  try {
    const buf = Buffer.alloc(length);
    return buf.subarray(0, readSync(fd, buf, 0, length, offset));
  } finally {
    closeSync(fd);
  }
}

/**
 * 7-Zip engine. Uses a native `7zz` when installed (Docker image, `brew install sevenzip`),
 * otherwise the bundled WASM build in a child process. Also the only engine that packs output.
 */
export class SevenZipEngine implements Engine {
  readonly id = 'sevenzip' as const;
  private native: string | null = null;
  /** Whether this 7-Zip build reads RAR; when it doesn't, RAR is left to bsdtar and unar. */
  private rar = true;

  async detect(): Promise<string | null> {
    // Only the modern `7zz`; the old p7zip `7z` lacks switches and formats we rely on.
    this.native = process.env.FORCE_WASM_7Z ? null : await which('7zz');
    if (this.native) {
      try {
        const { stdout } = await promisify(execFile)(this.native, ['i'], { timeout: 5000 });
        const version = stdout.match(VERSION_RE)?.[1];
        this.rar = listsRar(stdout);
        return `native ${this.native}${version ? ` (${version})` : ''}`;
      } catch {
        this.native = null;
      }
    }
    // The bundled build reports its own version, so it is known (and shown in the API) either way.
    try {
      const { output } = await run(process.execPath, [config.wasmRunner, 'i'], {
        timeoutMs: 20_000,
        env: { ...process.env, SZ_ROOT: os.tmpdir() },
      });
      const version = output.join('\n').match(VERSION_RE)?.[1];
      return `wasm (7z-wasm${version ? ` ${version}` : ''})`;
    } catch {
      return 'wasm (7z-wasm)';
    }
  }

  canRead(fmt: ArchiveFormat): boolean {
    if (fmt.id === 'rar' && !this.rar) return false;
    return CAPABILITIES.engines.sevenzip.read.includes(fmt.id);
  }

  canWrite(to: string): boolean {
    return CAPABILITIES.engines.sevenzip.write.includes(to);
  }

  private exec(args: string[], opts: EngineOptions, cwd = opts.jobDir, watchDir?: string) {
    const runOpts = {
      cwd,
      timeoutMs: opts.timeoutMs,
      watch: watchDir ? { dir: watchDir, maxBytes: opts.maxBytes } : undefined,
    };
    if (this.native) return run(this.native, args, runOpts);
    return run(process.execPath, [config.wasmRunner, ...args], {
      ...runOpts,
      env: { ...process.env, SZ_ROOT: opts.jobDir, SZ_CWD: cwd },
    });
  }

  async list(input: string, fmt: ArchiveFormat, opts: EngineOptions) {
    const { code, output } = await this.exec(listArgs(input, opts.password, fmt.id), opts);
    const verdict = interpretExit(code, output);
    if (!verdict.ok) {
      // The WASM build can't report "Wrong password" for header-encrypted 7z, so check the bytes.
      if (verdict.code === 'ENGINE_FAILED' && isHeaderEncrypted7z((o, n) => readAt(input, o, n))) {
        throw new ConvertError('ENCRYPTED');
      }
      throw new ConvertError(verdict.code ?? 'ENGINE_FAILED');
    }
    const listing = parseSlt(output);
    if (listing.encrypted && !opts.password) throw new ConvertError('ENCRYPTED');
    return listing.entries;
  }

  async extract(input: string, outDir: string, fmt: ArchiveFormat, opts: EngineOptions) {
    const { code, output } = await this.exec(extractArgs(input, outDir, opts.password, fmt.id), opts, opts.jobDir, outDir);
    const verdict = interpretExit(code, output);
    if (!verdict.ok) throw new ConvertError(verdict.code ?? 'ENGINE_FAILED');
    return verdict.warnings;
  }

  /** Packs `names` (relative to srcDir) into output. */
  async pack(srcDir: string, names: string[], output: string, to: string, tmpTar: string, opts: EngineOptions, bytes?: number) {
    for (const args of packCommands(to, output, names, tmpTar, bytes)) {
      const { code, output: lines } = await this.exec(args, opts, srcDir);
      const verdict = interpretExit(code, lines);
      if (!verdict.ok) throw new ConvertError(verdict.code ?? 'ENGINE_FAILED');
    }
  }
}
