import type { ArchiveFormat, EntryInfo, ServerEngineId } from '@converter/shared';

export interface EngineOptions {
  /** Job directory; engines must not touch anything outside it. */
  jobDir: string;
  password?: string;
  timeoutMs: number;
  maxBytes: number;
}

export interface Engine {
  id: ServerEngineId;
  /** Version/description when installed, null otherwise. Called once at startup. */
  detect(): Promise<string | null>;
  canRead(fmt: ArchiveFormat): boolean;
  /** Lists entries without extracting. Absent for engines that can't (single-stream decompressors). */
  list?(input: string, fmt: ArchiveFormat, opts: EngineOptions): Promise<EntryInfo[]>;
  /** Extracts into outDir. Returns warnings. Throws ConvertError. */
  extract(input: string, outDir: string, fmt: ArchiveFormat, opts: EngineOptions): Promise<string[]>;
}
