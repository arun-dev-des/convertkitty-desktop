import { chmod, open, lstat, mkdir, readdir, rename, rm, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  ConvertError,
  MAGIC_BYTES_NEEDED,
  categoryOf,
  RAR_OUTPUT,
  SERVER_LIMITS,
  checkEntries,
  getFormat,
  isOutputFormat,
  magicProblem,
  outputName,
  sniffMagic,
  type ArchiveFormat,
  type EntryInfo,
  type ErrorCode,
  type Limits,
} from '@converter/shared';
import type { Engine, Engines } from './engines/index.ts';
import type { EngineOptions } from './engines/types.ts';
import { measureUsage, newUsage, type ToolRun } from './exec.ts';
import { removeTree } from './fsutil.ts';
import { convertDocument } from './document-pipeline.ts';
import { convertPicture } from './image-pipeline.ts';
import { parseImageSettings, type ConvertStats, type ImageSettings } from '@converter/shared';
import { checkResult } from './quality.ts';
import { measureJob, ratiosOf, writeMeasures } from './measure.ts';
import { compareSides, findingNotes } from './compare.ts';
import { compareWitness, measureWitness, resultFingerprint } from './witness.ts';
import { QUALITY_NOTES, type QualityCode } from '@converter/shared';
import { STRUCTURE_FILE, describeFile } from './incidents/file-structure.ts';
import { addEpsPreview } from './eps-preview.ts';
import { blankOutPng } from './canary.ts';
import { secondOpinionsLater } from './diagnose.ts';

export interface ConvertInput {
  /** Per-job directory; everything the job writes stays inside it. */
  jobDir: string;
  inputPath: string;
  inputName: string;
  from: string;
  to: string;
  password?: string;
  /** Picture and document conversions only: size, quality, pages and the like. Validated again where it is used. */
  settings?: ImageSettings;
  /** A canary job (canary.ts) whose result is whited out on purpose, so the blank-result check must refuse it. */
  canary?: 'blank';
  /** Give several results back as the folder they were made in, not as a ZIP (the desktop app). */
  asFolder?: boolean;
}

export interface ConvertResult {
  outputPath: string;
  outputName: string;
  engine: string;
  warnings: string[];
  /** What was learned about the archive (counts, engines tried, timings), for analytics. */
  stats: ConvertStats;
}

/**
 * Written into the job folder when a conversion fails: the tools that ran, how each ended and the end of what it printed. It
 * stays next to the kept upload for the retention time (see jobs.ts), so a failure can be explained and reproduced. Tool output
 * can contain names from inside the file, which is why it goes here and not into the logs.
 */
export const FAILURE_LOG = 'failure.log';

const failedRuns = new WeakMap<object, ToolRun[]>();

/**
 * For the worker's log: which tools a failed conversion ran and how each ended ("dcraw_emu exit 1 in 40 ms"). Only program
 * names, exit codes and times, nothing a tool printed.
 */
export function failureSummary(err: unknown): string | undefined {
  const runs = err && typeof err === 'object' ? failedRuns.get(err) : undefined;
  if (!runs?.length) return undefined;
  return runs.map((r) => `${r.tool} ${typeof r.ended === 'number' ? `exit ${r.ended}` : r.ended} in ${r.ms} ms`).join('; ');
}

async function writeFailureLog(job: ConvertInput, err: unknown, runs: ToolRun[]): Promise<void> {
  const lines = [
    `${new Date().toISOString()} ${job.from} -> ${job.to}`,
    err instanceof ConvertError ? `${err.code}: ${err.message}` : `unexpected: ${(err as Error)?.stack ?? String(err)}`,
  ];
  if (runs.length === 0) lines.push('', 'No tool was run.');
  for (const r of runs) {
    lines.push('', `$ ${r.tool}: ${typeof r.ended === 'number' ? `exit ${r.ended}` : r.ended}, ${r.ms} ms`, ...r.tail.map((l) => `  ${l}`));
  }
  await writeFile(path.join(job.jobDir, FAILURE_LOG), `${lines.join('\n')}\n`, { mode: 0o600 });
}

/** Errors another engine can't fix: retrying would only repeat the damage or waste time. */
const FATAL: ErrorCode[] = ['UNSAFE_PATH', 'TOO_MANY_ENTRIES', 'TOO_LARGE', 'SUSPICIOUS_RATIO', 'TOO_DEEP', 'TIMEOUT', 'ENCRYPTED', 'OUT_OF_MEMORY', 'CANCELLED'];

export async function convert(
  engines: Engines,
  job: ConvertInput,
  /** `measure`: write measures.json for the Kept files review (website jobs only, measure.ts). */
  options: { limits?: Limits; timeoutMs?: number; signal?: AbortSignal; measure?: boolean } = {},
): Promise<ConvertResult> {
  if (options.signal?.aborted) throw new ConvertError('CANCELLED');
  const stats: ConvertStats = { entries: 0, unpackedBytes: 0, enginesTried: [], extractMs: 0, packMs: 0, linksRemoved: 0 };
  const usage = newUsage(options.signal);
  // What the tools used, for capacity planning (memory-aware slots, worker sizing). Absent where it can't be measured.
  const addUsage = () => {
    if (!usage.measured) return;
    stats.cpuMs = usage.cpuMs;
    stats.peakMemBytes = usage.peakBytes;
  };
  try {
    const started = Date.now();
    const result = await measureUsage(usage, async () => {
      const made = await convertInto(engines, job, options, stats);
      // An EPS gets a preview picture, or most apps show it as a grey box (ERR-0062, eps-preview.ts).
      if (job.to === 'eps' && made.outputPath.toLowerCase().endsWith('.eps')) {
        await addEpsPreview(engines.image.ghostscript, made.outputPath, job.jobDir, (options.timeoutMs ?? 120_000) - (Date.now() - started));
      }
      // The canary's broken conversion: a white picture handed over as a success, as a broken reader would (canary.ts).
      if (job.canary === 'blank') await blankOutPng(made.outputPath).catch(() => false);
      return made;
    });
    // A result that says "success" can still be blank (quality.ts): certainly wrong is refused, suspicious is handed over with a note.
    const check = await checkResult(engines, job, result);
    if (check.refuse) throw new ConvertError(check.refuse);
    const quality = new Set<QualityCode>(check.quality);
    if (result.warnings.includes(QUALITY_NOTES['trace-blob'])) quality.add('trace-blob');
    const warnings = [...result.warnings, ...check.warnings];
    // The original and the result measured and compared (measure.ts, compare.ts): what the result lost is said with it and
    // recorded, and the numbers go to the dashboard's Kept files review. Never the contents.
    if (options.measure) {
      const measures = await measureJob(engines, job, result);
      const findings = compareSides(measures, { from: job.from, to: job.to, settings: parseImageSettings(job.settings), linksRemoved: stats.linksRemoved, outputName: result.outputName });
      // The file's own preview as a witness (witness.ts): it shows what the original looks like without the library that converted it.
      const work = path.join(job.jobDir, 'measure-work');
      const witness = await measureWitness(engines, job.inputPath, job.from, work);
      if (witness && measures.output?.sheets?.length) {
        const said = new Set(findings.map((f) => f.code));
        for (const f of compareWitness(witness, measures.output, await resultFingerprint(engines, result.outputPath, work), job.from)) {
          // Not twice: the comparison with the original already said the same.
          if ((f.code === 'witness-colour' && said.has('colour-lost')) || (f.code === 'witness-blank' && (said.has('blank-pages') || quality.has('blank')))) continue;
          findings.push(f);
        }
      }
      await rm(work, { recursive: true, force: true }).catch(() => undefined);
      stats.ratios = ratiosOf(measures);
      warnings.push(...findingNotes(findings));
      for (const f of findings) quality.add(f.code);
      await writeMeasures(job.jobDir, measures, { warnings, quality: [...quality], findings: findings.map(({ code, level, detail }) => ({ code, level, detail })), ...(witness ? { witness: { source: witness.source, ink: witness.ink, colour: witness.colour } } : {}) });
    }
    if (quality.size) stats.quality = [...quality];
    addUsage();
    return { ...result, warnings, stats };
  } catch (err) {
    // A failed conversion still tells us something: which engines were tried, how big the archive was, where the time went.
    addUsage();
    if (err instanceof ConvertError) err.stats = stats;
    if (err && typeof err === 'object') failedRuns.set(err, usage.runs);
    await writeFailureLog(job, err, usage.runs).catch(() => {}); // a full disk or a vanished folder mustn't hide the real error
    // The file's structure (no names, no content), for the error record: it outlives the upload (incidents/file-structure.ts).
    await describeFile(job.inputPath, job.from)
      .then((structure) => writeFile(path.join(job.jobDir, STRUCTURE_FILE), JSON.stringify(structure), { mode: 0o600 }))
      .catch(() => {});
    // What the other readers in the image make of the file, while it is here (diagnose.ts): after the visitor has the answer.
    if (options.measure) secondOpinionsLater(job, err);
    throw err;
  }
}

async function convertInto(
  engines: Engines,
  job: ConvertInput,
  { limits = SERVER_LIMITS, timeoutMs = 120_000 }: { limits?: Limits; timeoutMs?: number },
  stats: ConvertStats,
): Promise<Omit<ConvertResult, 'stats'>> {
  if (categoryOf(job.from) === 'image') return convertPicture(engines, job, { timeoutMs }, stats);
  if (categoryOf(job.from) === 'document') return convertDocument(engines, job, { timeoutMs }, stats);
  const fmt = getFormat(job.from);
  if (!fmt) throw new ConvertError('UNSUPPORTED_FORMAT');
  const writable = job.to === RAR_OUTPUT ? !!engines.rar : engines.sevenzip.canWrite(job.to);
  if (!isOutputFormat(job.to) || !writable) throw new ConvertError('UNSUPPORTED_CONVERSION');

  const deadline = Date.now() + timeoutMs;
  const { dir: extracted, engine, warnings, opts } = await unpackInto(engines, job, fmt, { limits, deadline }, stats);
  const names = (await readdir(extracted)).sort();

  const outName = outputName(job.inputName, fmt.id, job.to);
  const outDir = path.join(job.jobDir, 'out');
  const tmpDir = path.join(job.jobDir, 'tmp');
  await mkdir(outDir, { recursive: true });
  await mkdir(tmpDir, { recursive: true });
  const outputPath = path.join(outDir, outName);
  const tmpTar = path.join(tmpDir, outName.replace(/\.tar\.\w+$/, '') + '.tar');
  const packStarted = Date.now();
  if (job.to === RAR_OUTPUT) await engines.rar!.pack(extracted, outputPath, opts, stats.unpackedBytes);
  else await engines.sevenzip.pack(extracted, names, outputPath, job.to, tmpTar, opts, stats.unpackedBytes);
  stats.packMs = Date.now() - packStarted;

  return { outputPath, outputName: outName, engine, warnings };
}

/**
 * Unpacks an archive into `<jobDir>/x` (or `x2` for a tar inside a compressed layer) with every safety the converter has: the
 * format checked against its bytes, engines tried in turn, limits on entries, size and ratio, links and odd paths removed.
 * The comic book route reads its pages from here (document-pipeline.ts).
 */
export async function unpackArchive(
  engines: Engines,
  job: Pick<ConvertInput, 'jobDir' | 'inputPath' | 'from' | 'password'>,
  { limits = SERVER_LIMITS, timeoutMs }: { limits?: Limits; timeoutMs: number },
  stats: ConvertStats,
): Promise<{ dir: string; engine: string; warnings: string[] }> {
  const fmt = getFormat(job.from);
  if (!fmt) throw new ConvertError('UNSUPPORTED_FORMAT');
  const { dir, engine, warnings } = await unpackInto(engines, job, fmt, { limits, deadline: Date.now() + timeoutMs }, stats);
  return { dir, engine, warnings };
}

async function unpackInto(
  engines: Engines,
  job: Pick<ConvertInput, 'jobDir' | 'inputPath' | 'password'>,
  fmt: ArchiveFormat,
  { limits, deadline }: { limits: Limits; deadline: number },
  stats: ConvertStats,
): Promise<{ dir: string; engine: string; warnings: string[]; opts: EngineOptions }> {
  const problem = magicProblem(fmt, await readHead(job.inputPath));
  if (problem) throw new ConvertError('FORMAT_MISMATCH', problem);

  // One deadline for the whole conversion, not one per tool run: every engine step reads the time left when it starts,
  // so a conversion made of several steps (list, extract, unwrap a tar, pack) can't take several times the limit.
  const opts: EngineOptions = {
    jobDir: job.jobDir,
    password: job.password,
    get timeoutMs() {
      const left = deadline - Date.now();
      if (left <= 0) throw new ConvertError('TIMEOUT');
      return left;
    },
    maxBytes: limits.maxTotalBytes,
  };
  const inputBytes = (await stat(job.inputPath)).size;
  const warnings: string[] = [];

  let extracted = path.join(job.jobDir, 'x');
  const extractStarted = Date.now();
  const engine = await extractWithFallback(engines, fmt, job.inputPath, extracted, opts, limits, inputBytes, warnings, stats);

  // tar.gz, tgz, tar.7z… : engines that only strip the outer layer leave a single .tar behind.
  if (fmt.kind === 'compound') {
    const innerTar = await singleTarFile(extracted);
    if (innerTar) {
      const tar = getFormat('tar')!;
      const inner = path.join(job.jobDir, 'x2');
      const innerBytes = (await stat(innerTar)).size;
      await extractWithFallback(engines, tar, innerTar, inner, opts, limits, innerBytes, warnings, stats);
      await removeTree(extracted);
      extracted = inner;
    }
  }

  const tree = await sanitizeTree(extracted, limits, warnings);
  // What is really in the folder beats what the listing declared.
  stats.entries = tree.files;
  stats.unpackedBytes = tree.bytes;
  stats.linksRemoved += tree.removedLinks;
  stats.extractMs = Date.now() - extractStarted;
  return { dir: extracted, engine, warnings, opts };
}

async function extractWithFallback(
  engines: Engines,
  fmt: ArchiveFormat,
  input: string,
  outDir: string,
  opts: EngineOptions,
  limits: Limits,
  inputBytes: number,
  warnings: string[],
  stats: ConvertStats,
): Promise<string> {
  const readers = fmt.serverEngines
    .map((id) => engines.byId.get(id))
    .filter((e): e is Engine => !!e && e.canRead(fmt));
  if (readers.length === 0) {
    throw new ConvertError('UNSUPPORTED_FORMAT', `No installed engine on this server can read ${fmt.label}.`);
  }

  let lastError: unknown;
  for (const reader of readers) {
    await removeTree(outDir);
    await mkdir(outDir, { recursive: true });
    try {
      const entries = reader.list ? await reader.list(input, fmt, opts) : [];
      checkEntries(entries, inputBytes, limits);
      // The archive's own claim, so even a conversion that fails later says how big it was.
      stats.entries = entries.filter((e) => !e.isDir).length;
      stats.unpackedBytes = entries.reduce((n, e) => n + (e.isDir ? 0 : e.size), 0);
      warnings.push(...(await reader.extract(input, outDir, fmt, opts)));
      stats.linksRemoved += await removeLinkEntries(outDir, entries, warnings);
      // Some tools exit successfully without extracting anything from formats they only half support
      // (unar on certain ACE archives). That is a failure of this engine, so the next one gets its turn.
      if (!(await containsFile(outDir))) throw new ConvertError('EMPTY_ARCHIVE');
      stats.enginesTried.push({ id: reader.id, ok: true });
      return reader.id;
    } catch (err) {
      stats.enginesTried.push({ id: reader.id, ok: false, code: err instanceof ConvertError ? err.code : 'ENGINE_FAILED' });
      if (err instanceof ConvertError && FATAL.includes(err.code)) throw err;
      // Keep the most specific diagnosis: a later engine's generic failure shouldn't hide "CORRUPT".
      if (!(lastError instanceof ConvertError) || lastError.code === 'ENGINE_FAILED') lastError = err;
    }
  }
  throw lastError;
}

/**
 * Links are never carried over, but engines disagree on what they leave behind: bsdtar creates
 * real symlinks, native 7-Zip creates symlinks for safe targets and an empty stub file for
 * "dangerous" ones, WASM 7-Zip creates nothing. Removing whatever the listing marks as a link
 * gives the same output regardless of engine. (Entry paths were already validated by checkEntries.)
 */
async function removeLinkEntries(outDir: string, entries: EntryInfo[], warnings: string[]): Promise<number> {
  let removed = 0;
  for (const entry of entries) {
    if (!entry.isLink) continue;
    const target = path.join(outDir, entry.path);
    if (path.relative(outDir, target).startsWith('..')) continue;
    const st = await lstat(target).catch(() => undefined);
    if (!st || st.isDirectory()) continue;
    await unlink(target);
    removed++;
  }
  if (removed) warnings.push(`Removed ${removed} link${removed > 1 ? 's' : ''} (links are not copied for safety).`);
  return removed;
}

async function readHead(file: string): Promise<Uint8Array> {
  const fh = await open(file, 'r');
  try {
    const buf = Buffer.alloc(MAGIC_BYTES_NEEDED);
    const { bytesRead } = await fh.read(buf, 0, buf.length, 0);
    return buf.subarray(0, bytesRead);
  } finally {
    await fh.close();
  }
}

/** True when at least one regular file exists anywhere under dir (links and folders don't count). */
async function containsFile(dir: string): Promise<boolean> {
  const stack = [dir];
  while (stack.length) {
    const current = stack.pop()!;
    for (const name of await readdir(current)) {
      const st = await lstat(path.join(current, name));
      if (st.isFile()) return true;
      if (st.isDirectory()) stack.push(path.join(current, name));
    }
  }
  return false;
}

/** Returns the path of the only entry in dir if it's a regular file that is a tar archive. */
async function singleTarFile(dir: string): Promise<string | undefined> {
  const names = await readdir(dir);
  if (names.length !== 1) return undefined;
  const file = path.join(dir, names[0]!);
  const st = await lstat(file);
  if (!st.isFile()) return undefined;
  if (file.toLowerCase().endsWith('.tar')) return file;
  return sniffMagic(await readHead(file)) === 'tar' ? file : undefined;
}

/**
 * Walks the extracted tree without following links: removes symlinks and special files,
 * renames entries with control characters, and re-checks counts and sizes against the limits
 * (archive headers can lie about both).
 */
export async function sanitizeTree(root: string, limits: Limits, warnings: string[]): Promise<{ files: number; bytes: number; removedLinks: number }> {
  let files = 0;
  let entries = 0;
  let bytes = 0;
  let removedLinks = 0;
  const stack = [root];
  while (stack.length) {
    const dir = stack.pop()!;
    for (const name of await readdir(dir)) {
      let p = path.join(dir, name);
      if (/[\u0000-\u001f]/.test(name)) {
        const safe = path.join(dir, name.replace(/[\u0000-\u001f]/g, '_'));
        await rename(p, safe);
        warnings.push(`Renamed an entry with control characters to "${path.relative(root, safe)}".`);
        p = safe;
      }
      const st = await lstat(p);
      entries++;
      if (st.isSymbolicLink()) {
        await unlink(p);
        removedLinks++;
      } else if (st.isDirectory()) {
        // Archives may store read-only (0555) or unreadable folders; the packer and cleanup need access.
        await chmod(p, (st.mode & 0o777) | 0o700);
        stack.push(p);
      } else if (st.isFile()) {
        if ((st.mode & 0o600) !== 0o600) await chmod(p, (st.mode & 0o777) | 0o600);
        files++;
        bytes += st.size;
      } else {
        await rm(p, { force: true });
        warnings.push(`Removed special file "${path.relative(root, p)}".`);
      }
    }
  }
  if (removedLinks) warnings.push(`Removed ${removedLinks} symbolic link${removedLinks > 1 ? 's' : ''} (links are not copied for safety).`);
  if (entries > limits.maxEntries) throw new ConvertError('TOO_MANY_ENTRIES');
  if (bytes > limits.maxTotalBytes) throw new ConvertError('TOO_LARGE', 'The archive expands to more data than allowed.');
  if (files === 0) throw new ConvertError('EMPTY_ARCHIVE');
  return { files, bytes, removedLinks };
}
