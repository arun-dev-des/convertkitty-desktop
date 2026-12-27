/** Runs the batch: several files at once, one failure never touching the others. */
import { stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { canConvert, pictureInside } from '../catalog.ts';
import type { Destination, Item, JobUpdate } from '../types.ts';
import { convertArchive } from './archive.ts';
import { convertMedia } from './media.ts';
import { convertPicture, releasePictureThreads } from './picture.ts';
import { DISK_FULL, PART, canWrite, claimName, discard, extensionFor, finish, folderFor, prepareFolder, releaseName, stem, type Unfinished } from './places.ts';
import { Problem, Stopped, Task } from './tool.ts';

interface Job { item: Item; to: string; destination: Destination; password?: string }

const CORES = os.cpus().length;
/** What a file asks of the computer, in cores. Files start as long as there are cores left, so small ones run side by side and big ones don't fight. */
export function cost(kind: Item['kind'], cores = CORES): number {
  if (kind === 'video') return Math.max(1, Math.ceil(cores / 3));
  if (kind === 'archive') return Math.max(1, Math.ceil(cores / 2));
  if (kind === 'picture') return 2;
  // LibreOffice, Inkscape and calibre use one core and a good deal of memory: at most four at once.
  return kind === 'audio' ? 1 : Math.max(2, Math.ceil(cores / 4));
}

export class Queue {
  private readonly waiting: Job[] = [];
  private readonly running = new Map<number, { task: Task; cost: number; done: Promise<void> }>();
  private paused = false;
  /** Where files from a disc or another place that can't be written to go instead. */
  private readonly fallback: string;
  private readonly tell: (update: JobUpdate) => void;
  private readonly idle: () => void;

  private readonly unfinished?: Unfinished;

  constructor(opts: { fallback: string; unfinished?: Unfinished; tell: (update: JobUpdate) => void; idle: () => void }) {
    this.fallback = opts.fallback;
    this.unfinished = opts.unfinished;
    this.tell = opts.tell;
    this.idle = opts.idle;
  }

  get busy() {
    return this.running.size + this.waiting.length > 0;
  }

  add(jobs: Job[]) {
    for (const job of jobs) {
      this.waiting.push(job);
      this.tell({ id: job.item.id, state: 'waiting' });
    }
    this.fill();
  }

  pause(paused: boolean) {
    this.paused = paused;
    for (const { task } of this.running.values()) task.pause(paused);
    if (!paused) this.fill();
  }

  /** Stops everything and waits until the half-made files are gone. */
  async stop() {
    for (const job of this.waiting.splice(0)) this.tell({ id: job.item.id, state: 'stopped' });
    const going = [...this.running.values()];
    for (const { task } of going) task.stop();
    this.paused = false;
    await Promise.all(going.map((r) => r.done));
  }

  private fill() {
    if (this.paused) return;
    let used = [...this.running.values()].reduce((n, r) => n + r.cost, 0);
    while (this.waiting.length) {
      const next = cost(this.waiting[0]!.item.kind);
      if (this.running.size > 0 && used + next > CORES) break;
      const job = this.waiting.shift()!;
      used += next;
      const task = new Task((percent) => this.tell({ id: job.item.id, state: 'working', percent }));
      const done = this.one(job, task).finally(() => {
        this.running.delete(job.item.id);
        this.fill();
        if (!this.busy) {
          releasePictureThreads();
          this.unfinished?.clear();
          this.idle();
        }
      });
      this.running.set(job.item.id, { task, cost: next, done });
    }
  }

  private async one({ item, to, destination, password }: Job, task: Task): Promise<void> {
    const { id } = item;
    let part = '';
    let claimed = '';
    this.tell({ id, state: 'working', percent: null });
    try {
      if (!canConvert(item.kind, item.from, to)) throw new Problem('This conversion isn’t available for this file.');
      const size = await stat(item.path).then((s) => s.size, () => null);
      if (size === null) throw new Problem('The original is no longer there. It may have been moved or renamed.');

      let dir = folderFor(item, destination);
      const notes: string[] = [];
      // A Video CD or a camera card may not take new files: those results go to a folder of their own instead.
      if (destination.mode === 'beside' && !(await canWrite(dir))) {
        dir = folderFor(item, { mode: 'folder', path: this.fallback });
        notes.push(`Saved in “${path.basename(this.fallback)}” in Downloads, because the original’s folder can’t be written to.`);
      }
      await prepareFolder(dir);
      const base = stem(item.name, item.from);
      const extension = extensionFor(to);
      const claim = async (ext = extension) => {
        if (claimed) releaseName(claimed);
        return (claimed = await claimName(dir, base, ext));
      };
      part = path.join(dir, `${PART}${process.pid}-${id}${extension}`);
      task.check();
      this.unfinished?.begin(part);

      let note: string | undefined;
      let many = false;
      if (item.kind === 'picture' && pictureInside(item.from, to)) ({ note, many } = await convertPicture(task, item, to, part, extension));
      else if (item.kind === 'archive') ({ note } = await convertArchive(task, item, to, part, password));
      else if (item.kind !== 'video' && item.kind !== 'audio') ({ note, many } = await (await import('./studio.ts')).convertStudio(task, item, to, part));
      else ({ note } = await convertMedia(task, item, to, part, dir, CORES));
      task.check();
      if (note) notes.unshift(note);
      // Several pages come back as a folder of pictures, named after the original.
      const ext = many ? '' : extension;
      const output = await finish(part, await claim(ext), () => claim(ext));
      const outputBytes = await stat(output).then((s) => (s.isFile() ? s.size : undefined), () => undefined);
      this.tell({ id, state: 'done', percent: 100, output, outputBytes, note: notes.join(' ') || undefined });
    } catch (err) {
      if (err instanceof Stopped || task.stopped) this.tell({ id, state: 'stopped' });
      else if (err instanceof Problem) this.tell({ id, state: 'problem', problem: err.message, locked: err.locked });
      else {
        console.error(err);
        const code = (err as NodeJS.ErrnoException).code;
        this.tell({ id, state: 'problem', problem: code === 'ENOSPC' ? DISK_FULL : code === 'EACCES' || code === 'EPERM' ? 'macOS didn’t let ConvertKitty read or save here. Check System Settings, Privacy & Security, Files and Folders.' : 'This file could not be converted.' });
      }
    } finally {
      if (part) await discard(part);
      if (claimed) releaseName(claimed);
    }
  }
}

