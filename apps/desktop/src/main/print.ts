/** Prints a web page to PDF with the app's own browser engine: no scripts, no network, only files in the page's own folder. */
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ConvertError } from '@converter/shared';

let count = 0;
export async function printPage(input: string, output: string): Promise<void> {
  const { BrowserWindow, session } = await import('electron');
  const own = session.fromPartition(`print-${process.pid}-${count++}`);
  const folder = path.dirname(path.resolve(input)) + path.sep;
  own.webRequest.onBeforeRequest((details, answer) => {
    const allowed = /^(data|blob):/.test(details.url) || (details.url.startsWith('file:') && fileURLToPath(details.url.split(/[?#]/)[0]!).startsWith(folder));
    answer({ cancel: !allowed });
  });
  own.setPermissionRequestHandler((_contents, _permission, answer) => answer(false));
  const win = new BrowserWindow({ show: false, width: 794, height: 1123, webPreferences: { session: own, javascript: false, sandbox: true, contextIsolation: true, nodeIntegration: false } });
  try {
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    await win.loadURL(pathToFileURL(input).href);
    const pdf = await win.webContents.printToPDF({ pageSize: 'A4', printBackground: true, preferCSSPageSize: true, generateTaggedPDF: true });
    await writeFile(output, pdf);
  } catch (err) {
    throw new ConvertError('ENGINE_FAILED', `The page could not be turned into a PDF: ${(err as Error).message}`);
  } finally {
    win.destroy();
  }
}
