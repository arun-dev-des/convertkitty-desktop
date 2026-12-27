import type { ArchiveFormat } from './formats.ts';
import type { ServerCapability } from './capabilities.ts';
import type { PlanLimits } from './plan.ts';

export type ErrorCode =
  | 'BAD_REQUEST'
  | 'UNSUPPORTED_FORMAT'
  | 'UNSUPPORTED_CONVERSION'
  | 'FORMAT_MISMATCH'
  | 'UPLOAD_TOO_LARGE'
  | 'UNSAFE_PATH'
  | 'TOO_MANY_ENTRIES'
  | 'TOO_LARGE'
  | 'SUSPICIOUS_RATIO'
  | 'TOO_DEEP'
  | 'ENCRYPTED'
  | 'CORRUPT'
  | 'EMPTY_ARCHIVE'
  | 'EMPTY_RESULT'
  | 'TIMEOUT'
  | 'OUT_OF_MEMORY'
  | 'ENGINE_FAILED'
  | 'NETWORK'
  | 'URL_BLOCKED'
  | 'DOWNLOAD_FAILED'
  | 'NO_INPUT'
  | 'CANCELLED'
  | 'SERVER_RESTARTED'
  | 'RATE_LIMITED'
  | 'QUOTA_EXCEEDED'
  | 'SERVER_BUSY'
  | 'CREDITS_EXHAUSTED'
  | 'CREDITS_TOO_FEW'
  | 'HUMAN_CHECK_FAILED'
  | 'NOT_FOUND'
  | 'EMPTY_FILE'
  | 'SITE_UPDATED';

/**
 * What the conversion pipeline learned about an archive, for analytics. Never contains file names or contents. It travels from
 * the worker to the API (so the API treats every number as untrusted) and is also attached to failures.
 */
export interface ConvertStats {
  /** Files and folders listed in the archive (0 when the reading engine cannot list). */
  entries: number;
  /** Bytes the archive declares it will expand to (0 when unknown). */
  unpackedBytes: number;
  /** Engines tried to read it, in order; the one that worked is last. */
  enginesTried: Array<{ id: string; ok: boolean; code?: string }>;
  /** Milliseconds spent reading/extracting, and building the output. */
  extractMs: number;
  packMs: number;
  /** Links dropped for safety. */
  linksRemoved: number;
  /** CPU time the conversion tools used (all cores added up), and the most memory one of them held at once. Only measured on the
   * server, and only on Linux; absent elsewhere. Sampled every 100 ms, so accurate to about that. */
  cpuMs?: number;
  peakMemBytes?: number;
  /** What the checks of the result found suspicious (quality.ts codes), when it was handed over anyway. */
  quality?: string[];
  /**
   * The result against the original, as numbers (server website conversions, measure.ts): how much ink and colour the result's
   * first pages keep of the original's, and the pages on each side. For noticing a pair whose results drift after a release.
   */
  ratios?: { ink?: number; colour?: number; pagesIn?: number; pagesOut?: number };
}

export class ConvertError extends Error {
  readonly code: ErrorCode;
  /** What was learned before it failed (set by the pipeline). */
  stats?: ConvertStats;

  constructor(code: ErrorCode, message: string = ERROR_MESSAGES[code]) {
    super(message);
    this.code = code;
    this.name = 'ConvertError';
  }
}

export const ERROR_MESSAGES: Record<ErrorCode, string> = {
  BAD_REQUEST: 'The request was missing a file or a target format.',
  UNSUPPORTED_FORMAT: 'This file type is not supported.',
  UNSUPPORTED_CONVERSION: 'This conversion is not available.',
  FORMAT_MISMATCH: "The file's contents don't match its extension.",
  UPLOAD_TOO_LARGE: 'The file is larger than the upload limit.',
  UNSAFE_PATH: 'The archive contains entries that would be written outside the extraction folder.',
  TOO_MANY_ENTRIES: 'The archive contains too many files.',
  TOO_LARGE: 'The conversion would make more data than allowed.',
  SUSPICIOUS_RATIO: 'The archive expands far more than a normal archive (possible zip bomb).',
  TOO_DEEP: 'The archive has folders nested too deeply.',
  ENCRYPTED: 'The archive is password-protected. Enter the correct password and try again.',
  CORRUPT: 'The archive is damaged or incomplete.',
  EMPTY_ARCHIVE: 'The archive contains no files.',
  EMPTY_RESULT: 'The result came out blank, although the file shows something. Nothing was charged; the problem has been recorded so it can be fixed.',
  TIMEOUT: 'The conversion took too long and was stopped.',
  OUT_OF_MEMORY: 'Not enough memory to convert this file here.',
  ENGINE_FAILED: 'The conversion engine failed to process this file.',
  NETWORK: 'The converter did not finish loading, usually because the internet connection dropped or was too slow. Check your connection and try again: nothing was wrong with your file.',
  URL_BLOCKED: 'This URL is not allowed (it points to a private or reserved address).',
  DOWNLOAD_FAILED: 'The file could not be downloaded from the given URL.',
  NO_INPUT: 'The task received no input files.',
  CANCELLED: 'The task was cancelled.',
  SERVER_RESTARTED: 'The server restarted while this task was running. Retry it.',
  RATE_LIMITED: 'Too many requests. Please wait a moment and try again.',
  QUOTA_EXCEEDED: 'The daily upload limit has been reached. Try again tomorrow.',
  SERVER_BUSY: 'The server is busy or low on disk space. Please try again in a few minutes.',
  CREDITS_EXHAUSTED: 'You have used all your free credits for today. They reset at midnight UTC.',
  CREDITS_TOO_FEW:
    'This conversion needs more processing time than your remaining credits allow. Try again after the reset, or use a smaller file.',
  HUMAN_CHECK_FAILED: "We couldn't verify that you are a person. Please try again.",
  NOT_FOUND: 'Job not found or already expired.',
  EMPTY_FILE:
    'This file is empty (0 bytes), so there is nothing to convert. If it is stored in iCloud, Google Drive or another cloud app, download it to your device first, then add it again.',
  SITE_UPDATED:
    'A new version of ConvertKitty came out while this page was open, and this page can no longer load its converter. Reload the page and convert again (download any finished files first): nothing was wrong with your file.',
};

export type JobState = 'queued' | 'running' | 'done' | 'error';

export interface JobDto {
  id: string;
  state: JobState;
  from: string;
  to: string;
  inputName: string;
  outputName: string;
  inputBytes: number;
  outputBytes?: number;
  engine?: string;
  /** Credits this conversion cost (set once it succeeded). */
  credits?: number;
  warnings: string[];
  error?: { code: ErrorCode; message: string };
  createdAt: number;
  finishedAt?: number;
}

export interface FormatsResponse {
  formats: readonly ArchiveFormat[];
  outputs: string[];
  server: ServerCapability;
  engines: Record<string, string | null>;
  maxUploadBytes: number;
  /** The plan every visitor is on: credits, file size, run time and parallel conversions on the server. */
  plan: PlanLimits;
  /** Cloudflare Turnstile site key when uploads need the human check, otherwise null. */
  turnstileSiteKey: string | null;
  /** True when conversions are counted anonymously (see docs/ANALYTICS.md); the page then reports browser conversions too. */
  analytics: boolean;
  /**
   * Hostname for large transfers (e.g. https://files.example.com), or null for the same origin. The website uploads
   * files to it and downloads results from it. Set when the main hostname sits behind a proxy that limits upload
   * size and large-file serving (Cloudflare: 100 MB uploads on Free/Pro, and large files through its CDN need paid services).
   */
  filesUrl: string | null;
  /** True when the privacy policy and terms are published (/privacy, /terms). */
  legal: boolean;
  /** The public status page (e.g. https://status.example.com), linked from the header and footer; null when there is none. */
  statusUrl: string | null;
  /**
   * Bytes per part when the server takes uploads in parts that carry on after a dropped connection (POST /api/uploads); null or
   * absent when it doesn't (an older server, or switched off), and files go up in one request.
   */
  uploadChunkBytes?: number | null;
  /** Pairs that failed for 2+ visitors in 30 days with no fix deployed yet: the page warns before the upload (pair health). */
  pairWarnings?: PairWarning[];
}

export interface PairWarning {
  from: string;
  to: string;
  /** Visitors' files tried in 30 days, and how many failed. */
  tries: number;
  failed: number;
}

/** What the in-browser engine learned about an archive (counts and timings only), for the anonymous analytics. */
export interface BrowserStats {
  entries: number;
  unpackedBytes: number;
  extractMs: number;
  packMs: number;
  /** What looked wrong in a result that was made anyway (quality.ts codes). */
  quality?: string[];
}

/** Messages the browser conversion worker sends back to the page. */
export type WorkerMessage =
  | { type: 'progress'; stage: 'loading' | 'scanning' | 'extracting' | 'packing' | 'converting'; percent: number }
  /** `outputName` and `engine` are set by the picture worker: its result may be a ZIP of pages, and it has two engines. */
  | { type: 'done'; output: ArrayBuffer; warnings: string[]; stats: BrowserStats; outputName?: string; engine?: string }
  /** `detail`: what the engine itself said (7-Zip's error lines), for the statistics' error_detail; the page cleans it of names. */
  | { type: 'error'; code: ErrorCode; message: string; detail?: string; stats?: BrowserStats };
