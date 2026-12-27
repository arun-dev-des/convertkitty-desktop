import type { ServerCapability, ServerEngineId } from '@converter/shared';
import { CAPABILITIES, FORMATS, RAR_OUTPUT } from '@converter/shared';
import { BsdtarEngine } from './bsdtar.ts';
import { DocumentEngine } from './document/index.ts';
import { ImageEngine } from './image/index.ts';
import { LegacyEngine } from './legacy.ts';
import { RarEngine } from './rar.ts';
import { SevenZipEngine } from './sevenzip.ts';
import { StreamEngine } from './stream.ts';
import type { Engine } from './types.ts';
import { UnarEngine } from './unar.ts';

export interface Engines {
  sevenzip: SevenZipEngine;
  /** Present only when RarLab's `rar` binary is installed; enables RAR output. */
  rar: RarEngine | null;
  byId: Map<ServerEngineId, Engine>;
  /** The tools that convert pictures: ImageMagick (WebAssembly), Ghostscript, LibRaw. */
  image: ImageEngine;
  /** The tools that convert documents: LibreOffice, pandoc, poppler, calibre, WeasyPrint, pdfTeX and some Python programs. */
  document: DocumentEngine;
  /** Version string per engine, null when not installed. */
  versions: Record<ServerEngineId | 'rar' | 'imagemagick' | 'ghostscript' | 'libraw' | 'mupdf' | 'libreoffice' | 'inkscape' | 'pstoedit' | 'ffmpeg' | 'pandoc' | 'poppler' | 'djvu' | 'weasyprint' | 'latex' | 'calibre' | 'fontforge' | 'python' | 'office', string | null>;
}

export async function loadEngines(): Promise<Engines> {
  const sevenzip = new SevenZipEngine();
  const all: Engine[] = [sevenzip, new BsdtarEngine(), new UnarEngine(), new LegacyEngine(), new StreamEngine()];
  const versions = {} as Engines['versions'];
  const byId = new Map<ServerEngineId, Engine>();
  for (const engine of all) {
    versions[engine.id] = await engine.detect();
    if (versions[engine.id]) byId.set(engine.id, engine);
  }
  const rarEngine = new RarEngine();
  versions.rar = await rarEngine.detect();
  const image = new ImageEngine();
  await image.detect();
  versions.imagemagick = image.magick;
  versions.ghostscript = image.gs;
  versions.libraw = image.raw;
  Object.assign(versions, image.versions);
  const document = new DocumentEngine(image);
  await document.detect();
  Object.assign(versions, document.versions);
  return { sevenzip, rar: versions.rar ? rarEngine : null, image, document, byId, versions };
}

/** What this server can convert, given the engines actually installed. */
export function serverCapability(engines: Engines): ServerCapability {
  const read = FORMATS.filter((fmt) =>
    fmt.serverEngines.some((id) => engines.byId.get(id)?.canRead(fmt)),
  ).map((fmt) => fmt.id);
  const write = [...CAPABILITIES.engines.sevenzip.write];
  if (engines.rar) write.push(RAR_OUTPUT);
  return { read, write, imagePairs: engines.image.pairs(), documentPairs: engines.document.pairs() };
}

export type { Engine } from './types.ts';
