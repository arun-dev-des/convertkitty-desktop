/** Fetches the programs that ship inside the app, for both kinds of Mac and for Windows, and refuses anything but these exact files. */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const FFMPEG = 'https://ffmpeg.martin-riedl.de/download/macos';
const SEVEN = 'https://github.com/ip7z/7zip/releases/download/26.06';
const WANTED: Record<string, Array<{ file: string; url: string; sha256: string }>> = {
  'darwin-x64': [
    { file: 'ffmpeg', url: `${FFMPEG}/amd64/1795212433_9.1/ffmpeg.zip`, sha256: '35b3d82cccc2c1d644d49d15f5e57eb913a08ef68f798042c90eecec62c51f1e' },
    { file: 'ffprobe', url: `${FFMPEG}/amd64/1795212433_9.1/ffprobe.zip`, sha256: '41ca7b7cba7992e33f1da3f1bf54db8ec103a4d387b1bfac3162062e8b1074ad' },
    { file: '7zz', url: `${SEVEN}/7z2606-mac-x64.tar.xz`, sha256: '3af68b124052da7fc2a246c96b0bea6a68bfee389baa788f4cead1a133445586' },
  ],
  'darwin-arm64': [
    { file: 'ffmpeg', url: `${FFMPEG}/arm64/1795207104_9.1/ffmpeg.zip`, sha256: '1f66e9a690a7f1c9e60b012379f8869c11818d1797f45b21dbb2f2564ba61ae1' },
    { file: 'ffprobe', url: `${FFMPEG}/arm64/1795207104_9.1/ffprobe.zip`, sha256: '6ef2df5f575042923a28537ab37adf936f28bf3e7b85de23a1447ed447ec1dbd' },
    { file: '7zz', url: `${SEVEN}/7z2606-mac.tar.xz`, sha256: 'b6f17920b4240940461dac8ef4009891881ac44d2a5ead625ede2ec8472185dd' },
  ],
  'win32-x64': [
    { file: 'ffmpeg.exe', url: 'https://github.com/GyanD/codexffmpeg/releases/download/9.1/ffmpeg-9.1-essentials_build.7z', sha256: '835b9a733445ba7a56a37a26cf7bde84e2f3ce7da2a8ec984276bb2abb1b922c' },
    { file: 'ffprobe.exe', url: 'https://github.com/GyanD/codexffmpeg/releases/download/9.1/ffmpeg-9.1-essentials_build.7z', sha256: '835b9a733445ba7a56a37a26cf7bde84e2f3ce7da2a8ec984276bb2abb1b922c' },
    { file: '7z.exe', url: `${SEVEN}/7z2606-x64.exe`, sha256: '9b697f65ecc2d9b0152f5ee96d72dde522a7827690349d9307935dacf40f42ec' },
    { file: '7z.dll', url: `${SEVEN}/7z2606-x64.exe`, sha256: '9b697f65ecc2d9b0152f5ee96d72dde522a7827690349d9307935dacf40f42ec' },
  ],
};

const root = path.join(import.meta.dirname, '..', 'tools');
await Promise.all(
  Object.entries(WANTED).flatMap(([system, files]) =>
    files.map(async ({ file, url, sha256 }) => {
      const target = path.join(root, system, file);
      if (existsSync(target)) return;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${url}: ${res.status}`);
      const bytes = Buffer.from(await res.arrayBuffer());
      const got = createHash('sha256').update(bytes).digest('hex');
      if (got !== sha256) throw new Error(`${url} is not the file expected (${got})`);
      const dir = mkdtempSync(path.join(os.tmpdir(), 'kitty-tool-'));
      const packed = path.join(dir, path.basename(url));
      writeFileSync(packed, bytes);
      // Windows' come as 7-Zip archives and installers, which this computer's own 7-Zip opens.
      if (system === 'win32-x64') execFileSync(path.join(root, `${process.platform}-${process.arch}`, '7zz'), ['e', '-y', `-o${dir}`, packed, '-r', file], { stdio: 'ignore' });
      else execFileSync('tar', ['-xf', packed, '-C', dir, file]);
      mkdirSync(path.dirname(target), { recursive: true });
      chmodSync(path.join(dir, file), 0o755);
      renameSync(path.join(dir, file), target);
      rmSync(dir, { recursive: true });
      console.log(system, file);
    }),
  ),
);
