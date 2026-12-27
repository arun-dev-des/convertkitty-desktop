import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { ConvertError } from '@converter/shared';
import { run, which } from '../../exec.ts';

/**
 * Develops camera RAW files with LibRaw's `dcraw_emu` (Debian's libraw-bin): the camera's white balance, sRGB colors, a 16-bit
 * TIFF as the result. ImageMagick (WebAssembly) has no RAW decoder of its own: it would read the small preview a camera
 * embeds, not the picture.
 */
export class LibRaw {
  private bin: string | null = null;

  async detect(): Promise<string | null> {
    this.bin = process.env.DCRAW_EMU_PATH || (await which('dcraw_emu'));
    if (!this.bin) return null;
    try {
      // With no file, dcraw_emu prints its usage: "dcraw_emu: almost complete dcraw emulator".
      const { output } = await run(this.bin, [], { timeoutMs: 5000 });
      if (!output.some((l) => /^dcraw_emu:/.test(l))) throw new Error('not dcraw_emu');
      return 'libraw (dcraw_emu)';
    } catch {
      this.bin = null;
      return null;
    }
  }

  /** Develops `input` and returns the TIFF it made, next to the input. */
  async develop(input: string, opts: { timeoutMs: number; maxBytes: number }): Promise<string> {
    const dir = path.dirname(input);
    const before = new Set(await readdir(dir));
    const { code, output } = await run(this.bin!, ['-w', '-o', '1', '-q', '3', '-T', path.basename(input)], {
      cwd: dir,
      timeoutMs: opts.timeoutMs,
      watch: { dir, maxBytes: opts.maxBytes },
      env: { PATH: process.env.PATH ?? '', HOME: dir, LANG: 'C.UTF-8' },
    });
    // dcraw_emu names the result after the input: photo.cr2 → photo.cr2.tiff
    const made = (await readdir(dir)).filter((n) => !before.has(n) && /\.tiff?$/i.test(n));
    if (code !== 0 || made.length === 0) {
      const text = output.join(' ');
      if (/unsupported|unknown|not supported|cannot decode|corrupt|data error|unexpected end/i.test(text) || code !== 0) {
        throw new ConvertError('CORRUPT', 'The RAW file could not be developed: it is damaged, or from a camera that is too new for this server.');
      }
      throw new ConvertError('ENGINE_FAILED');
    }
    return path.join(dir, made[0]!);
  }
}
