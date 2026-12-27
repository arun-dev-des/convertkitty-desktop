/**
 * The picture conversion process. The API (or its worker) starts one of these for each picture conversion, so a timeout can kill it,
 * its memory and CPU can be measured, and ImageMagick (WebAssembly) never shares a process with the web server:
 *
 *   node runner.ts <job.json>   convert, as the job file says; the outcome is the last line printed (JSON)
 *   node runner.ts --probe      print the ImageMagick version, and whether the tracer works
 *
 * A job is either a conversion (mode "convert", the default) or the taking apart of an animation into PNG frames for ffmpeg (mode
 * "frames"). It sees files only through the paths in the job file, and the WebAssembly modules have no file system of their own.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import * as magick from '@imagemagick/magick-wasm';
import * as vtracer from 'vtracer-wasm';
import { ConvertError, SERVER_MAX_PIXELS, convertImage, createOptimizers, extractFrames, parseImageSettings, traceConfig, type ImageSettings, type Optimizers, type Tracer } from '@converter/shared';

export interface RunnerJob {
  mode?: 'convert' | 'frames';
  from: string;
  to: string;
  inputName: string;
  settings?: ImageSettings;
  maxPixels?: number;
  /** Document pages: a file for each, also for GIF and WebP. */
  perPage?: boolean;
  /** The whole conversion's oxipng limit, when this job is one group of a long document's pages (jobPngLevel). */
  pngLevelCap?: number;
  sources: Array<{ path: string; format?: 'png' | 'rgba'; width?: number; height?: number }>;
  outDir: string;
}

export type RunnerOutcome =
  | { ok: true; files: Array<{ name: string; bytes: number }>; warnings: string[]; pages: number; decodeMs: number; encodeMs: number; delays?: number[] }
  | { ok: false; code: string; message: string };

const say = (outcome: RunnerOutcome | { version: string; tracer: boolean }) => process.stdout.write(JSON.stringify(outcome) + '\n');
const require_ = createRequire(import.meta.url);
/** A WebAssembly file of a package, or its copy in the desktop app. */
const wasmFile = (pkg: string, file: string) => {
  const name = path.basename(file) === 'squoosh_oxipng_bg.wasm' ? 'oxipng.wasm' : path.basename(file);
  return process.env.IMAGE_WASM_DIR ? path.join(process.env.IMAGE_WASM_DIR, name) : path.join(path.dirname(require_.resolve(pkg)), file);
};

async function startMagick() {
  await magick.initializeImageMagick(readFileSync(wasmFile('@imagemagick/magick-wasm', 'x86/magick.wasm')));
}

/** vtracer, as the core's Tracer. */
async function startTracer(): Promise<Tracer> {
  await vtracer.default({ module_or_path: readFileSync(wasmFile('vtracer-wasm', 'vtracer.wasm')) });
  return (rgba, width, height, settings) => vtracer.to_svg(rgba, width, height, traceConfig(settings));
}

/** oxipng, for the outputs that hold PNG data (PNG, the pictures inside an ICNS file, and the pictures of a PDF). */
async function startOptimizers(to: string): Promise<Optimizers> {
  const wasm = (pkg: string, file: string) => new WebAssembly.Module(new Uint8Array(readFileSync(wasmFile(pkg, file))));
  return createOptimizers({
    oxipng: to === 'png' || to === 'icns' || to === 'pdf' ? wasm('@jsquash/oxipng', 'codec/pkg/squoosh_oxipng_bg.wasm') : undefined,
  });
}

if (process.argv[2] === '--probe') {
  await startMagick();
  let tracer = false;
  try {
    const trace = await startTracer();
    tracer = trace(new Uint8Array(4 * 4 * 4).fill(255), 4, 4, {}).includes('<svg');
  } catch {
    tracer = false;
  }
  say({ version: magick.Magick.imageMagickVersion, tracer });
} else {
  try {
    const job = JSON.parse(readFileSync(process.argv[2]!, 'utf8')) as RunnerJob;
    const settings = parseImageSettings(job.settings);
    await startMagick();
    mkdirSync(job.outDir, { recursive: true });
    const maxPixels = Math.min(job.maxPixels ?? SERVER_MAX_PIXELS, SERVER_MAX_PIXELS);
    if (job.mode === 'frames') {
      const started = Date.now();
      const frames = extractFrames(magick, new Uint8Array(readFileSync(job.sources[0]!.path)), job.from, { maxPixels, opaque: true });
      const files = frames.map((f, i) => {
        const name = `frame-${String(i + 1).padStart(5, '0')}.png`;
        writeFileSync(path.join(job.outDir, name), f.png);
        return { name, bytes: f.png.length };
      });
      say({ ok: true, files, warnings: [], pages: frames.length, decodeMs: Date.now() - started, encodeMs: 0, delays: frames.map((f) => f.delayMs) });
    } else {
      const result = await convertImage(magick, {
        from: job.from,
        to: job.to,
        inputName: job.inputName,
        settings,
        maxPixels,
        perPage: job.perPage,
        pngLevelCap: job.pngLevelCap,
        trace: job.to === 'svg' ? await startTracer() : undefined,
        optimize: await startOptimizers(job.to),
        sources: job.sources.map((s) => ({ bytes: new Uint8Array(readFileSync(s.path)), format: s.format, width: s.width, height: s.height })),
      });
      const files = result.files.map((f) => {
        const name = path.basename(f.name); // the core names files; never let a name leave the folder
        writeFileSync(path.join(job.outDir, name), f.data);
        return { name, bytes: f.data.length };
      });
      say({ ok: true, files, warnings: result.warnings, pages: result.pages, decodeMs: result.decodeMs, encodeMs: result.encodeMs });
    }
  } catch (err) {
    if (err instanceof ConvertError) say({ ok: false, code: err.code, message: err.message });
    else say({ ok: false, code: 'ENGINE_FAILED', message: String((err as Error)?.message ?? err).slice(0, 300) });
  }
}
