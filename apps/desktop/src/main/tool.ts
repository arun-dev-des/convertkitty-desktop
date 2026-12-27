/** Runs the programs that do the converting (ffmpeg, 7-Zip), so that they can be paused and stopped. */
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { offline } from './tools.ts';

/** Shown to the person as it is: what went wrong and, where there is something to do, what. */
export class Problem extends Error {
  readonly locked: boolean;
  constructor(message: string, locked = false) {
    super(message);
    this.locked = locked;
  }
}
export class Stopped extends Error {}
/** Counted in looks, one every 15 seconds, not by the clock: that also runs while the computer sleeps. */
const IDLE_LOOKS = 8;

const signal = (group: number, name: 'SIGSTOP' | 'SIGCONT' | 'SIGKILL') => {
  if (process.platform === 'win32') return;
  try {
    process.kill(-group, name);
  } catch {
    // it has just ended
  }
};

/** One conversion: what can be paused, stopped and told about progress. */
export class Task {
  private readonly children = new Set<ChildProcess>();
  private readonly groups = new Set<number>();
  private readonly onStop = new Set<() => void>();
  private paused = false;
  /** A program sat idle and was ended; whoever waits for it may try once more. */
  idled = false;
  private idle: NodeJS.Timeout | undefined;
  private readonly spent = new Map<number, { cpu: string; looks: number }>();
  stopped = false;
  private readonly report: (percent: number | null) => void;

  constructor(report: (percent: number | null) => void) {
    this.report = report;
  }
  progress(percent: number | null) {
    if (!this.stopped) this.report(percent);
  }
  check() {
    if (this.stopped) throw new Stopped();
  }
  /** Calls `fn` when the task is stopped; the result takes it back. */
  whenStopped(fn: () => void): () => void {
    this.onStop.add(fn);
    return () => this.onStop.delete(fn);
  }
  /** Programs another part of the app started for this task, each the head of a process group. */
  readonly outside = (pid: number, running: boolean) => {
    if (!running) {
      this.groups.delete(pid);
      this.spent.delete(pid);
      if (!this.groups.size) this.idle = void clearInterval(this.idle);
    } else {
      if (process.platform === 'darwin') this.idle ??= setInterval(() => this.watch(), 15_000);
      this.groups.add(pid);
      if (this.paused) signal(pid, 'SIGSTOP');
    }
  };
  /** Ends a program that has used no processor time for two minutes: it is waiting for something that won't come. */
  private watch() {
    execFile('/bin/ps', ['-axo', 'pgid=,time='], (err, out) => {
      if (err || this.paused) return void this.spent.clear();
      const now = new Map<number, string>();
      for (const line of out.split('\n')) {
        const [group, time] = line.trim().split(/\s+/);
        if (time && this.groups.has(Number(group))) now.set(Number(group), `${now.get(Number(group)) ?? ''} ${time}`);
      }
      for (const [group, cpu] of now) {
        const last = this.spent.get(group);
        if (last?.cpu !== cpu) this.spent.set(group, { cpu, looks: 0 });
        else if (++last.looks >= IDLE_LOOKS) {
          this.idled = true;
          signal(group, 'SIGKILL');
        }
      }
    });
  }
  pause(paused: boolean) {
    this.paused = paused;
    for (const pid of this.groups) signal(pid, paused ? 'SIGSTOP' : 'SIGCONT');
    if (process.platform !== 'win32') for (const child of this.children) child.kill(paused ? 'SIGSTOP' : 'SIGCONT');
  }
  stop() {
    this.stopped = true;
    for (const child of this.children) child.kill('SIGKILL');
    for (const fn of this.onStop) fn();
  }

  /** Runs a program to its end. Every line of what it prints goes to `line` (progress marks included); the last ones come back. */
  run(program: string, args: string[], opts: { cwd?: string; line?: (line: string, from: 'out' | 'err') => void } = {}): Promise<{ code: number; tail: string[] }> {
    this.check();
    return new Promise((resolve, reject) => {
      const child = spawn(offline ? offline[0]! : program, offline ? [...offline.slice(1), program, ...args] : args, { cwd: opts.cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      this.children.add(child);
      if (this.paused) this.pause(true);
      const tail: string[] = [];
      const reader = (from: 'out' | 'err') => {
        let rest = '';
        return (chunk: string) => {
          // 7-Zip redraws its progress with backspaces, others with carriage returns.
          const lines = (rest + chunk).split(/[\r\n\b]+/);
          rest = lines.pop() ?? '';
          for (const line of lines) {
            if (!line.trim()) continue;
            opts.line?.(line, from);
            tail.push(line);
          }
          if (tail.length > 400) tail.splice(0, tail.length - 200);
        };
      };
      child.stdout.setEncoding('utf8').on('data', reader('out'));
      child.stderr.setEncoding('utf8').on('data', reader('err'));
      child.on('error', (err) => {
        this.children.delete(child);
        reject(new Problem(`A part of ConvertKitty could not be started (${err.message}). Installing the app again should help.`));
      });
      child.on('close', (code) => {
        this.children.delete(child);
        if (this.stopped) reject(new Stopped());
        else resolve({ code: code ?? 1, tail });
      });
    });
  }
}
