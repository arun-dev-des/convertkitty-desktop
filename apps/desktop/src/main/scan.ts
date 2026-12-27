/** Looks at what was dropped: files, and everything inside folders. */
import { open, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { identify } from '../catalog.ts';
import type { Item, ScanResult } from '../types.ts';

/** Folders the Finder shows as one file (an app, a photo library): nobody means their insides. */
const PACKAGE = /\.(app|photoslibrary|musiclibrary|tvlibrary|imovielibrary|fcpbundle|bundle|framework|plugin|kext|logicx|band|xcodeproj|xcworkspace|sparsebundle|rtfd|pages|numbers|key)$/i;
const SKIP_FOLDERS = new Set(['node_modules', '__MACOSX']);

/**
 * Endings that also belong to something else: .ts is TypeScript more often than video, .dat can be anything, .mod is also music and Go.
 * Only a file that starts like the video it should be is taken.
 */
const LOOK_INSIDE: Record<string, (head: Buffer) => boolean> = {
  ts: (b) => b[0] === 0x47 || b[4] === 0x47,
  mts: (b) => b[0] === 0x47 || b[4] === 0x47,
  mod: (b) => b.readUInt32BE(0) === 0x1ba,
  // A Video CD track: with the RIFF wrapper Windows shows, as raw sectors, or as plain MPEG.
  dat: (b) => b.toString('latin1', 0, 4) === 'RIFF' || b.readUInt32BE(0) === 0x1ba || b.readUInt32BE(0) === 0x00ffffff,
};

async function looksRight(file: string, from: string): Promise<boolean> {
  const check = LOOK_INSIDE[from];
  if (!check) return true;
  const fh = await open(file, 'r');
  try {
    const head = Buffer.alloc(16);
    await fh.read(head, 0, 16, 0);
    return check(head);
  } finally {
    await fh.close();
  }
}

let nextId = 1;

export async function scan(paths: string[], known: ReadonlySet<string> = new Set()): Promise<ScanResult> {
  const result: ScanResult = { items: [], skipped: {}, unreadable: 0 };
  const seen = new Set(known);

  const file = async (full: string, size: number, root: string | null) => {
    if (seen.has(full)) return;
    const name = path.basename(full);
    const found = identify(name);
    try {
      if (found && size > 0 && (await looksRight(full, found.from))) {
        seen.add(full);
        result.items.push({ id: nextId++, path: full, name, size, ...found, root });
        return;
      }
    } catch {
      result.unreadable++;
      return;
    }
    const ending = path.extname(name).toLowerCase() || 'no ending';
    result.skipped[ending] = (result.skipped[ending] ?? 0) + 1;
  };

  const folder = async (dir: string, root: string): Promise<void> => {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      result.unreadable++;
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP_FOLDERS.has(entry.name) && !PACKAGE.test(entry.name)) await folder(full, root);
      } else if (entry.isFile()) {
        try {
          await file(full, (await stat(full)).size, root);
        } catch {
          result.unreadable++;
        }
      }
    }
  };

  for (const given of paths) {
    const full = path.resolve(given);
    try {
      const st = await stat(full);
      if (st.isDirectory()) await folder(full, full);
      else if (st.isFile()) await file(full, st.size, null);
    } catch {
      result.unreadable++;
    }
  }
  return result;
}
