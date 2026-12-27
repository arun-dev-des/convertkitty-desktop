import { ConvertError } from './types.ts';

export interface Limits {
  maxEntries: number;
  maxTotalBytes: number;
  /** Uncompressed ÷ archive size; only enforced above ratioFloorBytes so tiny text files don't trip it. */
  maxRatio: number;
  ratioFloorBytes: number;
  maxDepth: number;
}

const MiB = 1024 * 1024;

export const SERVER_LIMITS: Limits = {
  maxEntries: 10_000,
  maxTotalBytes: 2048 * MiB,
  maxRatio: 100,
  ratioFloorBytes: 64 * MiB,
  maxDepth: 32,
};

/** The browser keeps input, extracted files and output in WASM memory at once, so it gets less room. */
export const CLIENT_LIMITS: Limits = { ...SERVER_LIMITS, maxTotalBytes: 768 * MiB };

export interface EntryInfo {
  path: string;
  size: number;
  isDir: boolean;
  isLink: boolean;
}

/** True for absolute paths, drive letters, NUL bytes, or any ".." segment. */
export function isUnsafeEntryPath(raw: string): boolean {
  if (raw.includes('\0')) return true;
  const p = raw.replace(/\\/g, '/');
  if (p.startsWith('/') || /^[a-zA-Z]:/.test(p)) return true;
  return p.split('/').some((seg) => seg === '..');
}

function depthOf(raw: string): number {
  return raw
    .replace(/\\/g, '/')
    .split('/')
    .filter((seg) => seg && seg !== '.').length;
}

/** Validates an archive listing before anything is extracted. Throws ConvertError on violation. */
export function checkEntries(entries: EntryInfo[], archiveBytes: number, limits: Limits): void {
  if (entries.length > limits.maxEntries) {
    throw new ConvertError('TOO_MANY_ENTRIES', `The archive has ${entries.length} entries (limit ${limits.maxEntries}).`);
  }
  let total = 0;
  for (const e of entries) {
    if (isUnsafeEntryPath(e.path)) {
      throw new ConvertError('UNSAFE_PATH', `Unsafe entry path: ${JSON.stringify(e.path)}`);
    }
    if (depthOf(e.path) > limits.maxDepth) throw new ConvertError('TOO_DEEP');
    total += e.isDir ? 0 : e.size;
  }
  if (total > limits.maxTotalBytes) {
    throw new ConvertError('TOO_LARGE', `The archive expands to ${formatBytes(total)} (limit ${formatBytes(limits.maxTotalBytes)}).`);
  }
  if (total > limits.ratioFloorBytes && archiveBytes > 0 && total / archiveBytes > limits.maxRatio) {
    throw new ConvertError('SUSPICIOUS_RATIO');
  }
}

/** Separator-aware containment check on POSIX-style paths (used for the WASM virtual file system). */
export function isInsidePosix(root: string, candidate: string): boolean {
  const r = root.replace(/\/+$/, '');
  return candidate === r || candidate.startsWith(r + '/');
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(v < 10 ? 1 : 0)} ${units[i]}`;
}
