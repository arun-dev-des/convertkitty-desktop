/**
 * Documents, spreadsheets, presentations, PDF, e-books, drawings, fonts and camera RAW. These go through the converters the website's
 * server used (apps/server/src), run here on this computer: LibreOffice, Inkscape, calibre and the others are programs inside the app.
 */
import './setup.ts'; // first: the converters below look for their programs as they are loaded
import { constants } from 'node:fs';
import { copyFile, cp, mkdtemp, readdir, rename, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ConvertError, documentPair, type ConvertStats } from '@converter/shared';
import { convertDocument } from '../../../server/src/document-pipeline.ts';
import { routeOf as documentRoute } from '../../../server/src/engines/document/plan.ts';
import { DocumentEngine } from '../../../server/src/engines/document/index.ts';
import { ImageEngine } from '../../../server/src/engines/image/index.ts';
import { routeOf as imageRoute } from '../../../server/src/engines/image/plan.ts';
import type { Engines } from '../../../server/src/engines/index.ts';
import { SevenZipEngine } from '../../../server/src/engines/sevenzip.ts';
import { convertPicture } from '../../../server/src/image-pipeline.ts';
import { measureUsage, newUsage } from '../../../server/src/exec.ts';
import type { Item } from '../types.ts';
import { printPage } from './print.ts';
import { DISK_FULL } from './places.ts';
import { Problem, Stopped, type Task } from './tool.ts';

/** Nobody waits for a server here: a long book may take its time. A program that hangs is still ended. */
const TIME_LIMIT_MS = 3 * 60 * 60 * 1000;

const image = new ImageEngine();
const documents = new DocumentEngine(image);
const sevenzip = new SevenZipEngine();
const engines = { sevenzip, rar: null, byId: new Map([['sevenzip', sevenzip]]), image, document: documents, versions: {} } as unknown as Engines;

// The picture engine is a part of the app: there is nothing to look for.
image.magick = 'imagemagick';
image.tracer = true;

// Web pages and LaTeX are printed by the app's own browser engine, with its network off and scripts off.
documents.weasyprint.detect = async () => 'chromium';
documents.weasyprint.toPdf = (input, output) => printPage(input, output);
documents.latex.detect = async () => documents.pandoc.detect();
documents.latex.toPdf = async (input, outDir, opts) => {
  const page = path.join(outDir, 'page.html');
  await documents.pandoc.convert(input, page, 'tex', 'html', { title: '', ...opts });
  const pdf = path.join(outDir, 'page.pdf');
  await printPage(page, pdf);
  return pdf;
};
// DXF: Ghostscript has cleaned the drawing; Inkscape writes every shape of it.
image.pstoedit.detect = async () => image.inkscape.detect();
image.pstoedit.convert = async (input, output, opts) => {
  const pdf = `${output}.pdf`;
  await image.ghostscript.toPdf(input, pdf, { eps: false, timeoutMs: opts.timeoutMs, maxBytes: Infinity });
  await image.inkscape.render(pdf, output, 'dxf', { home: opts.home, timeoutMs: opts.timeoutMs, maxBytes: Infinity });
  await rm(pdf, { force: true });
};

const found = new Map<string, Promise<void>>();
const once = (name: string, look: () => Promise<void>) => found.get(name) ?? (found.set(name, look()), found.get(name)!);
const office = () =>
  once('office', async () => {
    image.versions.libreoffice = await image.libreoffice.detect();
    documents.office = { writer: true, calc: true, impress: true };
    documents.versions.office = image.versions.libreoffice;
  });
const inkscape = () => once('inkscape', async () => void (image.versions.inkscape = await image.inkscape.detect()));
/** Finds the programs a conversion needs, the first time it needs them: starting them all would take a minute. */
const LOOK: Record<string, () => Promise<void>> = {
  writer: office,
  calc: office,
  impress: office,
  libreoffice: office,
  inkscape,
  'inkscape-dxf': inkscape,
  pstoedit: () => once('pstoedit', async () => (await inkscape(), await LOOK.ghostscript!(), void (image.versions.pstoedit = image.versions.inkscape))),
  ghostscript: () => once('ghostscript', async () => void (image.gs = await image.ghostscript.detect())),
  mupdf: () => once('mupdf', async () => void (image.versions.mupdf = await image.mupdf.detect())),
  libraw: () => once('libraw', async () => ((image.raw = await image.libraw.detect()), void (image.jxl = await image.djxl.detect()))),
  ffmpeg: () => once('ffmpeg', async () => void (image.versions.ffmpeg = await image.ffmpeg.detect())),
  pandoc: () => once('pandoc', async () => void (documents.versions.pandoc = await documents.pandoc.detect())),
  poppler: () => once('poppler', async () => void (documents.versions.poppler = await documents.poppler.detect())),
  djvu: () => once('djvu', async () => void (documents.versions.djvu = await documents.djvu.detect())),
  weasyprint: () => once('weasyprint', async () => void (documents.versions.weasyprint = 'chromium')),
  latex: () => once('latex', async () => (await LOOK.pandoc!(), void (documents.versions.latex = documents.versions.pandoc))),
  calibre: () => once('calibre', async () => void (documents.versions.calibre = await documents.calibre.detect())),
  fontforge: () => once('fontforge', async () => void (documents.versions.fontforge = await documents.fontforge.detect())),
  python: () => once('python', async () => void (documents.versions.python = await documents.py.detect())),
  sevenzip: () => once('sevenzip', async () => void (await sevenzip.detect())),
};
const PYTHON = ['pdf2docx', 'pymupdf4llm', 'tables', 'slides'];

async function prepare(from: string, to: string): Promise<boolean> {
  const asDocument = !!documentPair(from, to);
  const needs: string[] = (asDocument ? documentRoute(from, to) : imageRoute(from, to))?.needs ?? [];
  const extra = [
    'mupdf', // checks results for blank pages
    ...(asDocument && ['ai', 'pdf', 'key', 'hwp'].includes(from) ? ['poppler', 'python', 'ghostscript'] : []),
    ...(['cbz', 'cbr', 'cbc'].includes(from) ? ['sevenzip', 'mupdf'] : []),
  ];
  for (const need of new Set([...needs.map((n) => (PYTHON.includes(n) ? 'python' : n)), ...extra])) await LOOK[need]?.();
  return asDocument;
}

/** The server's words, for one's own computer. */
export const ownWords = (text: string) =>
  text
    .replace(/than the server has free/g, 'than this computer has free')
    .replace(/than the server has/g, 'than this computer has')
    .replace(/This server can't convert/g, 'ConvertKitty can’t convert')
    .replace(/which this server can't read/g, 'which ConvertKitty can’t read')
    .replace(/this server has no/gi, 'ConvertKitty has no')
    .replace(/too new for this server/g, 'too new for ConvertKitty')
    .replace(/(for|on|by|than) (this|the) server/g, '$1 this computer')
    .replace(/a CorelDRAW file can carry here/g, 'a CorelDRAW file can carry')
    .replace(/can be converted here/g, 'can be converted')
    .replace(/together in a ZIP/g, 'together in a folder')
    .replace(/n't\b/g, 'n’t');

const PLAIN: Record<string, string> = {
  TIMEOUT: 'This took longer than three hours and was ended.',
  ENGINE_FAILED: 'This file could not be converted. Another format may work.',
  CORRUPT: 'This file is damaged, or it isn’t what its name says.',
  EMPTY_FILE: 'This file is empty.',
  OUT_OF_MEMORY: 'This file needs more memory to convert than this computer has free.',
  UNSUPPORTED_FORMAT: 'ConvertKitty can’t convert this file to that format.',
  UNSUPPORTED_CONVERSION: 'ConvertKitty can’t convert this file to that format.',
};

const newStats = (): ConvertStats => ({ entries: 0, unpackedBytes: 0, enginesTried: [], extractMs: 0, packMs: 0 }) as unknown as ConvertStats;

/** Moves a result to where it belongs, also to another disk. */
async function move(from: string, to: string) {
  try {
    await rename(from, to);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EXDEV') throw err;
    await cp(from, to, { recursive: true });
  }
}

export async function convertStudio(task: Task, item: Item, to: string, part: string): Promise<{ note?: string; many: boolean }> {
  try {
    return await attempt(task, item, to, part);
  } catch (err) {
    if (!task.idled || task.stopped) throw err;
    return attempt(task, item, to, part);
  }
}

async function attempt(task: Task, item: Item, to: string, part: string): Promise<{ note?: string; many: boolean }> {
  // A folder of the app's own, with plain names: some of these programs stumble over spaces and accents in a path.
  const job = await mkdtemp(path.join(os.tmpdir(), 'convertkitty-'));
  const stopper = new AbortController();
  const forget = task.whenStopped(() => stopper.abort());
  try {
    const asDocument = await prepare(item.from, to);
    task.check();
    const input = path.join(job, `input.${item.from}`);
    // On a Mac disk this is a clone: no time and no room, however large the file.
    await copyFile(item.path, input, constants.COPYFILE_FICLONE);
    const usage = { ...newUsage(stopper.signal), onTool: task.outside };
    const request = { jobDir: job, inputPath: input, inputName: item.name, from: item.from, to, asFolder: true };
    const result = await measureUsage(usage, () => (asDocument ? convertDocument : convertPicture)(engines, request, { timeoutMs: TIME_LIMIT_MS }, newStats()));
    task.check();
    let made = result.outputPath;
    let many = (await stat(made)).isDirectory();
    // An e-book made as a folder, or a page with its pictures: one thing inside a folder of one is given by itself.
    if (many) {
      const names = await readdir(made);
      if (names.length === 1) {
        made = path.join(made, names[0]!);
        many = (await stat(made)).isDirectory();
      }
    }
    await move(made, part);
    return { note: result.warnings.map(ownWords).join(' ') || undefined, many };
  } catch (err) {
    if (task.stopped) throw new Stopped();
    if ((err as NodeJS.ErrnoException).code === 'ENOSPC') throw new Problem(DISK_FULL);
    if (!(err instanceof ConvertError)) throw err;
    if (process.env.CONVERTKITTY_DEBUG) console.error(item.name, to, err.code, err.message);
    if (err.code === 'CANCELLED') throw new Stopped();
    // What the programs themselves print ("Error: /undefined in …") is for the makers, not for the person.
    const own = ownWords(err.message);
    throw new Problem(own && own !== err.code && !/Inkscape could|pstoedit|: .*(Error|error|Traceback|warning)/.test(own) ? own : (PLAIN[err.code] ?? PLAIN.ENGINE_FAILED!));
  } finally {
    forget();
    await rm(job, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
  }
}
