/** The app: its window, its menu, and what the window may ask for. The window itself has no access to files or the network. */
import { BrowserWindow, Menu, Notification, app, dialog, ipcMain, nativeImage, nativeTheme, powerSaveBlocker, session, shell, type MenuItemConstructorOptions, type WebContents } from 'electron';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Destination, Item, JobUpdate, ScanResult, Settings, Start, StartRequest } from '../types.ts';
import { Unfinished, freeBytes, removeOldWork } from './places.ts';
import { Queue } from './queue.ts';
import { scan } from './scan.ts';

const here = import.meta.dirname;
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
const resultsFolder = () => path.join(app.getPath('downloads'), 'ConvertKitty');

let win: BrowserWindow | null = null;
/** Every file the person added: the window names files by number, so it can never ask for one that wasn't added. */
const items = new Map<number, Item>();
const outputs = new Map<number, string>();
const states = new Map<number, JobUpdate>();
let batch: number[] = [];
let sleepBlock: number | undefined;

const send = (channel: string, value: unknown) => {
  if (win && !win.isDestroyed()) win.webContents.send(channel, value);
};

// ---- progress, gathered so that a thousand small files don't flood the window
let pending = new Map<number, JobUpdate>();
let timer: NodeJS.Timeout | undefined;
function flush() {
  clearTimeout(timer);
  timer = undefined;
  if (pending.size) send('jobs', [...pending.values()]);
  pending = new Map();
  if (!queue.busy) return;
  const total = batch.reduce((n, id) => n + (items.get(id)?.size ?? 0), 0);
  const done = batch.reduce((n, id) => {
    const s = states.get(id);
    return n + (items.get(id)?.size ?? 0) * (!s || s.state === 'waiting' ? 0 : s.state === 'working' ? (s.percent ?? 0) / 100 : 1);
  }, 0);
  win?.setProgressBar(total ? Math.max(0.01, done / total) : 2);
}
const unfinished = new Unfinished(path.join(app.getPath('userData'), 'unfinished'));
const queue = new Queue({
  unfinished,
  fallback: resultsFolder(),
  tell(update) {
    pending.set(update.id, { ...pending.get(update.id), ...update });
    states.set(update.id, update);
    if (update.output) outputs.set(update.id, update.output);
    timer ??= setTimeout(flush, 120);
  },
  idle() {
    flush();
    win?.setProgressBar(-1);
    if (sleepBlock !== undefined) powerSaveBlocker.stop(sleepBlock);
    sleepBlock = undefined;
    const ended = batch.map((id) => states.get(id)?.state);
    batch = [];
    const saved = ended.filter((s) => s === 'done').length;
    const problems = ended.filter((s) => s === 'problem').length;
    send('command', 'finished');
    if (win?.isFocused() || saved + problems === 0) return;
    const body = `${saved} ${saved === 1 ? 'file' : 'files'} saved${problems ? `, ${problems} ${problems === 1 ? 'problem' : 'problems'}` : ''}.`;
    const note = new Notification({ title: problems && !saved ? 'Nothing could be converted' : 'Your files are ready', body });
    note.on('click', () => win?.show());
    note.show();
    app.dock?.bounce('informational');
  },
});

// ---- adding files
async function add(paths: string[]): Promise<ScanResult> {
  const result = await scan(paths, new Set([...items.values()].map((i) => i.path)));
  for (const item of result.items) items.set(item.id, item);
  return result;
}
async function choose(folder = false): Promise<ScanResult | null> {
  // Only the Mac can ask for files and folders in one window.
  const what: Array<'openFile' | 'openDirectory'> = process.platform === 'darwin' ? ['openFile', 'openDirectory'] : [folder ? 'openDirectory' : 'openFile'];
  const picked = await dialog.showOpenDialog(win!, { buttonLabel: 'Add', message: 'Choose files or whole folders', properties: [...what, 'multiSelections'] });
  return picked.canceled ? null : add(picked.filePaths);
}

// Files dropped on the Dock icon, or opened with ConvertKitty from the Finder. They can come before the window is ready.
let early: string[] = [];
let ready = false;
/** On Windows, files opened with ConvertKitty come as words on its command line. */
function fromCommandLine(argv: string[], cwd: string) {
  if (process.platform !== 'win32') return;
  early.push(...argv.slice(app.isPackaged ? 1 : 2).filter((a) => !a.startsWith('-')).map((a) => path.resolve(cwd, a)).filter((a) => existsSync(a)));
  if (ready) sendEarly();
}
let gather: NodeJS.Timeout | undefined;
app.on('open-file', (event, file) => {
  event.preventDefault();
  early.push(file);
  if (ready) sendEarly();
});
function sendEarly() {
  clearTimeout(gather);
  gather = setTimeout(async () => {
    const paths = early.splice(0);
    if (!paths.length) return;
    if (!win) createWindow();
    send('added', await add(paths));
  }, 150);
}

// ---- what the window may ask
function only(sender: WebContents) {
  if (sender !== win?.webContents) throw new Error('Not the app’s window');
}
const handle = <A extends unknown[], R>(name: string, fn: (...args: A) => R) => ipcMain.handle(name, (event, ...args) => (only(event.sender), fn(...(args as A))));
const listen = <A extends unknown[]>(name: string, fn: (...args: A) => void) => ipcMain.on(name, (event, ...args) => (only(event.sender), fn(...(args as A))));

function readSettings(): Settings {
  const usual: Settings = { destination: { mode: 'beside' }, formats: {} };
  try {
    const saved = { ...usual, ...(JSON.parse(readFileSync(settingsFile(), 'utf8')) as Settings) };
    if (saved.destination.mode === 'folder' && !existsSync(saved.destination.path)) saved.destination = usual.destination;
    return saved;
  } catch {
    return usual;
  }
}

handle('settings', (): Start => ({ ...readSettings(), resultsFolder: resultsFolder() }));
listen('save-settings', (settings: Settings) => writeFileSync(settingsFile(), JSON.stringify(settings)));
handle('add', (paths: string[]) => add(paths.filter((p) => typeof p === 'string' && p)));
handle('choose', choose);
handle('choose-destination', async () => {
  const picked = await dialog.showOpenDialog(win!, { buttonLabel: 'Save Here', message: 'Choose where converted files are saved', properties: ['openDirectory', 'createDirectory'] });
  return picked.canceled ? null : picked.filePaths[0]!;
});
handle('free-space', (d: Destination) => freeBytes(d.mode === 'folder' ? d.path : app.getPath('home')));
handle('thumbnail', async (id: number) => {
  const item = items.get(id);
  const file = outputs.get(id) ?? item?.path;
  if (!item || !file || process.platform === 'linux') return null;
  try {
    const picture = item.kind === 'archive' || item.kind === 'audio' ? await app.getFileIcon(file, { size: 'normal' }) : await nativeImage.createThumbnailFromPath(file, { width: 76, height: 76 });
    return picture.isEmpty() ? null : picture.toDataURL();
  } catch {
    return null;
  }
});
listen('start', ({ jobs, destination }: StartRequest) => {
  const known = jobs.flatMap((j) => (items.has(j.id) ? [{ item: items.get(j.id)!, to: j.to, password: j.password, destination }] : []));
  if (!known.length) return;
  batch = [...new Set([...batch, ...known.map((j) => j.item.id)])];
  sleepBlock ??= powerSaveBlocker.start('prevent-app-suspension');
  queue.add(known);
});
listen('pause', (paused: boolean) => queue.pause(paused));
listen('stop', () => void queue.stop());
listen('forget', (ids: number[]) => {
  for (const id of ids) for (const map of [items, outputs, states]) map.delete(id);
});
const place = (id: number) => outputs.get(id) ?? items.get(id)?.path;
listen('show', (ids: number[]) => {
  const place_ = ids.map(place).find((p) => p && existsSync(p));
  if (place_) shell.showItemInFolder(place_);
});
listen('open', (id: number) => {
  const p = place(id);
  if (p) void shell.openPath(p);
});
listen('preview', (id: number) => {
  const p = place(id);
  if (!p) return;
  if (process.platform === 'darwin') win?.previewFile(p);
  else void shell.openPath(p); // Windows has no quick look
});
ipcMain.on('drag-out', async (event, ids: number[]) => {
  only(event.sender);
  const files = ids.map((id) => outputs.get(id)).filter((p): p is string => !!p && existsSync(p));
  if (files.length) event.sender.startDrag({ file: files[0]!, files, icon: await app.getFileIcon(files[0]!, { size: 'normal' }) });
});

// ---- the window
function createWindow() {
  win = new BrowserWindow({
    width: 1000,
    height: 700,
    minWidth: 720,
    minHeight: 480,
    show: false,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    trafficLightPosition: { x: 18, y: 19 },
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#19191b' : '#f7f7f7',
    webPreferences: { preload: path.join(here, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
  });
  win.once('ready-to-show', () => win?.show());
  win.webContents.on('did-finish-load', () => {
    ready = true;
    sendEarly();
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  win.on('close', (event) => {
    if (!queue.busy || !askBeforeStopping()) return;
    event.preventDefault();
  });
  win.on('closed', () => (win = null));
  void win.loadFile(path.join(here, 'window', 'index.html'));
}

/** True when the person would rather keep going. */
function askBeforeStopping(): boolean {
  const answer = dialog.showMessageBoxSync(win!, { type: 'question', message: 'Stop converting?', detail: 'Files that are finished stay where they were saved. The rest won’t be converted.', buttons: ['Keep Converting', 'Stop'], defaultId: 0, cancelId: 0 });
  return answer === 0;
}

let quitting = false;
app.on('before-quit', (event) => {
  if (quitting || !queue.busy) return;
  event.preventDefault();
  if (win && askBeforeStopping()) return;
  quitting = true;
  void queue.stop().finally(() => app.quit());
});
app.on('window-all-closed', () => {
  if (test < 0) app.quit();
});
app.on('activate', () => {
  if (!win && ready) createWindow();
});

function menu() {
  const mac = process.platform === 'darwin';
  const command = (label: string, name: string, accelerator?: string): MenuItemConstructorOptions => ({ label, accelerator, click: () => send('command', name) });
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(mac ? [{ role: 'appMenu' } as MenuItemConstructorOptions] : []),
      { label: 'File', submenu: [...(mac ? [command('Add Files or Folders…', 'add', 'CmdOrCtrl+O')] : [command('Add Files…', 'add', 'CmdOrCtrl+O'), command('Add a Folder…', 'add-folder', 'CmdOrCtrl+Shift+O')]), command('Convert', 'convert', 'CmdOrCtrl+Return'), { type: 'separator' }, command(`Show Results in ${mac ? 'Finder' : 'File Explorer'}`, 'reveal', 'CmdOrCtrl+R'), command('Clear List', 'clear', 'CmdOrCtrl+Shift+Backspace'), { type: 'separator' }, { role: mac ? 'close' : 'quit' }] },
      { role: 'editMenu' },
      { label: 'View', submenu: [{ role: 'togglefullscreen' }, ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' } as MenuItemConstructorOptions])] },
      { role: 'windowMenu' },
      { role: 'help', submenu: [{ label: 'Licences', click: () => void shell.openPath(path.join(app.isPackaged ? process.resourcesPath : path.join(here, '../build'), 'NOTICE.txt')) }] },
    ]),
  );
}

const test = process.argv.indexOf('--self-test');
if (test > 0) {
  app.dock?.hide();
  void app.whenReady().then(async () => {
    await (await import('./selftest.ts')).selfTest(process.argv[test + 1]!, process.argv[test + 2]!);
    app.exit(0);
  });
} else if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', (_event, argv, cwd) => {
    if (win?.isMinimized()) win.restore();
    win?.show();
    win?.focus();
    fromCommandLine(argv, cwd);
  });
  app.setAppUserModelId('com.convertkitty.desktop'); // Windows shows no messages without it
  fromCommandLine(process.argv, process.cwd());
  void app.whenReady().then(() => {
    // The promise "nothing is uploaded", enforced: the window can load its own files and nothing else.
    session.defaultSession.webRequest.onBeforeRequest((details, answer) => answer({ cancel: !/^(file|data|blob|devtools):/.test(details.url) }));
    session.defaultSession.setPermissionRequestHandler((_contents, _permission, answer) => answer(false));
    menu();
    void removeOldWork();
    void unfinished.removeOld().finally(createWindow);
  });
}
