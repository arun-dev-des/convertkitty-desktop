/** Archives, with 7-Zip: unpacked beside the place the result goes, cleaned, and packed again or kept as a folder. */
import { chmod, lstat, mkdir, readdir, rename, rm, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { extractArgs, getFormat, isUnsafeEntryPath, listArgs, packCommands, parseSlt, OUTPUT_RECIPES } from '@converter/shared';
import type { Item } from '../types.ts';
import { DISK_FULL, discard, needRoom, stem } from './places.ts';
import { Problem, type Task } from './tool.ts';
import { tools } from './tools.ts';

const LOCKED = 'This archive is locked with a password.';
const WRONG = 'That password doesn’t open this archive.';

function explain(tail: string[], password?: string): Problem {
  const text = tail.join('\n');
  if (/Wrong password|encrypted archive|password/i.test(text)) return new Problem(password ? WRONG : LOCKED, true);
  if (/No space left|disk full|There is not enough space/i.test(text)) return new Problem(DISK_FULL);
  if (/Can not open the file as archive|Can't open as archive|is not archive/i.test(text)) return new Problem('This file is damaged, or it isn’t the archive its name says.');
  if (/Data Error|CRC Failed|Unexpected end|Headers Error/i.test(text)) return new Problem('This archive is damaged: some of the files in it can’t be read.');
  if (/Unsupported Method/i.test(text)) return new Problem('This archive was packed in a way ConvertKitty can’t open yet.');
  return new Problem('This archive could not be converted.');
}

/** Runs 7-Zip, turning the percentages it prints into this step's share of the whole. */
async function seven(task: Task, args: string[], from: number, share: number, cwd?: string) {
  return task.run(tools.sevenzip, [args[0]!, '-bsp1', '-bb0', ...args.slice(1)], {
    cwd,
    line: (line) => {
      const at = /^\s*(\d{1,3})%/.exec(line);
      if (at) task.progress(from + (Math.min(100, Number(at[1])) / 100) * share);
    },
  });
}

async function unpack(task: Task, input: string, from: string, out: string, start: number, share: number, password?: string, extraRoom = 1): Promise<void> {
  if (from === 'ace') return unpackAce(task, input, out, password);
  const lines: string[] = [];
  const listed = await task.run(tools.sevenzip, listArgs(input, password, from), { line: (l) => lines.push(l) });
  // Blank lines part the entries in 7-Zip's listing, and the runner drops them: put one before every "Path =".
  const listing = parseSlt(lines.flatMap((l) => (l.startsWith('Path = ') ? ['', l] : [l])));
  if (listed.code > 1) throw explain(listed.tail, password);
  if (listing.encrypted && !password) throw new Problem(LOCKED, true);
  if (listing.entries.some((e) => isUnsafeEntryPath(e.path))) throw new Problem('This archive tries to write outside its own folder, so it was not opened. It may be harmful.');
  await needRoom(path.dirname(out), listing.entries.reduce((n, e) => n + (e.isDir ? 0 : e.size), 0) * extraRoom);
  await mkdir(out, { recursive: true });
  const { code, tail } = await seven(task, extractArgs(input, out, password, from), start, share);
  // 7-Zip also complains about links that point elsewhere, which it rightly refuses; those are left out below.
  const real = tail.filter((l) => /ERROR|Can not|Can't/i.test(l) && !/Dangerous (symbolic )?link path was ignored/i.test(l) && !/^(Sub items|Archives with) Errors/i.test(l));
  if (code > 1 && (real.length > 0 || !tail.some((l) => /Dangerous/i.test(l)))) throw explain(tail, password);
}

/** ACE, an archive of the nineties, with acefile: it keeps every file inside `out` whatever its name says. */
async function unpackAce(task: Task, input: string, out: string, password?: string): Promise<void> {
  await mkdir(out, { recursive: true });
  const { code, tail } = await task.run(tools.python, ['-m', 'acefile', '--extract', '-b', '-d', out, ...(password ? ['-p', password] : []), '--', input]);
  if (code !== 0) throw explain(tail, password);
}

/** Links and special files are left out: a link can point at anything on this computer, and packing would copy that. */
async function clean(root: string): Promise<{ files: number; left: number }> {
  let files = 0;
  let left = 0;
  const stack = [root];
  while (stack.length) {
    const dir = stack.pop()!;
    for (const name of await readdir(dir)) {
      const full = path.join(dir, name);
      const st = await lstat(full);
      if (st.isDirectory()) {
        await chmod(full, (st.mode & 0o777) | 0o700);
        stack.push(full);
      } else if (st.isFile()) {
        if ((st.mode & 0o600) !== 0o600) await chmod(full, (st.mode & 0o777) | 0o600);
        files++;
      } else {
        await unlink(full);
        left++;
      }
    }
  }
  return { files, left };
}

async function onlyTar(dir: string): Promise<string | null> {
  const names = await readdir(dir);
  if (names.length !== 1) return null;
  const full = path.join(dir, names[0]!);
  return (await stat(full)).isFile() ? full : null;
}

export async function convertArchive(task: Task, item: Item, to: string, part: string, password?: string): Promise<{ note?: string }> {
  const fmt = getFormat(item.from)!;
  const work = `${part}-work`;
  const recipe = OUTPUT_RECIPES[to];
  const unpackShare = to === 'folder' ? 100 : 35;
  try {
    await mkdir(work, { recursive: true });
    let tree = path.join(work, 'x');
    const nested = fmt.kind === 'compound';
    await unpack(task, item.path, item.from, tree, 0, nested ? unpackShare / 2 : unpackShare, password, to === 'folder' ? 1 : recipe?.compress ? 3 : 2);
    if (nested) {
      const tar = await onlyTar(tree);
      if (tar) {
        const inner = path.join(work, 'y');
        await unpack(task, tar, 'tar', inner, unpackShare / 2, unpackShare / 2);
        await rm(tree, { recursive: true, force: true });
        tree = inner;
      }
    }
    // A single packed file (notes.txt.gz) doesn't always say its own name.
    if (fmt.kind === 'stream') {
      const only = await onlyTar(tree);
      const name = stem(item.name, item.from);
      if (only && path.basename(only) !== name) await rename(only, path.join(tree, name));
    }
    const { files, left } = await clean(tree);
    if (files === 0) throw new Problem('There are no files in this archive.');
    const note = left ? `${left} ${left === 1 ? 'link was' : 'links were'} left out, for safety.` : undefined;
    if (to === 'folder') {
      await rename(tree, part);
      return { note };
    }

    const names = (await readdir(tree)).sort();
    // For a big ZIP or TAR.GZ a lighter setting takes half the time for a file half a percent larger (measured on 600 MB).
    const quick = item.size > 256 * 1024 * 1024 && (to === 'zip' || to === 'tar.gz');
    const steps = packCommands(to, part, names, path.join(work, `${stem(item.name, item.from)}.tar`), item.size).map((args) => args.map((a) => (quick && a.startsWith('-mx=') ? '-mx=3' : a)));
    // More names than a command line can hold are read from a list.
    const long = names.join(' ').length > 100_000;
    const list = path.join(work, 'names.txt');
    if (long) await writeFile(list, names.join('\n'));
    for (const [i, args] of steps.entries()) {
      const at = args.indexOf('--');
      const useList = long && i === 0;
      const call = useList ? [...args.slice(0, at), '-scsUTF-8', `-i@${list}`, '--', args[at + 1]!] : args;
      const { code, tail } = await seven(task, call, unpackShare + (i * (100 - unpackShare)) / steps.length, (100 - unpackShare) / steps.length, tree);
      if (code !== 0) throw explain(tail);
    }
    return { note };
  } finally {
    await discard(work);
  }
}
