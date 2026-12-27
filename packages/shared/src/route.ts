import type { EngineCapability, ServerCapability } from './capabilities.ts';
import { pairOf } from './catalog.ts';
import { OUTPUT_FORMAT_IDS, getFormat } from './formats.ts';

/** Above this size the browser path is skipped: WASM memory holds input, extracted files and output at once. */
export const CLIENT_MAX_BYTES = 200 * 1024 * 1024;

export type ServerReason = 'format' | 'output' | 'size' | 'no-wasm' | 'variant';

export type RouteDecision =
  | { route: 'client' }
  | { route: 'server'; reason: ServerReason }
  /** The server could do it, but the user turned off uploads. */
  | { route: 'blocked'; reason: ServerReason }
  | { route: 'unsupported' };

export interface RouteInput {
  from: string;
  to: string;
  size: number;
  wasmAvailable: boolean;
  client: EngineCapability;
  /** null when the server is unreachable. */
  server: ServerCapability | null;
  allowUpload: boolean;
  clientMaxBytes?: number;
  /** Documents: the browser does exactly these pairs ("docx>html"), whatever the read and write lists say. */
  clientPairs?: ReadonlySet<string>;
  /** The file is a kind of its format the browser can't read (a 16-bit GIMP file: xcf.ts), though it reads the format. */
  browserCantRead?: boolean;
}

/**
 * Whether the catalog has this conversion at all. An archive goes to an archive format and an image to an image format; which
 * of the pairs a given engine can do is the engines' business (the read and write lists, and the server's list of image pairs).
 */
export function isConversion(from: string, to: string): boolean {
  return getFormat(from) ? OUTPUT_FORMAT_IDS.includes(to) : !!pairOf(from, to);
}

/**
 * Whether the server has the tools for this conversion: for archives, it reads the input and writes the output; for pictures,
 * the pair is on its list (which holds only the pairs whose tools are installed).
 */
export function serverSupports(server: ServerCapability | null, from: string, to: string): boolean {
  if (!server) return false;
  if (getFormat(from)) return server.read.includes(from) && server.write.includes(to);
  const key = `${from}>${to}`;
  return !!(server.imagePairs?.includes(key) || server.documentPairs?.includes(key));
}

export function chooseRoute(input: RouteInput): RouteDecision {
  if (!isConversion(input.from, input.to)) return { route: 'unsupported' };
  const pairKnown = input.clientPairs?.has(`${input.from}>${input.to}`);
  const canRead = input.clientPairs ? !!pairKnown : input.client.read.includes(input.from);
  const canWrite = input.clientPairs ? !!pairKnown : input.client.write.includes(input.to);
  const sizeOk = input.size <= (input.clientMaxBytes ?? CLIENT_MAX_BYTES);
  if (input.wasmAvailable && canRead && canWrite && sizeOk && !input.browserCantRead) return { route: 'client' };

  const reason: ServerReason = !input.wasmAvailable ? 'no-wasm' : !canRead ? 'format' : !canWrite ? 'output' : !sizeOk ? 'size' : 'variant';
  const serverCan = serverSupports(input.server, input.from, input.to);
  if (!serverCan) return { route: 'unsupported' };
  return input.allowUpload ? { route: 'server', reason } : { route: 'blocked', reason };
}

export const SERVER_REASON_TEXT: Record<ServerReason, string> = {
  format: "Your browser can't read this format, so it will be converted on the server.",
  output: "Your browser can't create this output format, so it will be converted on the server.",
  size: 'This file is too large to convert in your browser, so it will be converted on the server.',
  'no-wasm': "Your browser doesn't support WebAssembly, so it will be converted on the server.",
  variant: "Your browser can't read this kind of file, so it will be converted on the server.",
};
