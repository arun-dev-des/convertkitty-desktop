import { readFile, writeFile } from 'node:fs/promises';
import { deflateSync } from 'node:zlib';
import type { DatabaseSync } from 'node:sqlite';

/**
 * The daily canary (2026-11-13). The checks that look at results (quality.ts, measure.ts, compare.ts) can stop working without anything
 * failing: from 8 to 13 November not one job in the log had their numbers, because a layer between the worker and the API dropped them
 * (ERR-0068), and nobody noticed for days. Once a day the status page's Worker uploads two tiny PDFs through the website's own upload
 * (POST /api/jobs, with a canary token instead of the human check):
 *   - "good": converted normally; its job-log row must carry the measured numbers (ink ratio, pages) and its measures.json must exist;
 *   - "blank": its result is replaced by a white picture on purpose (here, only for canary jobs); the blank-result check must refuse it.
 * The Worker reads both rows back (GET /api/admin/canary/:jobId) and reports (POST /api/admin/canary-report). The digest says
 * "Checks working: yes / NO" and is sent when they are not, or when no report came for 36 hours.
 * Canary jobs are written to canary_events, never to events, so the visitor numbers stay clean.
 */

/** A report older than this means the canary itself stopped: said in the digest like a failure. */
export const CANARY_STALE_MS = 36 * 60 * 60 * 1000;

export interface CanaryReport {
  at: number;
  ok: boolean;
  /** What did not work, in a line each. */
  problems: string[];
}

/** A PNG of the same size as `file`, all white (8-bit grey): what a broken converter that "succeeds" hands over. */
export async function blankOutPng(file: string): Promise<boolean> {
  const head = await readFile(file);
  if (head.length < 24 || head.readUInt32BE(0) !== 0x89504e47) return false;
  const width = Math.min(head.readUInt32BE(16), 4096);
  const height = Math.min(head.readUInt32BE(20), 4096);
  if (!width || !height) return false;
  const row = Buffer.alloc(width + 1, 0xff);
  row[0] = 0; // filter: none
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  await writeFile(file, pngOf(width, height, deflateSync(raw)));
  return true;
}

function pngOf(width: number, height: number, idat: Buffer): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.writeUInt8(8, 8); // bit depth
  ihdr.writeUInt8(0, 9); // greyscale
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body) >>> 0);
  return Buffer.concat([length, body, crc]);
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(b: Buffer): number {
  let c = 0xffffffff;
  for (const byte of b) c = CRC_TABLE[(c ^ byte) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Keeps the Worker's report (meta table of the analytics database). */
export function saveCanaryReport(db: DatabaseSync, report: CanaryReport): void {
  db.prepare("INSERT INTO meta (key, value) VALUES ('canary_last', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(JSON.stringify(report));
}

export function lastCanaryReport(db: DatabaseSync): CanaryReport | null {
  try {
    const row = db.prepare("SELECT value FROM meta WHERE key = 'canary_last'").get() as { value: string } | undefined;
    return row ? (JSON.parse(row.value) as CanaryReport) : null;
  } catch {
    return null;
  }
}

/**
 * What the digest says about the checks: a line, and whether it must be sent. Before the first report (the Worker not set up yet) it
 * says so without sending; after that a missing report is an alarm like a failed one.
 */
export function canaryLine(report: CanaryReport | null, now: number): { lines: string[]; alarm: boolean } {
  if (!report) return { lines: ['Checks working: not known yet (the daily canary has not reported; see docs/CANARY.md)'], alarm: false };
  const at = new Date(report.at).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
  if (now - report.at > CANARY_STALE_MS) return { lines: [`Checks working: NO REPORT since ${at} (the daily canary in the status Worker stopped)`], alarm: true };
  if (report.ok) return { lines: [`Checks working: yes (canary ${at})`], alarm: false };
  return { lines: [`Checks working: NO (canary ${at})`, ...report.problems.map((p) => `  - ${p}`)], alarm: true };
}

/** Checks the two canary rows (from canary_events) and the good job's measurements; returns what is wrong. Pure, for tests. */
export function judgeCanary(good: CanaryRow | null, blank: CanaryRow | null): string[] {
  const problems: string[] = [];
  if (!good) problems.push('the good canary job has no row in the job log');
  else {
    if (good.status !== 'ok') problems.push(`the good canary job did not convert: ${good.status} ${good.error_code ?? ''}`.trim());
    if (typeof good.ink_ratio !== 'number') problems.push('the good canary row has no ink ratio (measurements or the stats hand-over are broken)');
    else if (good.ink_ratio < 0.5 || good.ink_ratio > 2) problems.push(`the good canary's ink ratio is ${good.ink_ratio}, expected about 1`);
    if (good.pages_in !== 1) problems.push(`the good canary row says ${good.pages_in ?? 'no'} input pages, expected 1`);
    if (!good.measured) problems.push('the good canary job has no measures.json (Kept files review would be empty)');
  }
  if (!blank) problems.push('the blank canary job has no row in the job log');
  else if (blank.error_code !== 'EMPTY_RESULT') problems.push(`a blank result was not refused: the blank canary ended ${blank.status} ${blank.error_code ?? ''}`.trim());
  return problems;
}

export interface CanaryRow {
  status: string;
  error_code: string | null;
  quality: string | null;
  ink_ratio: number | null;
  colour_ratio: number | null;
  pages_in: number | null;
  pages_out: number | null;
  /** measures.json exists in the job folder. */
  measured: boolean;
}
