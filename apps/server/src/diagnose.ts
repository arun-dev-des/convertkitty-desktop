import { appendFile, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { ConvertError, categoryOf, type ErrorCode } from '@converter/shared';
import { run, which } from './exec.ts';
import { bareEnv } from './engines/image/tools.ts';

/**
 * Second opinions on a failed conversion (2026-11-13). Three error records ended "cannot diagnose" because the file was gone before
 * anyone looked (ERR-0004, 0013, 0019). Now, right after a real failure (not a correct refusal), the worker asks the other tools in
 * the image whether they can read the file, while it is still there, and appends their answers to failure.log, which the error
 * record shows. "MuPDF draws it, Poppler can't" or "ffprobe finds no video stream" is most of a diagnosis.
 * It runs after the visitor has their answer (never delaying it), one at a time, each probe briefly, in the job's own folder.
 * Only exit codes and the tools' last lines are kept, with the file's path and name replaced.
 */

/** Failures that say what is wrong already (correct refusals, the visitor's own limits): no second opinion needed. */
const SELF_EXPLAINED: ReadonlySet<ErrorCode> = new Set<ErrorCode>([
  'ENCRYPTED', 'UPLOAD_TOO_LARGE', 'TOO_LARGE', 'TOO_MANY_ENTRIES', 'SUSPICIOUS_RATIO', 'TOO_DEEP', 'UNSAFE_PATH', 'CANCELLED', 'EMPTY_FILE',
  'FORMAT_MISMATCH', 'CREDITS_EXHAUSTED', 'RATE_LIMITED', 'QUOTA_EXCEEDED', 'HUMAN_CHECK_FAILED', 'UNSUPPORTED_CONVERSION', 'BAD_REQUEST',
] as ErrorCode[]);

export const wantsSecondOpinion = (err: unknown) => !(err instanceof ConvertError && SELF_EXPLAINED.has(err.code));

const PROBE_MS = 20_000;

interface Probe {
  label: string;
  bin: string;
  args: (file: string, out: string) => string[];
}

const PDFISH = new Set(['pdf', 'ai']);
const POSTSCRIPT = new Set(['ps', 'eps', 'ai']);
const OFFICE = /^(doc|docx|docm|dot|dotx|odt|ott|rtf|wpd|wps|pages|hwp|xls|xlsx|xlsm|ods|csv|et|ppt|pptx|pps|ppsx|odp|key|odg|vsd|vsdx|pub)$/;
const FONTS = new Set(['ttf', 'otf', 'woff', 'woff2', 'eot', 'ttc']);

/** The probes that fit a format: the other readers in the image. */
export function probesFor(from: string): Probe[] {
  const out: Probe[] = [];
  const category = categoryOf(from);
  if (PDFISH.has(from)) {
    out.push({ label: 'Poppler (pdfinfo)', bin: 'pdfinfo', args: (f) => [f] });
    out.push({ label: 'MuPDF draws page 1', bin: 'mutool', args: (f, o) => ['draw', '-q', '-r', '10', '-o', path.join(o, 'p.png'), f, '1'] });
  }
  if (POSTSCRIPT.has(from)) out.push({ label: 'Ghostscript reads it', bin: 'gs', args: (f) => ['-q', '-dSAFER', '-dBATCH', '-dNOPAUSE', '-sDEVICE=nullpage', '-dLastPage=2', f] });
  if (OFFICE.test(from)) out.push({ label: 'LibreOffice to PDF', bin: 'soffice', args: (f, o) => [`-env:UserInstallation=file://${o}/lo`, '--headless', '--convert-to', 'pdf', '--outdir', o, f] });
  if (FONTS.has(from)) out.push({ label: 'fontconfig reads it', bin: 'fc-scan', args: (f) => ['--format', '%{family} %{style} %{fontformat}\n', f] });
  if (category === 'archive' || ['cbz', 'cbr', 'dmg', 'iso', 'img'].includes(from)) {
    out.push({ label: '7-Zip lists it', bin: '7zz', args: (f) => ['l', '-p', '-ba', f] });
    out.push({ label: 'bsdtar lists it', bin: 'bsdtar', args: (f) => ['-tf', f] });
    out.push({ label: 'unar lists it', bin: 'lsar', args: (f) => [f] });
  }
  // ffprobe reads video, sound and most pictures: it says which streams and codecs a file holds.
  if (category === 'image' || /^(mp4|mov|mkv|avi|webm|wmv|flv|m4v|3gp|mpg|mpeg|dat|vob|ts|mts|m2ts|mxf|ogv|swf|gif|mp3|wav|m4a|flac|ogg|aac|wma|opus)$/.test(from)) {
    out.push({ label: 'ffprobe streams', bin: 'ffprobe', args: (f) => ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,width,height', '-of', 'csv=p=0', f] });
  }
  return out;
}

/** Hides the file's path and name in a tool's output. */
export function scrub(line: string, file: string): string {
  const base = path.basename(file);
  return line.split(file).join('<file>').split(base).join('<file>').slice(0, 300);
}

let queue: Promise<void> = Promise.resolve();

/** Starts the second opinions for a failed job, after any already running; never throws, never awaited by the conversion. */
export function secondOpinionsLater(job: { jobDir: string; inputPath: string; from: string }, err: unknown): void {
  if (!wantsSecondOpinion(err)) return;
  queue = queue.then(() => secondOpinions(job).then(() => undefined, () => undefined));
}

/** Runs the probes and appends their answers to failure.log. Exported for tests and for waiting on it. */
export async function secondOpinions(job: { jobDir: string; inputPath: string; from: string }, failureLog = path.join(job.jobDir, 'failure.log')): Promise<string[]> {
  const work = path.join(job.jobDir, 'second-opinions');
  const lines: string[] = ['', 'Second opinions (other readers in the image, run after the failure):'];
  try {
    await mkdir(work, { recursive: true });
    for (const probe of probesFor(job.from)) {
      const bin = await which(probe.bin);
      if (!bin) continue;
      const started = Date.now();
      const { code, output } = await run(bin, probe.args(job.inputPath, work), { cwd: work, timeoutMs: PROBE_MS, env: bareEnv(work) }).catch((e: unknown) => ({ code: -1, output: [String((e as Error).message ?? e)] }));
      const verdict = code === 0 ? 'reads it' : `fails (exit ${code})`;
      lines.push(`  ${probe.label}: ${verdict}, ${Date.now() - started} ms`);
      for (const l of output.filter((x) => x.trim()).slice(-3)) lines.push(`    ${scrub(l, job.inputPath)}`);
    }
    if (lines.length === 2) lines.push('  (no other reader in the image for this format)');
    await appendFile(failureLog, `${lines.join('\n')}\n`);
  } finally {
    await rm(work, { recursive: true, force: true }).catch(() => undefined);
  }
  return lines;
}

/** Waits for second opinions already started (tests). */
export const secondOpinionsSettled = () => queue;
