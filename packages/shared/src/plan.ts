/**
 * The plan and the credits that pay for server conversions. One plan for everybody for now (guests, and later signed-in
 * free users); CloudConvert's Free plan is the benchmark: 10 credits a day, a credit is about a minute of processing.
 *
 * Conversions that run in the visitor's browser cost nothing and use no credits.
 */
export interface PlanLimits {
  name: string;
  /** Credits per day; they reset at midnight UTC. */
  dailyCredits: number;
  /** Seconds of server processing one credit buys. */
  secondsPerCredit: number;
  /** Largest file the server accepts. */
  maxFileBytes: number;
  /** Longest a single conversion may run on the server. */
  maxRunSeconds: number;
  /** Conversions one user may have running or waiting at once. */
  concurrentJobs: number;
}

export const FREE_PLAN: PlanLimits = {
  name: 'Free',
  // A fair-use limit, not a quota to count (owner, 2026-12-13): the site is marketed as free and the page shows credits only once they are all used.
  dailyCredits: 250,
  secondsPerCredit: 60,
  maxFileBytes: 1024 * 1024 * 1024,
  // Ten minutes, twice CloudConvert's five: a whole Video CD (74 minutes of MPEG-1) takes about six to become an MP4.
  maxRunSeconds: 10 * 60,
  concurrentJobs: 5,
};

export interface CreditsStatus {
  /** Credits per day. */
  limit: number;
  used: number;
  remaining: number;
  /** When the next daily reset happens (ISO 8601, midnight UTC). */
  resetsAt: string;
}

/** What `GET /api/credits` returns. */
export interface CreditsResponse {
  plan: PlanLimits;
  /** null when credits are switched off on this server. */
  credits: CreditsStatus | null;
  /** A signed, day-limited token carrying the visitor's anonymous analytics context, to send back with uploads and events. Null when analytics are off. */
  visitor: string | null;
  /** True when conversions that run in the visitor's browser use credits too (the page asks for a permit before starting one). */
  browserCredits: boolean;
}

/** `POST /api/browser/start`: permission to run one conversion in the browser. `permit` is null when credits are off. */
export interface BrowserPermitResponse {
  permit: string | null;
  credits: CreditsStatus | null;
}

/** `POST /api/browser/:permit/finish`: what the conversion cost. */
export interface BrowserFinishResponse {
  charged: number;
  credits: CreditsStatus | null;
}

/** Credits a conversion costs: one per started minute of processing, at least one. Only successful conversions are charged. */
export function creditsForSeconds(seconds: number, secondsPerCredit = FREE_PLAN.secondsPerCredit): number {
  return Math.max(1, Math.ceil(seconds / secondsPerCredit));
}

/** The UTC calendar day (YYYY-MM-DD) a moment falls in; credits are counted per such day. */
export function utcDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** The next midnight UTC after a moment, in ms. */
export function nextUtcMidnight(ms: number): number {
  const d = new Date(ms);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
}

/** "5 h 12 min", "42 min", "under a minute". */
export function formatDuration(ms: number): string {
  const minutes = Math.max(0, Math.ceil(ms / 60_000));
  if (minutes < 1) return 'under a minute';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h} h${m > 0 ? ` ${m} min` : ''}` : `${m} min`;
}
