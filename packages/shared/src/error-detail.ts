import { ERROR_MESSAGES, type ErrorCode } from './types.ts';

/**
 * The short technical reason a conversion failed, for the anonymous statistics (docs/ANALYTICS.md): what the engine said, with
 * everything that could name a file or a person removed. It is kept only for failures the app has no word for of its own.
 */

/**
 * What a browser engine says when the connection dropped while it was being downloaded: a request that failed or was cut off, or a WebAssembly
 * file that arrived incomplete (the converter's own files are only ever damaged that way). Not the file's fault, and a server cannot help.
 */
export const NETWORK_FAILURE = /NetworkError|Failed to fetch|Load failed|network error|ERR_(?:INTERNET_DISCONNECTED|NETWORK_CHANGED|CONNECTION_\w+|TIMED_OUT)|CompileError: WebAssembly\.(?:instantiate|compile)\(\)|expected magic word/i;

/** The codes whose engine message is worth keeping: the others already say everything (a wrong password, a damaged file...). */
const DETAILED: ReadonlySet<ErrorCode> = new Set(['ENGINE_FAILED', 'OUT_OF_MEMORY']);

/** Our own words in front of an engine's message; they say nothing new. */
const OUR_PREFIX = /^(?:the (?:in-browser|picture|conversion) engine failed|the word file could not be made)\s*:\s*/i;

/** Whether a failure with this code may carry an engine message into the statistics (a lost connection, a wrong password... say it all already). */
export const keepsErrorDetail = (code: string | null | undefined): boolean => DETAILED.has(code as ErrorCode) || code === 'NETWORK';

export const MAX_ERROR_DETAIL = 120;

/**
 * Cleans an engine's message: the file's own name and its stem, quoted text, web addresses, paths, anything shaped like a file name
 * and anything that is not a plain letter, digit or separator are removed, and what is left is cut to MAX_ERROR_DETAIL. Source locations such as
 * `error/xcf.c/ReadXCFImage/1234` stay: they say where the engine gave up and name no file of the visitor's.
 * Returns null when nothing useful is left. Safe to run twice.
 */
export function scrubErrorDetail(text: unknown, fileNames: readonly string[] = []): string | null {
  if (typeof text !== 'string') return null;
  let t = text.replace(OUR_PREFIX, '');
  for (const name of fileNames) {
    const stem = name.replace(/\.[^.]*$/, '');
    for (const part of [name, stem]) {
      if (part.length >= 3) t = t.replace(new RegExp(part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), ' ');
    }
  }
  t = t
    .replace(/(\p{L})'(\p{L})/gu, '$1$2') // can't, doesn't: an apostrophe inside a word is no quote
    .replace(/`[^`']*'|'[^']*'|"[^"]*"|`[^`]*`/g, ' ')
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/\S*/gi, ' ')
    .replace(/(?:^|\s)(?:[a-z]:)?[\\/]\S*/gi, ' ')
    .replace(/\S*\\\S*/g, ' ')
    .replace(/[^\s/]+\.[a-z0-9]{2,5}\b/gi, ' ') // anything shaped like a file name (secret.xcf)
    .replace(/[^\p{L}\p{N} _.+:/@()=,-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (t.length < 3) return null;
  return t.slice(0, MAX_ERROR_DETAIL).trim();
}

/**
 * What the page sends with a failed browser conversion: the cleaned engine message, for the codes where it helps. `detail` is the
 * real error behind a failure the page could only call ENGINE_FAILED (an exception in a library, such as "TypeError: ... is not a
 * function" when the browser lacks a feature): it is preferred, because our own message says nothing about the cause.
 */
export function errorDetailOf(error: { code: ErrorCode; message: string; detail?: string } | null | undefined, fileNames: readonly string[] = []): string | undefined {
  if (!error || !DETAILED.has(error.code)) return undefined;
  if (error.detail) return scrubErrorDetail(error.detail, fileNames) ?? undefined;
  if (error.message === ERROR_MESSAGES[error.code]) return undefined;
  return scrubErrorDetail(error.message, fileNames) ?? undefined;
}

/** "TypeError: x.getOrInsertComputed is not a function": the kind and message of an unexpected exception, for errorDetailOf. */
export function describeUnexpected(err: unknown): string | undefined {
  if (err instanceof Error) return `${err.name}: ${err.message}`.slice(0, 300);
  if (typeof err === 'string') return err.slice(0, 300);
  return undefined;
}
