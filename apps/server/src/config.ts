import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FREE_PLAN, type PlanLimits } from '@converter/shared';

const num = (name: string, fallback: number) => {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? v : fallback;
};

/** Like num(), but 0 is a valid value (it means "unlimited" for limits). */
const limit = (name: string, fallback: number) => {
  const v = process.env[name];
  const n = v === undefined || v === '' ? NaN : Number(v);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};

const here = path.dirname(fileURLToPath(import.meta.url));

const maxUploadBytes = num('MAX_UPLOAD_MB', 2048) * 1024 * 1024;
/** Longest a whole conversion may run. */
const jobTimeoutMs = num('JOB_TIMEOUT_S', FREE_PLAN.maxRunSeconds) * 1000;

/** The plan every visitor is on; its numbers come from the settings that already existed, plus the credit settings. */
const plan: PlanLimits = {
  ...FREE_PLAN,
  dailyCredits: limit('FREE_DAILY_CREDITS', FREE_PLAN.dailyCredits), // 0 switches credits off
  secondsPerCredit: num('SECONDS_PER_CREDIT', FREE_PLAN.secondsPerCredit),
  maxFileBytes: maxUploadBytes,
  maxRunSeconds: jobTimeoutMs / 1000,
  concurrentJobs: limit('FREE_CONCURRENT_JOBS', FREE_PLAN.concurrentJobs),
};

export const config = {
  port: num('PORT', 8787),
  host: process.env.HOST ?? '127.0.0.1',
  /** Each job gets <workDir>/<id>/{input,x,out}. Wiped on startup. */
  workDir: path.resolve(process.env.WORK_DIR ?? path.join(os.tmpdir(), 'archive-converter')),
  maxUploadBytes,
  jobTimeoutMs,
  plan,
  /** The address allowance for credits is this many times a guest's daily credits. */
  ipCreditFactor: num('FREE_IP_CREDIT_FACTOR', 5),
  /** Anonymous usage analytics (docs/ANALYTICS.md): on unless ANALYTICS=off. */
  analyticsEnabled: process.env.ANALYTICS !== 'off',
  /** Conversions that run in the visitor's own browser use credits too (BROWSER_CREDITS=off makes them free). Only matters while credits are on. */
  browserCredits: process.env.BROWSER_CREDITS !== 'off',
  /** Comma separated API key ids that are not counted (the status page's monitor key). */
  analyticsIgnoreKeys: (process.env.ANALYTICS_IGNORE_KEYS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
  analyticsFile: path.resolve(process.env.ANALYTICS_DB ?? path.join(process.env.DATA_DIR ?? path.resolve(here, '../../../data'), 'analytics.db')),
  /** The work board (docs/BOARD.md): the dashboard's Board tab and scripts/board.ts. */
  boardFile: path.resolve(process.env.BOARD_DB ?? path.join(process.env.DATA_DIR ?? path.resolve(here, '../../../data'), 'board.db')),
  /** Stored with every event so a change in behaviour can be traced to a release. */
  version: process.env.APP_VERSION || undefined,
  /** Cloudflare Turnstile (a CAPTCHA that is usually invisible): both keys switch the human check for website uploads on. */
  turnstileSiteKey: process.env.TURNSTILE_SITE_KEY || undefined,
  turnstileSecret: process.env.TURNSTILE_SECRET || undefined,
  /** Cookie Domain for the guest cookie, so it also reaches the files host (e.g. "example.com"). */
  cookieDomain: process.env.COOKIE_DOMAIN || undefined,
  /**
   * How long a website job's folder (the upload and the result) stays on the server, failed jobs included: 72 hours, so a
   * problem a visitor reports can still be reproduced. The privacy policy and the page text say the same number.
   */
  jobTtlMs: num('JOB_TTL_MIN', 72 * 60) * 60 * 1000,
  concurrency: num('CONCURRENCY', Math.max(1, Math.floor(os.cpus().length / 2))),
  /** "local" converts inside the API process; "spool" hands conversions to a separate worker (see spool.ts). */
  executor: (process.env.EXECUTOR ?? 'local') === 'spool' ? ('spool' as const) : ('local' as const),
  /** Directory shared with the worker. Default: inside the work directory. */
  spoolDir: path.resolve(process.env.SPOOL_DIR ?? path.join(process.env.WORK_DIR ?? path.join(os.tmpdir(), 'archive-converter'), 'spool')),
  /** Persistent data for the /v2 API: SQLite database and job files. */
  dataDir: path.resolve(process.env.DATA_DIR ?? path.resolve(here, '../../../data')),
  /** Public base URL used in upload/download links; derived from each request when unset. */
  publicUrl: process.env.PUBLIC_URL?.replace(/\/+$/, ''),
  /** How long /v2 jobs and their files are kept after they end. */
  apiJobTtlMs: num('API_JOB_TTL_HOURS', 24) * 60 * 60 * 1000,
  uploadUrlTtlMs: num('UPLOAD_URL_TTL_MIN', 60) * 60 * 1000,
  /** Which proxies may report a visitor's address (see trust.ts), e.g. "private,cloudflare". */
  trustProxy: process.env.TRUST_PROXY ?? '',
  /** Big files are uploaded in parts that carry on after a dropped connection (resumable.ts). "off" goes back to one request. */
  resumableUploads: process.env.RESUMABLE_UPLOADS !== 'off',
  /** Hostname for large uploads and downloads when the main one is behind a proxy that limits them. */
  filesUrl: process.env.FILES_URL?.replace(/\/+$/, '') || undefined,
  /** Origin of the self-hosted visit counter (Minilytics): allowed in the page's Content-Security-Policy. */
  statsUrl: process.env.STATS_URL?.replace(/\/+$/, '') || undefined,
  /** The site's id in that visit counter; the script tag is added to the pages only when both are set. */
  statsSiteId: process.env.STATS_SITE_ID || undefined,
  /** The public status page (apps/status), linked from the website's header and footer. Unset: no links. */
  statusUrl: /^https?:\/\/\S+$/.test(process.env.STATUS_URL ?? '') ? process.env.STATUS_URL!.replace(/\/+$/, '') : undefined,
  /** Origins (comma-separated) allowed to call /api from a browser, e.g. the website when uploads go to filesUrl. */
  webOrigins: (process.env.WEB_ORIGIN ?? '').split(',').map((s) => s.trim().replace(/\/+$/, '')).filter(Boolean),
  /** Per-IP limits for the endpoints without an API key. 0 = unlimited. */
  abuse: {
    createsPerWindow: limit('IP_JOBS_PER_10MIN', 30),
    readsPerMinute: limit('IP_READS_PER_MIN', 300),
    concurrentJobsPerIp: limit('IP_CONCURRENT_JOBS', 3),
    dailyBytesPerIp: limit('IP_DAILY_UPLOAD_MB', 10240) * 1024 * 1024,
    authFailuresPerMinute: limit('AUTH_FAILURES_PER_MIN', 20),
  },
  /** The desktop app demand test (desktop.ts, CK-100): Dodo Payments link and webhook secret, launch day, early-bird price and spots. */
  desktop: {
    paymentLink: /^https:\/\/\S+$/.test(process.env.DODO_PAYMENT_LINK ?? '') ? process.env.DODO_PAYMENT_LINK : undefined,
    webhookSecret: process.env.DODO_WEBHOOK_SECRET || undefined,
    launch: /^\d{4}-\d{2}-\d{2}$/.test(process.env.DESKTOP_LAUNCH ?? '') ? process.env.DESKTOP_LAUNCH! : '2026-12-13',
    price: num('DESKTOP_PRICE', 49),
    earlyLimit: num('DESKTOP_EARLY_LIMIT', 50),
    regularPrice: process.env.DESKTOP_REGULAR_PRICE ? num('DESKTOP_REGULAR_PRICE', 0) || undefined : undefined,
  },
  /** Donations (support.ts, CK-107): the Buy Me a Coffee page, and the monthly cost until the owner sets one in the dashboard. */
  support: {
    url: /^https:\/\/\S+$/.test(process.env.SUPPORT_URL ?? '') ? process.env.SUPPORT_URL!.replace(/\/+$/, '') : 'https://buymeacoffee.com/convertkitty',
    goal: num('SUPPORT_GOAL', 50),
  },
  /** Who runs the service; the legal pages (/privacy, /terms) are published only when name and email are set. */
  operatorName: process.env.OPERATOR_NAME || undefined,
  contactEmail: process.env.CONTACT_EMAIL || undefined,
  governingLaw: process.env.GOVERNING_LAW || undefined,
  /** Bearer token that unlocks /metrics. Unset = /metrics is disabled. */
  metricsToken: process.env.METRICS_TOKEN || undefined,
  /** Password for the analytics dashboard (/dashboard). Without it the dashboard and its data endpoint do not exist. */
  dashboardToken: process.env.DASHBOARD_TOKEN || undefined,
  /** Lets the status page's Worker fetch the daily error digest (docs/ERRORS.md) without the dashboard password. */
  errorsDigestToken: process.env.ERRORS_DIGEST_TOKEN || undefined,
  /** Lets the status Worker's daily canary upload without the human check (canary.ts). Unset: ERRORS_DIGEST_TOKEN, which the Worker already holds. */
  canaryToken: process.env.CANARY_TOKEN || process.env.ERRORS_DIGEST_TOKEN || undefined,
  logLevel: process.env.LOG_LEVEL ?? 'info',
  production: process.env.NODE_ENV === 'production',
  /** Tell search engines about changed pages through IndexNow (needs PUBLIC_URL). On in production unless INDEXNOW=off. */
  indexNow: process.env.INDEXNOW ? process.env.INDEXNOW !== 'off' : process.env.NODE_ENV === 'production',
  /** Refuse new uploads and jobs when less than this is free on the work or data disk. */
  minFreeDiskBytes: limit('MIN_FREE_DISK_MB', 1024) * 1024 * 1024,
  /** Longest a single request (a big upload, for instance) may take. Node's own default is 5 minutes. */
  requestTimeoutMs: num('REQUEST_TIMEOUT_MIN', 30) * 60 * 1000,
  /** Lets import/url and webhooks reach private addresses. Only for local testing. */
  allowPrivateUrls: process.env.ALLOW_PRIVATE_URLS === '1',
  /** Built web app, served when present (production / Docker). */
  webDist: path.resolve(here, '../../web/dist'),
  wasmRunner: path.resolve(here, '../bin/7zz-wasm.cjs'),
};
