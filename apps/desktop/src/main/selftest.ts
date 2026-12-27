/**
 * Converts a list of files without a window and writes down what became of each, for trying the app on a computer it was not built on:
 *
 *   ConvertKitty --self-test jobs.json results.json      jobs: [{ "path": "/…/a.docx", "to": "pdf" }, …], results beside a folder "out"
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { JobUpdate } from '../types.ts';
import { Queue } from './queue.ts';
import { scan } from './scan.ts';

export async function selfTest(jobsFile: string, resultsFile: string): Promise<void> {
  const jobs = JSON.parse(readFileSync(jobsFile, 'utf8')) as Array<{ path: string; to: string; password?: string }>;
  const out = path.join(path.dirname(path.resolve(resultsFile)), 'out');
  const results: Array<Record<string, unknown>> = [];
  const known = new Map<number, { path: string; to: string; from: string; began: number }>();
  const write = () => writeFileSync(resultsFile, JSON.stringify(results, null, 1));
  await new Promise<void>((done) => {
    const queue = new Queue({
      fallback: out,
      idle: done,
      tell(update: JobUpdate) {
        const job = known.get(update.id)!;
        if (update.state === 'working' && !job.began) job.began = Date.now();
        if (update.state !== 'done' && update.state !== 'problem') return;
        results.push({ path: job.path, from: job.from, to: job.to, ...update, percent: undefined, ms: Date.now() - job.began });
        write();
      },
    });
    void (async () => {
      const list = [];
      for (const job of jobs) {
        const item = (await scan([job.path])).items[0];
        if (!item) {
          results.push({ ...job, state: 'problem', problem: 'NOT TAKEN' });
          continue;
        }
        known.set(item.id, { path: job.path, to: job.to, from: item.from, began: 0 });
        list.push({ item, to: job.to, password: job.password, destination: { mode: 'folder' as const, path: path.join(out, job.to) } });
      }
      if (list.length) queue.add(list);
      else done();
    })();
  });
  write();
}
