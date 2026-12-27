import { copyFile, link, mkdir, open, readdir, rename, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  ConvertError,
  IMAGE_FAMILY_LABEL,
  IMAGE_MAGIC_BYTES,
  SERVER_MAX_PIXELS,
  applicableSettings,
  getImageFormat,
  imageMagicMismatch,
  readXcfKind,
  xcfKindLabel,
  xcfReadsInBrowser,
  imagePair,
  outputName,
  parseImageSettings,
  type ConvertStats,
  type ErrorCode,
  type ImageSettings,
  REAL_FORMAT_BYTES,
  misnamedAs,
  misnamedMessage,
} from '@converter/shared';
import type { Engines } from './engines/index.ts';
import { IMAGE_RUNNER, runnerEnv } from './engines/image/index.ts';
import { routeOf, type Route } from './engines/image/plan.ts';
import { JPEG_XL_COMPRESSION, extractPreview, readRawLayout, usablePreview } from './engines/image/raw-preview.ts';
import { xcfFootprint, xcfTooBig } from './engines/image/xcf.ts';
import { combineDcs } from './engines/image/dcs.ts';
import type { RunnerJob, RunnerOutcome } from './engines/image/runner.ts';
import { run } from './exec.ts';
import type { ConvertInput, ConvertResult } from './pipeline.ts';
import { refuseEmptyResults } from './empty-result.ts';

/** The most the pages Ghostscript draws, or a RAW file develops into, may weigh before the job is stopped. */
const SCRATCH_MAX_BYTES = 4 * 1024 * 1024 * 1024; // as in document-pipeline.ts

/**
 * A picture conversion on the server. Most pictures go straight to the ImageMagick process. Camera RAW is developed by LibRaw first
 * (into a TIFF), and PostScript and XPS pages are drawn first (by Ghostscript and MuPDF, into a PNG for each page); the ImageMagick
 * process then makes the output. Some conversions are done by a tool alone or with one more step (see engines/image/plan.ts): XPS to
 * PDF, SVG and HTML (MuPDF), ODG and PUB (LibreOffice), PostScript to SVG, EMF, WMF (Ghostscript, then Inkscape) and DXF (Ghostscript,
 * then pstoedit), and animations to video and audio (frames from the picture process, then ffmpeg). A result of several files (one per
 * page) is packed into a ZIP.
 */
export async function convertPicture(
  engines: Engines,
  job: ConvertInput,
  { timeoutMs = 120_000 }: { timeoutMs?: number },
  stats: ConvertStats,
): Promise<Omit<ConvertResult, 'stats'>> {
  const pair = imagePair(job.from, job.to);
  const input = getImageFormat(job.from);
  if (!pair || !input) throw new ConvertError('UNSUPPORTED_CONVERSION');
  if (!engines.image.can(job.from, job.to)) {
    throw new ConvertError('UNSUPPORTED_FORMAT', `This server can't convert ${input.label} files to ${job.to.toUpperCase()}.`);
  }
  const settings: ImageSettings = applicableSettings(parseImageSettings(job.settings), pair.settings);

  const mismatch = imageMagicMismatch(input, await readHead(job.inputPath));
  if (mismatch) {
    // A PNG named .jpg (ERR-0051) is told what it is and what to do (ERR-0066).
    const real = misnamedAs(job.from, await readHead(job.inputPath, REAL_FORMAT_BYTES));
    throw new ConvertError('FORMAT_MISMATCH', real ? misnamedMessage(job.from, real, job.to) : `This file looks like ${IMAGE_FAMILY_LABEL[mismatch]} data, not ${input.label}.`);
  }

  // One deadline for the whole conversion, as for archives: the steps share it.
  const deadline = Date.now() + timeoutMs;
  const left = () => {
    const ms = deadline - Date.now();
    if (ms <= 0) throw new ConvertError('TIMEOUT');
    return ms;
  };

  const scratch = path.join(job.jobDir, 'x');
  const made = path.join(job.jobDir, 'x2');
  const tmp = path.join(job.jobDir, 'tmp');
  await Promise.all([scratch, made, tmp].map((d) => mkdir(d, { recursive: true })));

  const started = Date.now();
  const image = engines.image;
  const tried = (id: string, ok: boolean, code?: string) => stats.enginesTried.push({ id, ok, ...(code ? { code } : {}) });
  /** Runs one tool step, noting in the stats how it went. */
  const step = async <T>(id: string, fn: () => Promise<T>): Promise<T> => {
    try {
      const result = await fn();
      tried(id, true);
      return result;
    } catch (err) {
      tried(id, false, err instanceof ConvertError ? err.code : 'ENGINE_FAILED');
      throw err;
    }
  };
  const finalName = outputName(job.inputName, job.from, job.to);
  const { route } = routeOf(job.from, job.to);
  let warnings: string[] = [];
  let pages = 1;
  /** GIMP merged a GIMP file's layers before the picture engine (said in the engine label). */
  let usedGimp = false;
  let prepMs = 0;
  // A Photoshop DCS 2.0 EPS keeps its picture in four plates and may have an empty main picture, which Ghostscript draws as a
  // blank page (ERR-0169): the plates are combined into one CMYK EPS first, and that is converted. Any failure: the file as it is.
  let source = job.inputPath;
  const dcsNotes: string[] = [];
  if (job.from === 'eps' && route.startsWith('postscript') && image.ghostscript.available) {
    // Only a DCS file is noted among the engines tried: combineDcs returns null at once for any other EPS.
    const dcs = await combineDcs(image.ghostscript, job.inputPath, path.join(scratch, 'dcs'), { timeoutMs: left(), maxBytes: SCRATCH_MAX_BYTES }).catch(() => (tried('dcs-plates', false), null));
    if (dcs) {
      tried('dcs-plates', true);
      source = dcs.path;
      dcsNotes.push(
        `This is a DCS file (print separations): its cyan, magenta, yellow and black plates were combined into one picture${dcs.skipped.length ? `; the spot-colour plate${dcs.skipped.length > 1 ? 's' : ''} (${dcs.skipped.length}) could not be included` : ''}.`,
      );
    }
  }

  if (route === 'office') {
    // LibreOffice's own BMP files are in a variant many programs can't read, so BMP is made from its PNG by the picture process.
    const filter = (job.to === 'bmp' ? 'png' : job.to) as 'png' | 'jpg' | 'pdf';
    const file = await step('libreoffice', () => image.libreoffice.convert(job.inputPath, scratch, filter, { profileDir: path.join(tmp, 'lo-profile'), timeoutMs: left(), maxBytes: SCRATCH_MAX_BYTES }));
    if (job.to === 'bmp') {
      await step('imagemagick-wasm', () => runPicture({ from: 'png', to: 'bmp', inputName: path.basename(file), settings: {}, sources: [{ path: file }], outDir: made }, tmp, job.jobDir, left()));
    } else {
      await rename(file, path.join(made, finalName));
    }
    warnings = (job.from === 'odg' || job.from === 'pub') && job.to !== 'pdf' ? [`Only the first page of the ${input.label} file is saved as ${job.to.toUpperCase()}.`] : [];
  } else if (route === 'xps-direct') {
    const format = job.to as 'pdf' | 'svg' | 'html';
    const outputs = await step('mupdf', () => image.mupdf.convert(job.inputPath, scratch, format, { timeoutMs: left(), maxBytes: SCRATCH_MAX_BYTES }));
    pages = outputs.length;
    await moveOutputs(outputs, made, finalName);
    if (outputs.length > 1) warnings = [`The file has ${outputs.length} pages; each one is saved as its own ${job.to.toUpperCase()}, together in a ZIP.`];
  } else if (route === 'postscript-vector') {
    const clean = path.join(scratch, 'clean.pdf');
    await step('ghostscript', () => image.ghostscript.rewrite(source, clean, { device: 'pdfwrite', eps: job.from === 'eps', timeoutMs: left(), maxBytes: SCRATCH_MAX_BYTES }));
    await step('inkscape', () => image.inkscape.convert(clean, path.join(made, finalName), job.to as 'svg' | 'emf' | 'wmf', { textToPath: !!settings.textToPath, home: tmp, timeoutMs: left() }));
    if (job.from === 'ps') warnings = ['Only the first page is converted.'];
  } else if (route === 'postscript-pdf') {
    // Ghostscript writes the pages as PDF itself: the text stays text and the drawings stay sharp at any zoom. Drawing pictures of
    // the pages and making a PDF of those took about 10 times the memory and 100 times the time, and lost the text.
    await step('ghostscript', () => image.ghostscript.toPdf(source, path.join(made, finalName), { eps: job.from === 'eps', textToPath: !!settings.textToPath, timeoutMs: left(), maxBytes: SCRATCH_MAX_BYTES }));
  } else if (route === 'postscript-dxf') {
    const clean = path.join(scratch, 'clean.ps');
    await step('ghostscript', () => image.ghostscript.rewrite(source, clean, { device: 'ps2write', eps: job.from === 'eps', timeoutMs: left(), maxBytes: SCRATCH_MAX_BYTES }));
    await step('pstoedit', () => image.pstoedit.convert(clean, path.join(made, finalName), { home: tmp, timeoutMs: left() }));
    if (job.from === 'ps') warnings = ['Only the first page is converted.'];
  } else if (route === 'media') {
    // The picture process takes the animation apart into PNG frames; ffmpeg is given those and never the user's file.
    const frameDir = path.join(scratch, 'frames');
    await mkdir(frameDir, { recursive: true });
    const frames = await step('imagemagick-wasm', () => runPicture({ mode: 'frames', from: job.from, to: job.to, inputName: job.inputName, settings, sources: [{ path: job.inputPath }], outDir: frameDir }, tmp, job.jobDir, left()));
    stats.entries = frames.pages;
    await step('ffmpeg', () =>
      image.ffmpeg.encode(
        frames.files.map((f, i) => ({ path: path.join(frameDir, f.name), delayMs: frames.delays?.[i] ?? 100 })),
        job.to,
        path.join(made, finalName),
        { width: settings.width, height: settings.height, fit: settings.fit, timeoutMs: left(), maxBytes: SCRATCH_MAX_BYTES },
      ),
    );
    pages = frames.pages;
    if (isAudio(job.to)) warnings = ['The picture has no sound, so the audio file is silent.'];
  } else {
    // The pictures go through the picture process: straight from the file, or after a tool has made them from it.
    let from = job.from;
    let inputName = job.inputName;
    let sources: RunnerJob['sources'];
    const rawWarnings: string[] = [];
    if (route === 'raw') {
      // dcraw_emu writes next to its input, so it gets its own copy (a hard link when it can) in the scratch folder.
      const copy = path.join(scratch, path.basename(job.inputPath));
      await link(job.inputPath, copy).catch(() => copyFile(job.inputPath, copy));
      const base = inputName.slice(0, inputName.length - path.extname(inputName).length);
      const developJxl = async (dng: string): Promise<string> => {
        const plain = path.join(scratch, `${base}.plain.dng`);
        await step('libjxl', () => image.djxl.uncompressDng(dng, plain, { scratch: tmp, timeoutMs: left(), maxBytes: SCRATCH_MAX_BYTES }));
        return step('libraw', () => image.libraw.develop(plain, { timeoutMs: left(), maxBytes: SCRATCH_MAX_BYTES }));
      };
      try {
        const tiff = await step('libraw', () => image.libraw.develop(copy, { timeoutMs: left(), maxBytes: SCRATCH_MAX_BYTES }));
        sources = [{ path: tiff }];
        from = 'tiff';
        inputName = `${base}.tiff`;
      } catch (err) {
        // LibRaw could not read the RAW data (a JPEG XL DNG, or a camera newer than LibRaw): the full-size JPEG the camera saved
        // inside the file stands in for it, with a note saying so. A time-out or a size limit is not retried this way.
        if (!(err instanceof ConvertError) || err.code !== 'CORRUPT') throw err;
        const layout = await readRawLayout(job.inputPath).catch(() => null);
        const preview = usablePreview(layout);
        const jpegXl = layout?.main?.compression === JPEG_XL_COMPRESSION;
        // A JPEG XL DNG: libjxl decodes the RAW data into an uncompressed DNG, and LibRaw develops that (ERR-0148).
        const developed = jpegXl && image.jxl ? await developJxl(copy).catch((e: unknown) => e) : null;
        if (typeof developed === 'string') {
          sources = [{ path: developed }];
          from = 'tiff';
          inputName = `${base}.tiff`;
        } else if (developed instanceof ConvertError && (developed.code === 'TIMEOUT' || developed.code === 'TOO_LARGE')) {
          throw developed;
        } else {
        if (!preview) {
          if (jpegXl) throw new ConvertError('UNSUPPORTED_FORMAT', `This DNG stores the photo compressed with JPEG XL (DNG 1.7, used by newer phones such as the Samsung Galaxy S26), which this server can't develop yet.`);
          throw err;
        }
        const jpg = path.join(scratch, 'preview.jpg');
        await step('raw-preview', () => extractPreview(job.inputPath, preview, jpg));
        sources = [{ path: jpg }];
        from = 'jpg';
        inputName = `${base}.jpg`;
        rawWarnings.push(
          jpegXl
            ? `This RAW photo is compressed with JPEG XL (DNG 1.7), which this server can't develop yet, so the picture comes from the full-size copy the phone saved inside the file: the phone's own processed version, with 8 bits per color.`
            : `This server can't develop this camera's RAW data yet, so the picture comes from the full-size copy the camera saved inside the file: the camera's own processed version, with 8 bits per color.`,
        );
      }
        }
    } else if (route === 'postscript') {
      const drawn = await step('ghostscript', () => image.ghostscript.draw(source, scratch, { dpi: settings.dpi, eps: job.from === 'eps', timeoutMs: left(), maxBytes: SCRATCH_MAX_BYTES }));
      sources = drawn.map((p) => ({ path: p, format: 'png' as const }));
    } else if (route === 'xps-pages') {
      const drawn = await step('mupdf', () => image.mupdf.draw(job.inputPath, scratch, { dpi: settings.dpi ?? 96, timeoutMs: left(), maxBytes: SCRATCH_MAX_BYTES }));
      sources = drawn.map((p) => ({ path: p, format: 'png' as const }));
    } else {
      sources = [{ path: job.inputPath }];
      if (job.from === 'xcf' && image.versions.gimp) {
        // GIMP reads every kind of GIMP file (16 and 32 bits, indexed colour: ERR-0059) and blends the layers as GIMP shows them; the
        // picture engine is given the merged PNG. GIMP gets a copy named by us.
        const copy = path.join(scratch, 'source.xcf');
        await link(job.inputPath, copy).catch(() => copyFile(job.inputPath, copy));
        const png = path.join(scratch, 'merged.png');
        await step('gimp', () => image.gimp.flatten(copy, png, { home: tmp, timeoutMs: left(), maxBytes: SCRATCH_MAX_BYTES }));
        sources = [{ path: png }];
        from = 'png';
        inputName = `${inputName.slice(0, inputName.length - path.extname(inputName).length)}.png`;
        usedGimp = true;
      } else if (job.from === 'xcf') {
        // ImageMagick alone: it reads only 8-bit RGB and greyscale XCF, and loads every layer at once inside WebAssembly.
        const kind = readXcfKind(await readHead(job.inputPath));
        if (kind && !xcfReadsInBrowser(kind)) throw new ConvertError('UNSUPPORTED_FORMAT', `This is a ${xcfKindLabel(kind)} GIMP file, which this server can't read. In GIMP, use Image, Precision, 8 bit integer (and Image, Mode, RGB), and save it again.`);
        const footprint = await xcfFootprint(job.inputPath);
        const refusal = footprint && xcfTooBig(footprint);
        if (refusal) throw new ConvertError('TOO_LARGE', refusal);
      }
    }
    prepMs = Date.now() - started; // LibRaw, Ghostscript or MuPDF, if the file needed one
    const outcome = await step('imagemagick-wasm', () => runPicture({ from, to: job.to, inputName, settings, maxPixels: SERVER_MAX_PIXELS, sources, outDir: made }, tmp, job.jobDir, left()));
    warnings = [...rawWarnings, ...outcome.warnings];
    pages = outcome.pages;
    stats.extractMs = prepMs + outcome.decodeMs;
    stats.packMs = outcome.encodeMs;
  }
  stats.entries = stats.entries || pages;
  if (dcsNotes.length) warnings = [...dcsNotes, ...warnings];
  stats.unpackedBytes = (await stat(job.inputPath)).size;
  if (!stats.extractMs) stats.extractMs = Date.now() - started;

  const label = () => (usedGimp ? `${engines.image.versions.gimp} + ${engineLabel(engines, route, input.group)}` : engineLabel(engines, route, input.group));
  const outDir = path.join(job.jobDir, 'out');
  await mkdir(outDir, { recursive: true });
  const names = (await readdir(made)).sort();
  if (names.length === 0) throw new ConvertError('ENGINE_FAILED');
  await refuseEmptyResults(made, names, job.to);
  if (job.asFolder && names.length > 1) return { outputPath: made, outputName: finalStem(job), engine: label(), warnings };
  if (names.length === 1) {
    const only = names[0]!;
    const outputPath = path.join(outDir, only);
    await rename(path.join(made, only), outputPath);
    return { outputPath, outputName: only, engine: label(), warnings };
  }
  // One picture for each page: they come back together in a ZIP.
  const zipName = outputName(job.inputName, job.from, 'zip');
  const zipPath = path.join(outDir, zipName);
  const packing = Date.now();
  await engines.sevenzip.pack(made, names, zipPath, 'zip', path.join(tmp, 'unused.tar'), { jobDir: job.jobDir, timeoutMs: left(), maxBytes: SCRATCH_MAX_BYTES });
  stats.packMs += Date.now() - packing;
  return { outputPath: zipPath, outputName: zipName, engine: label(), warnings };
}

const finalStem = (job: ConvertInput) => path.basename(outputName(job.inputName, job.from, 'zip'), '.zip');

const isAudio = (to: string) => ['mp3', 'aac', 'm4a', 'wav', 'flac', 'aiff', 'wma'].includes(to);

/** Moves tool outputs into `made`: one keeps the usual name, several get -1, -2… */
async function moveOutputs(outputs: string[], made: string, finalName: string): Promise<void> {
  if (outputs.length === 1) return rename(outputs[0]!, path.join(made, finalName));
  const dot = finalName.lastIndexOf('.');
  const digits = String(outputs.length).length;
  for (const [i, file] of outputs.entries()) await rename(file, path.join(made, `${finalName.slice(0, dot)}-${String(i + 1).padStart(digits, '0')}${finalName.slice(dot)}`));
}

/** Starts the picture process on a job and returns what it reports; a failure inside it is thrown as its ConvertError. */
export async function runPicture(request: RunnerJob, tmp: string, cwd: string, timeoutMs: number): Promise<Extract<RunnerOutcome, { ok: true }>> {
  const requestFile = path.join(tmp, `image-job-${request.mode ?? 'convert'}.json`);
  await writeFile(requestFile, JSON.stringify(request));
  const { code, output } = await run(process.execPath, [IMAGE_RUNNER, requestFile], {
    cwd,
    timeoutMs,
    // The process needs nothing from the environment: no tokens, no paths.
    env: { PATH: process.env.PATH ?? '', HOME: tmp, NODE_ENV: process.env.NODE_ENV ?? '', ...runnerEnv() },
  });
  const outcome = parseOutcome(output);
  if (!outcome) {
    // Killed for memory (SIGKILL → 137) or crashed.
    throw new ConvertError(code === 137 || code === 134 ? 'OUT_OF_MEMORY' : 'ENGINE_FAILED');
  }
  if (!outcome.ok) throw new ConvertError(outcome.code as ErrorCode, outcome.message);
  return outcome;
}

function engineLabel(engines: Engines, route: Route, group: string): string {
  const image = engines.image;
  const base = image.magick ?? 'imagemagick';
  const tool: Partial<Record<Route, string | null>> = {
    raw: image.raw,
    postscript: image.gs,
    'postscript-pdf': image.gs,
    'postscript-vector': `${image.gs ?? 'ghostscript'} + ${image.versions.inkscape ?? 'inkscape'}`,
    'postscript-dxf': `${image.gs ?? 'ghostscript'} + ${image.versions.pstoedit ?? 'pstoedit'}`,
    'xps-pages': image.versions.mupdf,
    'xps-direct': image.versions.mupdf,
    office: image.versions.libreoffice,
    media: image.versions.ffmpeg,
  };
  const used = tool[route];
  void group;
  if (!used) return base;
  return ['xps-direct', 'office', 'postscript-vector', 'postscript-dxf', 'postscript-pdf'].includes(route) ? used : `${used} + ${base}`;
}

export function parseOutcome(lines: string[]): RunnerOutcome | null {
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i]!.trim();
    if (!line.startsWith('{')) continue;
    try {
      const parsed = JSON.parse(line) as RunnerOutcome;
      if (typeof (parsed as { ok?: unknown }).ok === 'boolean') return parsed;
    } catch {
      // keep looking
    }
  }
  return null;
}

async function readHead(file: string, bytes = IMAGE_MAGIC_BYTES): Promise<Uint8Array> {
  const fh = await open(file, 'r');
  try {
    const buf = Buffer.alloc(bytes);
    const { bytesRead } = await fh.read(buf, 0, buf.length, 0);
    return buf.subarray(0, bytesRead);
  } finally {
    await fh.close();
  }
}
