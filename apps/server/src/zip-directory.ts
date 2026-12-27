import { open } from 'node:fs/promises';

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const ZIP64_LOCATOR = 0x07064b50;

/**
 * The entries of a ZIP file (name and unpacked size), read from its central directory only, so it is quick for any size of file.
 * Null when the file is not a ZIP or its directory can't be read. ZIP64 is understood.
 */
export async function zipDirectory(file: string): Promise<Array<{ name: string; unpacked: number }> | null> {
  const fh = await open(file, 'r');
  try {
    const { size } = await fh.stat();
    if (size < 22) return null;
    // The end record is in the last 22 bytes plus a comment of up to 64 KiB.
    const tailLength = Math.min(size, 22 + 0xffff + 20);
    const tail = Buffer.alloc(tailLength);
    await fh.read(tail, 0, tailLength, size - tailLength);
    let end = -1;
    for (let i = tailLength - 22; i >= 0; i--) {
      if (tail.readUInt32LE(i) === EOCD) {
        end = i;
        break;
      }
    }
    if (end < 0) return null;
    let entries = tail.readUInt16LE(end + 10);
    let dirSize = tail.readUInt32LE(end + 12);
    let dirOffset = tail.readUInt32LE(end + 16);
    if (end >= 20 && tail.readUInt32LE(end - 20) === ZIP64_LOCATOR) {
      // ZIP64: the real directory figures are in the ZIP64 end record the locator points to.
      const record = Buffer.alloc(56);
      await fh.read(record, 0, 56, Number(tail.readBigUInt64LE(end - 20 + 8)));
      entries = Number(record.readBigUInt64LE(32));
      dirSize = Number(record.readBigUInt64LE(40));
      dirOffset = Number(record.readBigUInt64LE(48));
    }
    if (dirSize <= 0 || dirSize > 64 * 1024 * 1024 || dirOffset + dirSize > size) return null;
    const dir = Buffer.alloc(dirSize);
    await fh.read(dir, 0, dirSize, dirOffset);
    const found: Array<{ name: string; unpacked: number }> = [];
    for (let at = 0, n = 0; n < entries && at + 46 <= dir.length && dir.readUInt32LE(at) === CENTRAL; n++) {
      const nameLength = dir.readUInt16LE(at + 28);
      const extraLength = dir.readUInt16LE(at + 30);
      const commentLength = dir.readUInt16LE(at + 32);
      const name = dir.toString('latin1', at + 46, at + 46 + nameLength);
      let unpacked = dir.readUInt32LE(at + 24);
      if (unpacked === 0xffffffff) {
        // The real size is the first field of the ZIP64 extra block.
        const extra = dir.subarray(at + 46 + nameLength, at + 46 + nameLength + extraLength);
        for (let e = 0; e + 4 <= extra.length; ) {
          const id = extra.readUInt16LE(e);
          const length = extra.readUInt16LE(e + 2);
          if (id === 0x0001 && length >= 8) {
            unpacked = Number(extra.readBigUInt64LE(e + 4));
            break;
          }
          e += 4 + length;
        }
      }
      found.push({ name, unpacked });
      at += 46 + nameLength + extraLength + commentLength;
    }
    return found;
  } finally {
    await fh.close();
  }
}

