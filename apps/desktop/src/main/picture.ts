/** Hands pictures to a few threads that stay ready between pictures. */
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import type { Item } from '../types.ts';
import type { PictureAnswer, PictureJob } from './picture-worker.ts';
import { DISK_FULL } from './places.ts';
import { Problem, Stopped, type Task } from './tool.ts';

/** ImageMagick never gives memory back, so a thread is replaced after this many bytes of pictures. */
const REPLACE_AFTER = 400 * 1024 * 1024;
interface Thread { worker: Worker; bytes: number }
const idle: Thread[] = [];

function take(): Thread {
  const thread = idle.pop();
  if (thread) return thread;
  const here = process.env.CONVERTKITTY_DIST ?? import.meta.dirname; // set by the tests, which run from src/
  return { worker: new Worker(path.join(here, 'picture-worker.js'), { workerData: { wasm: path.join(here, 'wasm') } }), bytes: 0 };
}
/** Lets the waiting threads go when there is nothing left to do. */
export function releasePictureThreads() {
  for (const thread of idle.splice(0)) void thread.worker.terminate();
}

const SAY: Record<string, string> = {
  FORMAT_MISMATCH: 'This isn’t the kind of picture its name says.',
  CORRUPT: 'This picture is damaged and can’t be read.',
  TOO_LARGE: 'This picture has more pixels than ConvertKitty can open (150 million).',
  OUT_OF_MEMORY: 'This picture needs more memory than one picture may use.',
  ENOSPC: DISK_FULL,
  ENOENT: 'The original is no longer there. It may have been moved or renamed.',
};

export async function convertPicture(task: Task, item: Item, to: string, part: string, extension: string): Promise<{ note?: string; many: boolean }> {
  task.check();
  const thread = take();
  const { worker } = thread;
  let giveBack = false;
  let forget = () => {};
  try {
    const answer = await new Promise<PictureAnswer>((resolve, reject) => {
      const cancel = task.whenStopped(() => reject(new Stopped()));
      const message = (m: { percent?: number; answer?: PictureAnswer }) => (m.answer ? resolve(m.answer) : task.progress(m.percent ?? null));
      const error = (err: Error) => resolve({ ok: false, code: /memory/i.test(err.message) ? 'OUT_OF_MEMORY' : 'ENGINE_FAILED', message: err.message });
      worker.on('message', message).on('error', error);
      forget = () => (cancel(), worker.off('message', message), worker.off('error', error));
      worker.postMessage({ input: item.path, name: item.name, from: item.from, to, part, extension } satisfies PictureJob);
    });
    if (!answer.ok) throw new Problem(SAY[answer.code] ?? 'This picture could not be converted. Another format may work.');
    thread.bytes += item.size;
    giveBack = thread.bytes < REPLACE_AFTER;
    return { note: answer.note, many: answer.many };
  } finally {
    forget();
    if (giveBack) idle.push(thread);
    else void worker.terminate();
  }
}
