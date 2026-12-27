import { chmod, lstat, readdir, rm } from 'node:fs/promises';
import path from 'node:path';

/**
 * rm -rf that also handles read-only directories extracted from archives
 * (e.g. ISO images store folders as 0555, which blocks deleting their contents).
 */
export async function removeTree(p: string): Promise<void> {
  try {
    await rm(p, { recursive: true, force: true });
  } catch {
    await makeOwnerWritable(p);
    await rm(p, { recursive: true, force: true });
  }
}

async function makeOwnerWritable(p: string): Promise<void> {
  const st = await lstat(p).catch(() => undefined);
  if (!st?.isDirectory()) return;
  await chmod(p, (st.mode & 0o7777) | 0o700).catch(() => {});
  for (const name of await readdir(p).catch(() => [])) await makeOwnerWritable(path.join(p, name));
}
