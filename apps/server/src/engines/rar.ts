import { ConvertError } from '@converter/shared';
import { run, which } from '../exec.ts';
import type { EngineOptions } from './types.ts';

/**
 * Writes RAR archives with RarLab's proprietary `rar` command-line program. Only used when the
 * binary is installed (and, outside the 40-day trial, licensed: https://www.rarlab.com). Never
 * reads archives; 7-Zip and libarchive do that.
 */
/**
 * rar reads and writes file names in the language setting of its environment. Containers have none, which turned names
 * like "ünï.txt" into garbage inside the archive, so it always runs with a UTF-8 one. (macOS has no C.UTF-8.)
 */
const UTF8_LOCALE = process.platform === 'darwin' ? 'en_US.UTF-8' : 'C.UTF-8';

export class RarEngine {
  private bin: string | null = null;

  /** `rar 7.23 (trial)` / `rar 7.23`, or null when not installed. */
  async detect(): Promise<string | null> {
    this.bin = process.env.RAR_PATH || (await which('rar'));
    if (!this.bin) return null;
    try {
      const { output } = await run(this.bin, [], { timeoutMs: 5000 });
      const banner = output.find((l) => /^RAR \d/.test(l));
      if (!banner) throw new Error('not RAR');
      const version = /^RAR (\S+)/.exec(banner)![1];
      return `rar ${version}${output.some((l) => /trial version/i.test(l)) ? ' (trial)' : ''}`;
    } catch {
      this.bin = null;
      return null;
    }
  }

  /**
   * Packs everything in srcDir. The mask '*' is matched by rar itself (not a shell) and, with -r,
   * takes dotfiles, empty folders and names containing wildcard characters; listing names
   * individually would make rar treat characters like * and ? in them as patterns.
   */
  async pack(srcDir: string, output: string, opts: EngineOptions, bytes?: number): Promise<void> {
    // The best setting and a solid archive (one stream for all files, which suits many small ones) up to 64 MB; the usual one beyond.
    const small = (bytes ?? 0) <= 64 * 1024 * 1024;
    const { code, output: lines } = await run(this.bin!, ['a', '-r', '-idq', '-y', '-ep1', '-ma5', ...(small ? ['-m5', '-s'] : []), '--', output, '*'], {
      cwd: srcDir,
      timeoutMs: opts.timeoutMs,
      env: { ...process.env, LC_ALL: UTF8_LOCALE, LANG: UTF8_LOCALE },
    });
    if (code === 0) return;
    const text = lines.join('\n');
    console.error(`rar failed (exit ${code}):\n${text}`);
    if (code === 10) throw new ConvertError('EMPTY_ARCHIVE');
    if (/licen[cs]e|trial|evaluation|expired|regist/i.test(text)) {
      throw new ConvertError('ENGINE_FAILED', 'The server could not create the RAR file. Its RAR license may have expired.');
    }
    throw new ConvertError('ENGINE_FAILED', 'The server could not create the RAR file.');
  }
}
