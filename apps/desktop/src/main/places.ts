/** Where a result goes: its folder, a name that is free, and whether there is room. */
import { appendFileSync, constants, readFileSync, rmSync } from 'node:fs';
import { access, lstat, mkdir, readdir, rename, rm, statfs } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { extensionsOf, formatBytes, outputFormat } from '@converter/shared';
import type { Destination, Item } from '../types.ts';
import { Problem } from './tool.ts';

/** Half-made results carry this name, hidden, in the folder they will end up in: finishing is then only a rename. */
export const PART = '.convertkitty-part-';

export const extensionFor = (to: string) => (to === 'folder' ? '' : (outputFormat(to)?.extensions[0] ?? `.${to}`));

/** The file's name without the ending of its format: "trip.tar.gz" → "trip", "a.b.HEIC" → "a.b". */
export function stem(name: string, from: string): string {
  const lower = name.toLowerCase();
  const ending = extensionsOf(from).filter((e) => lower.endsWith(e) && lower.length > e.length).sort((a, b) => b.length - a.length)[0];
  return ending ? name.slice(0, -ending.length) : name;
}

/** The folder a result belongs in. A dropped folder keeps its shape inside a chosen one: Trip/day 1/a.heic → <chosen>/Trip/day 1/a.jpg. */
export function folderFor(item: Pick<Item, 'path' | 'root'>, destination: Destination): string {
  const own = path.dirname(item.path);
  if (destination.mode === 'beside') return own;
  return item.root ? path.join(destination.path, path.relative(path.dirname(item.root), own)) : destination.path;
}

const exists = (p: string) => lstat(p).then(() => true, () => false);

export async function canWrite(dir: string): Promise<boolean> {
  let at = dir;
  while (!(await exists(at)) && path.dirname(at) !== at) at = path.dirname(at);
  return access(at, constants.W_OK).then(() => true, () => false);
}

/** Names promised to conversions that are still running, so that two of them can't choose the same one. */
const promised = new Set<string>();

/** A name in `dir` that nothing has: "a.jpg", else "a (2).jpg"… */
export async function claimName(dir: string, base: string, extension: string): Promise<string> {
  for (let n = 1; ; n++) {
    const full = path.join(dir, `${base}${n === 1 ? '' : ` (${n})`}${extension}`);
    const key = full.toLowerCase(); // Mac disks don't tell A.jpg from a.jpg
    if (promised.has(key)) continue;
    promised.add(key);
    if (!(await exists(full))) return full;
    promised.delete(key);
  }
}
export const releaseName = (full: string) => void promised.delete(full.toLowerCase());

export async function prepareFolder(dir: string): Promise<void> {
  try {
    await mkdir(dir, { recursive: true });
    await access(dir, constants.W_OK);
  } catch {
    throw new Problem(`ConvertKitty can’t save into “${path.basename(dir) || dir}”. Choose another folder to save to, then try again.`);
  }
}

/** Gives the finished file its real name. If something took the name in the meantime, the next free one is used. */
export async function finish(part: string, full: string, claim: () => Promise<string>): Promise<string> {
  if (await exists(full)) full = await claim();
  await rename(part, full);
  return full;
}

/**
 * Half-made files are written down before they are begun, so that those of an app that was killed, or a Mac that lost power, are removed the
 * next time it starts. Only files that carry the app's own mark are ever removed.
 */
export class Unfinished {
  private readonly file: string;
  constructor(file: string) {
    this.file = file;
  }
  begin(part: string) {
    try {
      appendFileSync(this.file, `${JSON.stringify(part)}\n`);
    } catch {
      // no worse than a hidden file left behind
    }
  }
  /** Nothing is being made any more. */
  clear() {
    rmSync(this.file, { force: true });
  }
  async removeOld() {
    let lines: string[];
    try {
      lines = readFileSync(this.file, 'utf8').split('\n');
    } catch {
      return;
    }
    for (const line of lines) {
      try {
        const part = JSON.parse(line) as unknown;
        if (typeof part === 'string' && path.isAbsolute(part) && path.basename(part).startsWith(PART)) await Promise.all([discard(part), discard(`${part}-work`)]);
      } catch {
        // the last line of an app that was killed may be cut short
      }
    }
    this.clear();
  }
}

export const discard = (part: string) => rm(part, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);

export async function freeBytes(dir: string): Promise<number | null> {
  let at = dir;
  while (!(await exists(at)) && path.dirname(at) !== at) at = path.dirname(at);
  try {
    const fs = await statfs(at);
    return fs.bavail * fs.bsize;
  } catch {
    return null;
  }
}

export async function needRoom(dir: string, bytes: number): Promise<void> {
  const free = await freeBytes(dir);
  if (free !== null && free < bytes) throw new Problem(`Not enough room on the disk: this needs about ${formatBytes(bytes)} and ${formatBytes(free)} is free.`);
}
export const DISK_FULL = 'The disk filled up while this was being made. Free some room, or save to another disk, then try again.';

/** Work folders in the system's temporary folder, left by an app that was killed. Only one ConvertKitty runs at a time. */
export async function removeOldWork() {
  const tmp = os.tmpdir();
  for (const name of await readdir(tmp).catch(() => [])) if (/^convertkitty-\w{6}$/.test(name)) await rm(path.join(tmp, name), { recursive: true, force: true }).catch(() => undefined);
}
