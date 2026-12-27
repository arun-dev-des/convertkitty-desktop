/** Pictures, with ImageMagick (WebAssembly), in a thread of its own: the same code as the website. One thread does many pictures. */
import { readFileSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parentPort, workerData } from 'node:worker_threads';
import * as magick from '@imagemagick/magick-wasm';
import * as vtracer from 'vtracer-wasm';
import { ConvertError, SERVER_MAX_PIXELS, convertImage, createOptimizers, traceConfig, type Optimizers, type Tracer } from '@converter/shared';

export interface PictureJob { input: string; name: string; from: string; to: string; part: string; extension: string }
export type PictureAnswer = { ok: true; many: boolean; note?: string; pixels?: number } | { ok: false; code: string; message: string };

const wasm = (name: string) => readFileSync(path.join((workerData as { wasm: string }).wasm, name));
const magickReady = magick.initializeImageMagick(wasm('magick.wasm'));
let optimizer: Promise<Optimizers> | undefined;
let tracer: Promise<Tracer> | undefined;
const startOptimizer = () => (optimizer ??= createOptimizers({ oxipng: new WebAssembly.Module(new Uint8Array(wasm('oxipng.wasm'))) }));
const startTracer = () => (tracer ??= vtracer.default({ module_or_path: wasm('vtracer.wasm') }).then(() => (rgba, w, h, settings) => vtracer.to_svg(rgba, w, h, traceConfig(settings))));

async function convert(job: PictureJob): Promise<PictureAnswer> {
  try {
    await magickReady;
    const result = await convertImage(magick, {
      from: job.from,
      to: job.to,
      inputName: job.name,
      settings: {},
      maxPixels: SERVER_MAX_PIXELS,
      trace: job.to === 'svg' ? await startTracer() : undefined,
      optimize: ['png', 'icns', 'pdf'].includes(job.to) ? await startOptimizer() : undefined,
      sources: [{ bytes: new Uint8Array(await readFile(job.input)) }],
      onProgress: (percent) => parentPort!.postMessage({ percent }),
    });
    const many = result.files.length > 1;
    if (many) {
      await mkdir(job.part);
      for (const file of result.files) await writeFile(path.join(job.part, path.basename(file.name)), file.data);
    } else await writeFile(job.part, result.files[0]!.data);
    return { ok: true, many, note: result.warnings.join(' ') || undefined };
  } catch (err) {
    const e = err as NodeJS.ErrnoException;
    return { ok: false, code: err instanceof ConvertError ? err.code : (e.code ?? 'ENGINE_FAILED'), message: err instanceof ConvertError ? err.message : String(e?.message ?? err).slice(0, 300) };
  }
}

parentPort!.on('message', async (job: PictureJob) => parentPort!.postMessage({ answer: await convert(job) }));
