/** What the window and the main process say to each other. */
export type Kind = 'video' | 'audio' | 'picture' | 'design' | 'pdf' | 'document' | 'sheet' | 'slides' | 'ebook' | 'font' | 'archive';

/** A file that was added. `root` is the folder it came from, when a folder was dropped: results keep its shape. */
export interface Item {
  id: number;
  path: string;
  name: string;
  size: number;
  from: string;
  kind: Kind;
  /** The dropped folder this file was found in, or null for a file dropped by itself. */
  root: string | null;
}

export interface ScanResult {
  items: Item[];
  /** Files left out because nothing here converts them, counted by ending (".docx": 12). */
  skipped: Record<string, number>;
  /** Files that could not be read at all. */
  unreadable: number;
}

/** Where results go: beside each original, or in one folder. */
export type Destination = { mode: 'beside' } | { mode: 'folder'; path: string };

export interface StartRequest {
  jobs: Array<{ id: number; to: string; password?: string }>;
  destination: Destination;
}

export type JobState = 'waiting' | 'working' | 'done' | 'problem' | 'stopped';

export interface JobUpdate {
  id: number;
  state: JobState;
  /** 0 to 100, or null while it isn't known. */
  percent?: number | null;
  output?: string;
  outputBytes?: number;
  /** Something the person should know about a result that was made. */
  note?: string;
  problem?: string;
  /** The archive is locked and needs a (different) password. */
  locked?: boolean;
}

export interface Settings {
  destination: Destination;
  /** The last format chosen for each kind. */
  formats: Partial<Record<Kind, string>>;
}
/** What the window starts with. `resultsFolder` is Downloads/ConvertKitty. */
export interface Start extends Settings {
  resultsFolder: string;
}

export interface Bridge {
  platform: string;
  settings(): Promise<Start>;
  saveSettings(settings: Settings): void;
  /** Turns dropped File objects into paths and looks at them. */
  addDropped(files: File[]): Promise<ScanResult>;
  /** Asks for files and folders; null when the person cancels. */
  /** `folder` counts on Windows only, where files and folders are asked for in two windows. */
  choose(folder?: boolean): Promise<ScanResult | null>;
  chooseDestination(): Promise<string | null>;
  freeSpace(destination: Destination): Promise<number | null>;
  start(request: StartRequest): void;
  pause(paused: boolean): void;
  stop(): void;
  forget(ids: number[]): void;
  thumbnail(id: number): Promise<string | null>;
  showInFinder(ids: number[]): void;
  open(id: number): void;
  preview(id: number): void;
  dragOut(ids: number[]): void;
  onJobs(listener: (updates: JobUpdate[]) => void): () => void;
  onAdded(listener: (result: ScanResult) => void): () => void;
  onCommand(listener: (command: string) => void): () => void;
}
