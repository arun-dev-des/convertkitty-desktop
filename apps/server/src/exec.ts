import { AsyncLocalStorage } from 'node:async_hooks';
import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { lstat, readFile, readdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ConvertError, formatBytes } from '@converter/shared';

export interface RunOptions {
  cwd?: string;
  timeoutMs: number;
  env?: NodeJS.ProcessEnv;
  /** Kill the process if this directory grows past maxBytes (catches lying archive headers). */
  watch?: { dir: string; maxBytes: number };
  /** Write stdout to a file instead of capturing it, killing the process past maxBytes. */
  stdoutTo?: { file: string; maxBytes: number };
}

export interface RunResult {
  code: number;
  /** stdout + stderr lines, capped to the last MAX_LINES. */
  output: string[];
}

const MAX_LINES = 5000;
const WATCH_INTERVAL_MS = 400;
const USAGE_INTERVAL_MS = 100;
const MAX_RUNS = 12;
const TAIL_LINES = 15;
const TAIL_LINE_CHARS = 400;

/** One tool run of a conversion, kept so a failure can be explained: what ran, how it ended, and the end of what it printed. */
export interface ToolRun {
  /** The program's file name, without its folder or arguments. */
  tool: string;
  /** Exit code, or what stopped it: 'timeout', 'too-large', 'out-of-memory', 'cancelled', 'not-started'. */
  ended: number | 'timeout' | 'too-large' | 'out-of-memory' | 'cancelled' | 'not-started';
  ms: number;
  /** The last lines of stdout + stderr. They can contain names from inside the file, so they never go to logs or analytics. */
  tail: string[];
}

/** What the tools of one conversion used: CPU time over all cores, and the largest memory any one of them held at once. */
export interface Usage {
  cpuMs: number;
  peakBytes: number;
  /** At least one reading succeeded (false where /proc doesn't exist, e.g. macOS). */
  measured: boolean;
  /** The tools run so far, oldest first, the last MAX_RUNS of them. */
  runs: ToolRun[];
  /** Aborted when the conversion is no longer wanted (the visitor cancelled): the running tool is stopped at once. */
  signal?: AbortSignal;
  /** Told of every tool as it starts and ends (the desktop app pauses them). */
  onTool?: (pid: number, running: boolean) => void;
}

/** Set for every tool, whatever else its environment holds (the desktop app: where its programs keep their files, and what Windows needs). */
const toolEnv: NodeJS.ProcessEnv = {};
let toolEnvRead = false;
function withToolEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  if (!toolEnvRead) {
    toolEnvRead = true;
    if (process.env.CONVERTER_TOOL_ENV) Object.assign(toolEnv, JSON.parse(process.env.CONVERTER_TOOL_ENV));
    if (process.platform === 'win32') for (const key of ['SystemRoot', 'SystemDrive', 'TEMP', 'TMP', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'ProgramData', 'ComSpec', 'NUMBER_OF_PROCESSORS']) if (process.env[key]) toolEnv[key] = process.env[key];
  }
  return { ...env, ...toolEnv };
}

/** The desktop app starts every tool through a program that takes the network away from it. */
let wrap: string[] | undefined;
function wrapped(cmd: string, args: string[]): [string, string[]] {
  wrap ??= process.env.CONVERTER_WRAP ? (JSON.parse(process.env.CONVERTER_WRAP) as string[]) : [];
  return wrap.length ? [wrap[0]!, [...wrap.slice(1), cmd, ...args]] : [cmd, args];
}

const usageScope = new AsyncLocalStorage<Usage>();

/** A fresh tally for measureUsage(). */
export const newUsage = (signal?: AbortSignal): Usage => ({ cpuMs: 0, peakBytes: 0, measured: false, runs: [], ...(signal ? { signal } : {}) });

/**
 * Runs `fn`, adding to `usage` what every tool it starts (through run()) uses; read `usage` afterwards, whatever the outcome.
 * Conversions run side by side in one process, so each gets its own tally through AsyncLocalStorage instead of a parameter
 * passed through every engine.
 */
export function measureUsage<T>(usage: Usage, fn: () => Promise<T>): Promise<T> {
  return usageScope.run(usage, fn);
}

/**
 * One reading of a process from /proc: CPU time used so far by it and the helpers it has waited for (utime + stime + cutime +
 * cstime, in clock ticks of 10 ms, which is what Linux reports there on every common build), its peak resident memory and
 * what it holds now.
 */
async function readProc(pid: number): Promise<{ cpuMs: number; peakBytes: number; rssBytes: number } | null> {
  try {
    const [stat, status] = await Promise.all([readFile(`/proc/${pid}/stat`, 'utf8'), readFile(`/proc/${pid}/status`, 'utf8')]);
    // The command name (field 2) is in parentheses and may contain spaces: count fields from after its closing parenthesis.
    const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
    const ticks = [11, 12, 13, 14].reduce((sum, i) => sum + (Number(fields[i]) || 0), 0); // fields 14-17 of the full line
    const hwm = /VmHWM:\s+(\d+)\s*kB/.exec(status);
    const rss = /VmRSS:\s+(\d+)\s*kB/.exec(status);
    return { cpuMs: ticks * 10, peakBytes: hwm ? Number(hwm[1]) * 1024 : 0, rssBytes: rss ? Number(rss[1]) * 1024 : 0 };
  } catch {
    return null; // no /proc (not Linux), or the process has just ended
  }
}

// ---- the memory guard ----------------------------------------------------------------------------------------------------
// Several conversions share one worker, and the worker's container has a memory limit. A tool that keeps growing (a picture
// with dozens of huge layers, a PDF with tens of thousands of pages) would make the kernel kill the whole worker, failing
// every conversion in it. Instead, while tools run, the guard reads the container's memory; past MEMORY_GUARD_PERCENT of the
// limit (90 by default) it stops the tool holding the most, with a message that says why.

/** The tools running now, with the memory each held at its last reading. */
const running = new Map<number, { rss: number; stop: (err: ConvertError) => void }>();
let guard: NodeJS.Timeout | undefined;
const GUARD_INTERVAL_MS = 250;
export const OUT_OF_MEMORY_MESSAGE =
  'This file needs more memory to convert than the server has free, so the conversion was stopped. Try a smaller file, or one with fewer pages or layers.';

/** The container's memory in use by programs (not the file cache, which the kernel can drop) and its limit, from cgroup v2. */
async function containerMemory(): Promise<{ used: number; limit: number } | null> {
  try {
    const [max, stat] = await Promise.all([readFile('/sys/fs/cgroup/memory.max', 'utf8'), readFile('/sys/fs/cgroup/memory.stat', 'utf8')]);
    const anon = /^anon (\d+)$/m.exec(stat);
    const limit = max.trim() === 'max' ? os.totalmem() : Number(max);
    return anon && Number.isFinite(limit) && limit > 0 ? { used: Number(anon[1]), limit } : null;
  } catch {
    return null; // not Linux, or cgroup v1
  }
}

function guardShare(): number {
  const percent = Number(process.env.MEMORY_GUARD_PERCENT ?? 90);
  return Number.isFinite(percent) ? Math.min(0.99, Math.max(0.5, percent / 100)) : 0.9;
}

/** One look at the container's memory: past the share, the running tool holding the most is stopped. Exported for tests. */
export function guardMemory(memory: { used: number; limit: number } | null): void {
  if (!memory || memory.used < memory.limit * guardShare()) return;
  let biggest: { rss: number; stop: (err: ConvertError) => void } | undefined;
  for (const tool of running.values()) if (!biggest || tool.rss > biggest.rss) biggest = tool;
  biggest?.stop(new ConvertError('OUT_OF_MEMORY', OUT_OF_MEMORY_MESSAGE));
}

function watchMemory(): void {
  if (guard || process.platform !== 'linux') return;
  let busy = false;
  guard = setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      if (running.size === 0) {
        clearInterval(guard);
        guard = undefined;
        return;
      }
      guardMemory(await containerMemory());
    } finally {
      busy = false;
    }
  }, GUARD_INTERVAL_MS);
  guard.unref();
}

/**
 * Runs a binary without a shell. The child gets its own process group so a timeout
 * also kills helpers it spawned (e.g. bsdtar → lzop).
 */
export function run(cmd: string, args: string[], opts: RunOptions): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    // Inside measureUsage(): sample this tool while it runs, and stop it if the conversion is cancelled.
    const usage = usageScope.getStore();
    if (usage?.signal?.aborted) {
      reject(new ConvertError('CANCELLED'));
      return;
    }
    const child = spawn(...wrapped(cmd, args), {
      cwd: opts.cwd,
      env: withToolEnv(opts.env ?? process.env),
      stdio: ['ignore', 'pipe', 'pipe'],
      // On Windows a detached program gets a console window of its own; there the whole tree is ended with taskkill instead.
      detached: process.platform !== 'win32',
      windowsHide: true,
    });
    const output: string[] = [];
    let failure: ConvertError | undefined;
    let pending = '';

    const collect = (chunk: Buffer) => {
      const text = pending + chunk.toString('utf8');
      const lines = text.split(/\r?\n/);
      pending = lines.pop() ?? '';
      output.push(...lines);
      if (output.length > MAX_LINES) output.splice(0, output.length - MAX_LINES);
    };

    const kill = (err: ConvertError) => {
      failure ??= err;
      try {
        if (process.platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore', windowsHide: true }).on('error', () => child.kill('SIGKILL'));
        else process.kill(-child.pid!, 'SIGKILL');
      } catch {
        child.kill('SIGKILL');
      }
    };

    let sinkDone: Promise<void> = Promise.resolve();
    if (opts.stdoutTo) {
      const { file, maxBytes } = opts.stdoutTo;
      const sink = createWriteStream(file);
      sinkDone = new Promise((done) => sink.on('close', () => done()));
      let written = 0;
      child.stdout.on('data', (chunk: Buffer) => {
        written += chunk.length;
        if (written > maxBytes) kill(tooMuch(maxBytes));
      });
      child.stdout.pipe(sink);
    } else {
      child.stdout.on('data', collect);
    }
    child.stderr.on('data', collect);

    const timer = setTimeout(() => kill(new ConvertError('TIMEOUT')), opts.timeoutMs);
    const onAbort = () => kill(new ConvertError('CANCELLED'));
    usage?.signal?.addEventListener('abort', onAbort, { once: true });
    const tracked = child.pid ? { rss: 0, stop: kill } : undefined;
    if (tracked) {
      running.set(child.pid!, tracked);
      usage?.onTool?.(child.pid!, true);
      watchMemory();
    }
    const untrack = () => {
      usage?.signal?.removeEventListener('abort', onAbort);
      if (child.pid) {
        running.delete(child.pid);
        usage?.onTool?.(child.pid, false);
      }
    };
    // The last reading before the tool exits is what it used (to ~100 ms).
    const started = Date.now();
    const record = (ended: ToolRun['ended']) => {
      if (!usage) return;
      const tail = output.slice(-TAIL_LINES).map((l) => (l.length > TAIL_LINE_CHARS ? `${l.slice(0, TAIL_LINE_CHARS)}…` : l));
      // The picture runner is a node script: name the script, not node.
      const tool = cmd === process.execPath && args[0] ? `node ${path.basename(args[0])}` : path.basename(cmd);
      usage.runs.push({ tool, ended, ms: Date.now() - started, tail });
      if (usage.runs.length > MAX_RUNS) usage.runs.splice(0, usage.runs.length - MAX_RUNS);
    };
    let last: { cpuMs: number; peakBytes: number } | null = null;
    let sampler: NodeJS.Timeout | undefined;
    if (usage && child.pid && process.platform === 'linux') {
      const pid = child.pid;
      const sample = async () => {
        const r = await readProc(pid);
        if (r) last = { cpuMs: Math.max(last?.cpuMs ?? 0, r.cpuMs), peakBytes: Math.max(last?.peakBytes ?? 0, r.peakBytes) };
        if (r && tracked) tracked.rss = r.rssBytes;
      };
      void sample();
      sampler = setInterval(() => void sample(), USAGE_INTERVAL_MS);
    }
    const settleUsage = () => {
      clearInterval(sampler);
      if (usage && last) {
        usage.cpuMs += last.cpuMs;
        usage.peakBytes = Math.max(usage.peakBytes, last.peakBytes);
        usage.measured = true;
      }
    };
    let watcher: NodeJS.Timeout | undefined;
    if (opts.watch) {
      const { dir, maxBytes } = opts.watch;
      let busy = false;
      watcher = setInterval(async () => {
        if (busy) return;
        busy = true;
        if ((await dirSize(dir, maxBytes)) > maxBytes) kill(tooMuch(maxBytes));
        busy = false;
      }, WATCH_INTERVAL_MS);
    }

    child.on('error', (err) => {
      clearTimeout(timer);
      clearInterval(watcher);
      untrack();
      settleUsage();
      record('not-started');
      reject(new ConvertError('ENGINE_FAILED', `Could not start ${cmd}: ${err.message}`));
    });
    child.on('close', async (code) => {
      clearTimeout(timer);
      clearInterval(watcher);
      untrack();
      settleUsage();
      if (pending) output.push(pending);
      const stoppedBy = { TIMEOUT: 'timeout', CANCELLED: 'cancelled', OUT_OF_MEMORY: 'out-of-memory' } as const;
      record(failure ? (stoppedBy[failure.code as keyof typeof stoppedBy] ?? 'too-large') : (code ?? 1));
      await sinkDone;
      if (failure) reject(failure);
      else resolve({ code: code ?? 1, output });
    });
  });
}

/** Total bytes under dir, stopping early once past `stopAfter`. */
export async function dirSize(dir: string, stopAfter = Infinity): Promise<number> {
  let total = 0;
  const stack = [dir];
  while (stack.length && total <= stopAfter) {
    const current = stack.pop()!;
    let names: string[];
    try {
      names = await readdir(current);
    } catch {
      continue;
    }
    for (const name of names) {
      const p = path.join(current, name);
      try {
        const st = await lstat(p);
        if (st.isDirectory()) stack.push(p);
        else total += st.size;
      } catch {
        // Entry vanished mid-walk; extraction is still running.
      }
    }
  }
  return total;
}

/**
 * Resolves a binary on PATH, then in ~/.local/bin (where no-sudo installs of 7zz etc. go on
 * machines without a package manager), returning its absolute path or null.
 */
export async function which(cmd: string): Promise<string | null> {
  const { access, constants } = await import('node:fs/promises');
  const dirs = [...(process.env.PATH ?? '').split(path.delimiter), path.join(os.homedir(), '.local', 'bin')];
  for (const dir of dirs) {
    if (!dir) continue;
    for (const name of process.platform === 'win32' ? [`${cmd}.exe`, `${cmd}.com`] : [cmd]) {
      const candidate = path.join(dir, name);
      try {
        await access(candidate, constants.X_OK);
        return candidate;
      } catch {
        // keep looking
      }
    }
  }
  return null;
}

/** Said when a tool writes more than its job may: what the job makes is the visitor's file, an archive's contents or a conversion's result. */
function tooMuch(maxBytes: number): ConvertError {
  return new ConvertError('TOO_LARGE', `The conversion would make more than ${formatBytes(maxBytes).replace('.0 ', ' ')} of data, the most one conversion may make here.`);
}
