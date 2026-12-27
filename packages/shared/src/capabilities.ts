import data from './capabilities.json' with { type: 'json' };
import type { ServerEngineId } from './formats.ts';

export interface EngineCapability {
  read: string[];
  write: string[];
}

export interface CapabilityTable {
  source: 'provisional' | 'probe';
  engines: Record<ServerEngineId, EngineCapability>;
  /** Input formats that had a fixture during the last probe run. */
  verified: string[];
  /** Picture pairs ("heic>jpg"): proven by a real conversion in the last probe run, and not provable there (no sample, or no tool). */
  images?: { verified: string[]; unverified: string[] };
  /** The same for document pairs. */
  documents?: { verified: string[]; unverified: string[] };
}

export const CAPABILITIES = data as CapabilityTable;

/** What the browser can do: the client engine is 7-Zip compiled to WASM. */
export const CLIENT_CAPABILITY: EngineCapability = CAPABILITIES.engines.sevenzip;

/** Formats the server can read/write, given which engines are installed. */
export interface ServerCapability {
  read: string[];
  write: string[];
  /** The image conversions ("heic>jpg") whose tools are installed. Absent on servers that have no image engine. */
  imagePairs?: string[];
  /** The document conversions ("docx>pdf") whose tools are installed. Absent on servers that have no document engine. */
  documentPairs?: string[];
}
