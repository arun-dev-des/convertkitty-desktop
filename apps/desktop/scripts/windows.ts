/** What only the Windows set needs: MSYS2's packages (FontForge, DjVuLibre), and which libraries a Windows program loads. */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, copyFileSync, existsSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { zstdDecompressSync } from 'node:zlib';

const REPO = 'https://repo.msys2.org/mingw/ucrt64/';
const LOCK = path.join(import.meta.dirname, 'msys2.json');
interface Package { name: string; file: string; sha256: string; needs: string[]; provides: string[] }

const plain = (dependency: string) => dependency.replace(/[<>=].*$/, '');

/** Reads MSYS2's list of packages and writes down the ones needed, with their sums, so that the same files are used next time. */
async function resolve(wanted: string[], cache: string): Promise<Record<string, string>> {
  if (existsSync(LOCK)) return JSON.parse(readFileSync(LOCK, 'utf8')) as Record<string, string>;
  const res = await fetch(`${REPO}ucrt64.db.tar.zst`);
  if (!res.ok) throw new Error(`MSYS2's list: ${res.status}`);
  const list = path.join(cache, 'ucrt64.db.tar');
  writeFileSync(list, zstdDecompressSync(Buffer.from(await res.arrayBuffer())));
  const packages = execFileSync('tar', ['-xOf', list, '*/desc'], { encoding: 'utf8', maxBuffer: 1e9 }).split('%FILENAME%\n').slice(1).map((text): Package => {
    const field = (name: string) => new RegExp(`%${name}%\\n([\\s\\S]*?)\\n\\n`).exec(text)?.[1]!.split('\n') ?? [];
    return { name: field('NAME')[0]!, file: text.split('\n')[0]!, sha256: field('SHA256SUM')[0]!, needs: field('DEPENDS').map(plain), provides: field('PROVIDES').map(plain) };
  });
  const by = new Map<string, Package>();
  for (const p of packages) for (const n of p.provides) by.set(n, p);
  for (const p of packages) by.set(p.name, p);
  const lock: Record<string, string> = {};
  const todo = wanted.map((n) => `mingw-w64-ucrt-x86_64-${n}`);
  while (todo.length) {
    const name = todo.pop()!;
    const p = by.get(name);
    if (!p) throw new Error(`MSYS2 has no ${name}`);
    if (lock[p.file]) continue;
    lock[p.file] = p.sha256;
    todo.push(...p.needs);
  }
  writeFileSync(LOCK, `${JSON.stringify(Object.fromEntries(Object.entries(lock).sort()), null, 2)}\n`);
  return lock;
}

/** Fetches the packages and unpacks them into one folder; returns it. */
export async function msys2(wanted: string[], cache: string): Promise<string> {
  const root = path.join(cache, 'root');
  mkdirSync(root, { recursive: true });
  const lock = Object.entries(await resolve(wanted, cache));
  const next = async (): Promise<void> => {
    const one = lock.pop();
    if (!one) return;
    const [file, sha256] = one;
    const at = path.join(cache, file.replace(/\.zst$/, ''));
    if (!existsSync(at)) {
      const res = await fetch(REPO + file);
      if (!res.ok) throw new Error(`${file}: ${res.status}`);
      const bytes = Buffer.from(await res.arrayBuffer());
      if (createHash('sha256').update(bytes).digest('hex') !== sha256) throw new Error(`${file} is not the file expected`);
      writeFileSync(at, zstdDecompressSync(bytes));
    }
    execFileSync('tar', ['-xf', at, '-C', root, '--exclude', '.*']);
    return next();
  };
  await Promise.all(Array.from({ length: 6 }, next));
  return path.join(root, 'ucrt64');
}

/** The libraries a Windows program names in its import tables, those it loads late included. */
export function imports(file: string): string[] {
  const fd = openSync(file, 'r');
  const read = (at: number, length: number) => {
    const b = Buffer.alloc(length);
    readSync(fd, b, 0, length, at);
    return b;
  };
  try {
    const dos = read(0, 64);
    if (dos.toString('latin1', 0, 2) !== 'MZ') return [];
    const pe = dos.readUInt32LE(60);
    const head = read(pe, 24);
    if (head.toString('latin1', 0, 2) !== 'PE') return [];
    const optional = read(pe + 24, head.readUInt16LE(20));
    const dirs = optional.readUInt16LE(0) === 0x20b ? 112 : 96;
    const sections = read(pe + 24 + optional.length, head.readUInt16LE(6) * 40);
    const offset = (rva: number) => {
      for (let i = 0; i < sections.length; i += 40) {
        const start = sections.readUInt32LE(i + 12);
        if (rva >= start && rva < start + Math.max(sections.readUInt32LE(i + 8), sections.readUInt32LE(i + 16))) return rva - start + sections.readUInt32LE(i + 20);
      }
      return -1;
    };
    const names: string[] = [];
    for (const [index, size, nameAt] of [[1, 20, 12], [13, 32, 4]] as const) {
      const rva = optional.length >= dirs + index * 8 + 8 ? optional.readUInt32LE(dirs + index * 8) : 0;
      if (!rva) continue;
      for (let at = offset(rva); at > 0; at += size) {
        const name = read(at, size).readUInt32LE(nameAt);
        if (!name) break;
        names.push(read(offset(name), 128).toString('latin1').split('\0')[0]!);
      }
    }
    return names;
  } finally {
    closeSync(fd);
  }
}

/** Copies programs and every library they need from one `bin` folder to another; what isn't there must be Windows' own. */
export function copyWithLibraries(from: string, names: string[], to: string): string[] {
  const here = new Map(readdirSync(from).map((n) => [n.toLowerCase(), n]));
  mkdirSync(to, { recursive: true });
  const done = new Set<string>();
  const windows = new Set<string>();
  const todo = [...names];
  while (todo.length) {
    const name = todo.pop()!.toLowerCase();
    if (done.has(name)) continue;
    const real = here.get(name);
    if (!real) {
      windows.add(name);
      continue;
    }
    done.add(name);
    copyFileSync(path.join(from, real), path.join(to, real));
    todo.push(...imports(path.join(from, real)));
  }
  return [...windows].sort();
}
