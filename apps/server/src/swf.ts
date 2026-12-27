import { open } from 'node:fs/promises';
import { inflateSync } from 'node:zlib';

/**
 * What a Flash (SWF) file carries, read from its tag list (ERR-0173). ffmpeg converts only the video and the streamed sound inside
 * a SWF; an animation drawn by Flash Player from shapes has neither, yet ffmpeg may still report a stream (from the pictures inside)
 * and then fail with a technical error. Reading the tags says it plainly first. Only the tag headers are read: nothing is played.
 */

const DEFINE_VIDEO_STREAM = 60;
const VIDEO_FRAME = 61;
const SOUND_STREAM_BLOCK = 19;
const DEFINE_SPRITE = 39;
/** A SWF bigger than this unpacked is not scanned (the scan holds it in memory); ffmpeg decides as before. */
const MAX_UNPACKED = 256 * 1024 * 1024;

export interface SwfContent {
  video: boolean;
  sound: boolean;
}

/** The video and streamed sound in a SWF's bytes; null when it can't be told (LZMA "ZWS" files, damage, too big). */
export function swfContent(file: Buffer): SwfContent | null {
  const sig = file.subarray(0, 3).toString('latin1');
  if (file.length < 9 || (sig !== 'FWS' && sig !== 'CWS')) return null;
  const declared = file.readUInt32LE(4);
  if (declared > MAX_UNPACKED) return null;
  let body: Buffer;
  try {
    body = sig === 'CWS' ? inflateSync(file.subarray(8), { maxOutputLength: MAX_UNPACKED }) : file.subarray(8);
  } catch {
    return null;
  }
  if (body.length < 1) return null;
  // The header: a RECT (5 bits for the field size, then four fields), frame rate (2 bytes), frame count (2 bytes).
  const nbits = body[0]! >> 3;
  const start = Math.ceil((5 + 4 * nbits) / 8) + 4;
  const found: SwfContent = { video: false, sound: false };
  const walk = (from: number, to: number, depth: number): boolean => {
    let pos = from;
    while (pos + 2 <= to) {
      const head = body.readUInt16LE(pos);
      pos += 2;
      const code = head >> 6;
      let len = head & 0x3f;
      if (len === 0x3f) {
        if (pos + 4 > to) return false;
        len = body.readUInt32LE(pos);
        pos += 4;
      }
      if (pos + len > to) return false;
      if (code === DEFINE_VIDEO_STREAM || code === VIDEO_FRAME) found.video = true;
      if (code === SOUND_STREAM_BLOCK) found.sound = true;
      // A sprite (movie clip) has a timeline of its own, which can hold video frames and streamed sound too.
      if (code === DEFINE_SPRITE && depth < 8 && len > 4 && !walk(pos + 4, pos + len, depth + 1)) return false;
      if (code === 0 && depth === 0) return true;
      pos += len;
    }
    return true;
  };
  return walk(start, body.length, 0) ? found : null;
}

/** swfContent of a file on disk. */
export async function readSwfContent(file: string): Promise<SwfContent | null> {
  const fh = await open(file, 'r');
  try {
    const { size } = await fh.stat();
    if (size > MAX_UNPACKED) return null;
    const buf = Buffer.alloc(size);
    await fh.read(buf, 0, size, 0);
    return swfContent(buf);
  } finally {
    await fh.close();
  }
}
