import { stat } from 'node:fs/promises';
import path from 'node:path';
import { ConvertError } from '@converter/shared';

/** Outputs that may honestly be empty: the text of a document that has none. */
const MAY_BE_EMPTY = new Set(['txt', 'csv', 'tsv', 'md']);

/**
 * Refuses a result with an empty file in it. A tool that crashes can leave its output file behind with nothing in it: Inkscape did, writing a
 * WMF of a drawing of 35,000 traced shapes, and the visitor was given a 0-byte file as a finished conversion (2026-11-17).
 */
export async function refuseEmptyResults(dir: string, names: string[], to: string): Promise<void> {
  if (MAY_BE_EMPTY.has(to)) return;
  for (const name of names) {
    const s = await stat(path.join(dir, name)).catch(() => null);
    if (s?.isFile() && s.size === 0) {
      throw new ConvertError('ENGINE_FAILED', `The conversion came out as an empty file, so it was stopped instead of giving you a broken ${to.toUpperCase()}. Nothing was charged.`);
    }
  }
}
