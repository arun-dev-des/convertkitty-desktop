/** Everything the window knows, in one place outside React, so that thousands of files and ten updates a second stay smooth. */
import { useSyncExternalStore } from 'react';
import { KINDS, canConvert, suggest } from '../catalog.ts';
import type { Bridge, Destination, Item, JobState, JobUpdate, Kind, ScanResult, Start } from '../types.ts';

declare global {
  interface Window { kitty: Bridge }
}
const kitty = window.kitty;

export interface Row extends Item {
  /** Its own format, when it was given one; otherwise its group's. */
  to: string | null;
  state: 'ready' | JobState;
  percent: number | null;
  output?: string;
  outputBytes?: number;
  note?: string;
  problem?: string;
  locked?: boolean;
  /** Being tried once more after a problem: it stays under Problems until that is known. */
  again?: boolean;
}
export type Filter = 'all' | 'todo' | 'done' | 'problem';

export const store = {
  rows: [] as Row[],
  byId: new Map<number, Row>(),
  formats: {} as Record<Kind, string>,
  /** Kinds whose format the person chose: adding files doesn't change those. */
  chosen: new Set<Kind>(),
  remembered: {} as Partial<Record<Kind, string>>,
  destination: { mode: 'beside' } as Destination,
  resultsFolder: '',
  free: null as number | null,
  selected: new Set<number>(),
  collapsed: new Set<Kind>(),
  filter: 'all' as Filter,
  skipped: {} as Record<string, number>,
  unreadable: 0,
  adding: false,
  paused: false,
  batch: new Set<number>(),
  /** Time spent on this batch, pauses left out. */
  worked: 0,
  since: 0,
};
let version = 0;
const listeners = new Set<() => void>();
export function changed() {
  version++;
  for (const fn of listeners) fn();
}
export function useStore() {
  useSyncExternalStore((fn) => (listeners.add(fn), () => listeners.delete(fn)), () => version);
  return store;
}

// ---- reading
export const targetOf = (row: Row) => row.to ?? store.formats[row.kind];
export const converts = (row: Row) => canConvert(row.kind, row.from, targetOf(row));
export const isBusy = (row: Row) => row.state === 'waiting' || row.state === 'working';
export const isReady = (row: Row) => row.state === 'ready' && converts(row);

// ---- changing
function remember() {
  const settings = { destination: store.destination, formats: { ...store.remembered } };
  kitty.saveSettings(settings);
}
async function measureFree() {
  store.free = await kitty.freeSpace(store.destination);
  changed();
}
export async function begin() {
  const start: Start = await kitty.settings();
  store.destination = start.destination;
  store.remembered = start.formats;
  store.resultsFolder = start.resultsFolder;
  await measureFree();
}

export function added(result: ScanResult | null) {
  store.adding = false;
  if (result) {
    // Results of the last batch make way for new files; problems stay until they are dealt with.
    if (result.items.length && !store.rows.some(isBusy) && !store.rows.some((r) => r.state === 'ready')) remove(store.rows.filter((r) => r.state === 'done').map((r) => r.id));
    for (const item of result.items) {
      const row: Row = { ...item, to: null, state: 'ready', percent: null };
      store.rows.push(row);
      store.byId.set(row.id, row);
    }
    for (const [ending, n] of Object.entries(result.skipped)) store.skipped[ending] = (store.skipped[ending] ?? 0) + n;
    store.unreadable += result.unreadable;
    for (const kind of KINDS) {
      if (store.chosen.has(kind)) continue;
      const froms = store.rows.filter((r) => r.kind === kind).map((r) => r.from);
      if (froms.length) store.formats[kind] = suggest(kind, froms, store.remembered[kind]);
    }
    if (result.items.length) store.filter = 'all';
    void measureFree();
  }
  changed();
}
async function adding(what: Promise<ScanResult | null>) {
  store.adding = true;
  changed();
  added(await what.catch(() => null));
}
export const addDropped = (files: File[]) => adding(kitty.addDropped(files));
export const choose = (folder = false) => adding(kitty.choose(folder));
export function forgetSkipped() {
  store.skipped = {};
  store.unreadable = 0;
  changed();
}

export function setGroupFormat(kind: Kind, to: string) {
  store.formats[kind] = to;
  store.chosen.add(kind);
  store.remembered[kind] = to;
  for (const row of store.rows) if (row.kind === kind && row.state === 'ready') row.to = null;
  remember();
  changed();
}
export function setFormat(ids: Iterable<number>, to: string) {
  for (const id of ids) {
    const row = store.byId.get(id);
    if (!row || isBusy(row) || !canConvert(row.kind, row.from, to)) continue;
    Object.assign(row, { to, state: 'ready', percent: null, output: undefined, outputBytes: undefined, note: undefined, problem: undefined, locked: undefined });
  }
  changed();
}
export function setDestination(destination: Destination) {
  store.destination = destination;
  remember();
  void measureFree();
  changed();
}
export async function chooseDestination() {
  const path = await kitty.chooseDestination();
  if (path) setDestination({ mode: 'folder', path });
}

export function remove(ids: Iterable<number>) {
  const gone = new Set([...ids].filter((id) => store.byId.has(id) && !isBusy(store.byId.get(id)!)));
  if (!gone.size) return;
  store.rows = store.rows.filter((r) => !gone.has(r.id));
  for (const id of gone) for (const set of [store.byId, store.selected, store.batch]) set.delete(id);
  kitty.forget([...gone]);
  if (!store.rows.length) {
    store.chosen.clear();
    store.filter = 'all';
  }
  changed();
}
export function clear() {
  if (store.rows.some(isBusy)) return;
  store.skipped = {};
  store.unreadable = 0;
  remove(store.rows.map((r) => r.id));
  changed();
}

function start(rows: Row[], password?: string) {
  if (!rows.length) return;
  if (!store.rows.some(isBusy)) {
    store.batch.clear();
    store.worked = 0;
    store.since = Date.now();
    store.paused = false;
    speed = null;
  }
  // A wrong password must be told where it was typed, not somewhere down the whole list.
  const again = rows.every((r) => r.state === 'problem');
  for (const row of rows) {
    Object.assign(row, { again, state: 'waiting', percent: null, problem: undefined, note: undefined, locked: undefined, output: undefined, outputBytes: undefined });
    store.batch.add(row.id);
  }
  store.selected.clear();
  if (store.filter === 'problem' && !again) store.filter = 'all';
  kitty.start({ jobs: rows.map((r) => ({ id: r.id, to: targetOf(r), ...(password ? { password } : {}) })), destination: store.destination });
  changed();
}
export const convert = () => start(store.rows.filter(isReady));
export const retry = (rows: Row[]) => start(rows.filter((r) => r.state === 'problem' && !r.locked));
export const unlock = (rows: Row[], password: string) => start(rows, password);
export function setPaused(paused: boolean) {
  if (paused === store.paused) return;
  if (paused) store.worked += Date.now() - store.since;
  else store.since = Date.now();
  store.paused = paused;
  kitty.pause(paused);
  changed();
}
export const stop = () => kitty.stop();

function jobs(updates: JobUpdate[]) {
  for (const update of updates) {
    const row = store.byId.get(update.id);
    if (!row) continue;
    const { state, ...rest } = update;
    Object.assign(row, rest, { state: state === 'stopped' ? 'ready' : state });
  }
  if (!store.rows.some(isBusy)) {
    if (store.filter === 'problem' && !store.rows.some((r) => r.state === 'problem')) store.filter = 'all';
    void measureFree();
  }
  changed();
}
kitty.onJobs(jobs);
kitty.onAdded(added);

// ---- the whole batch
let speed: { at: number; done: number; perMs: number } | null = null;
export function batchProgress() {
  const rows = [...store.batch].map((id) => store.byId.get(id)).filter((r): r is Row => !!r);
  const over = rows.filter((r) => !isBusy(r)).length;
  const total = rows.reduce((n, r) => n + r.size, 0);
  const done = rows.reduce((n, r) => n + r.size * (r.state === 'waiting' ? 0 : r.state === 'working' ? (r.percent ?? 0) / 100 : 1), 0);
  const elapsed = store.worked + (store.paused ? 0 : Date.now() - store.since);
  // The recent speed counts most: a batch of small pictures and one long video changes pace on the way.
  if (!speed) speed = { at: elapsed, done, perMs: 0 };
  else if (elapsed - speed.at > 2000) {
    const now = Math.max(0, done - speed.done) / (elapsed - speed.at);
    speed = { at: elapsed, done, perMs: speed.perMs ? speed.perMs * 0.8 + now * 0.2 : done / elapsed };
  }
  const left = elapsed > 5000 && speed.perMs > 0 ? (total - done) / speed.perMs : null;
  return { count: rows.length, over, fraction: total ? done / total : 0, left };
}
