/** Video and sound, with ffmpeg: the same arguments as the website (media.ts in the shared package), but the picture keeps its full size. */
import { stat } from 'node:fs/promises';
import { AUDIO, AUDIO_READERS, DEMUXER, MAX_ANIMATION_SECONDS, PROBE_ENTRIES, audioArgs, canCopyVideo, readVideoProbe, videoArgs, videoCopyArgs, type VideoInfo } from '@converter/shared';
import type { Item } from '../types.ts';
import { DISK_FULL, needRoom } from './places.ts';
import { Problem, type Task } from './tool.ts';
import { tools } from './tools.ts';

const QUIET = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y'];
/** Only files, never an address named inside one. */
const LOCAL = ['-protocol_whitelist', 'file'];

async function probe(task: Task, file: string, from?: string): Promise<VideoInfo | null> {
  let json = '';
  const { code } = await task.run(tools.ffprobe, ['-v', 'error', ...LOCAL, '-of', 'json', ...(from && DEMUXER[from] ? ['-f', DEMUXER[from]!] : []), '-show_entries', PROBE_ENTRIES, '-i', file], { line: (l, out) => { if (out === 'out') json += l; } });
  if (code !== 0) return null;
  try {
    return readVideoProbe(json);
  } catch {
    return null;
  }
}

export async function convertMedia(task: Task, item: Item, to: string, part: string, dir: string, threads: number): Promise<{ note?: string }> {
  const { path: input, from } = item;
  const notes: string[] = [];
  const info = await probe(task, input, from);
  const animated = to === 'gif' || to === 'webp';
  const wanted = info?.seconds ? (animated ? Math.min(info.seconds, MAX_ANIMATION_SECONDS) : info.seconds) : null;

  const go = async (args: string[]) => {
    task.progress(wanted ? 0 : null);
    const { code, tail } = await task.run(tools.ffmpeg, [...QUIET, '-progress', 'pipe:1', '-stats_period', '0.3', ...LOCAL, ...args, part], {
      line: (line) => {
        const at = /^out_time_us=(\d+)/.exec(line);
        if (at && wanted) task.progress(Math.min(99, (Number(at[1]) / 1e6 / wanted) * 100));
      },
    });
    const made = await stat(part).then((s) => s.size, () => 0);
    const said = tail.filter((l) => !/^\w+=/.test(l)); // the progress lines are key=value
    if (said.some((l) => /No space left on device/i.test(l))) throw new Problem(DISK_FULL);
    return { ok: code === 0 && made > 0, said };
  };

  let result: { ok: boolean; said: string[] } = { ok: false, said: [] };
  if (AUDIO[to]) {
    if (info && !info.audio) throw new Problem('There is no sound in this file.');
    result = await go(audioArgs(input, from, to, { threads }));
    // The name says one sound format, the file is another: read it by what it is, among plain sound formats only.
    if (!result.ok) result = await go(audioArgs(input, from, to, { threads, readers: ['-format_whitelist', AUDIO_READERS] }));
  } else {
    if (info && !info.video) throw new Problem('There is no picture in this file, only sound. Choose MP3 or another sound format for it.');
    const hasAudio = info?.audio ?? true;
    if (animated && (info?.seconds ?? 0) > MAX_ANIMATION_SECONDS) notes.push(`Only the first ${MAX_ANIMATION_SECONDS} seconds were used.`);
    else if (info && !info.audio && !animated) notes.push('The video has no sound.');
    const copy = info && copyArgs(input, from, to, info);
    if (copy) {
      await needRoom(dir, item.size * 1.02);
      result = await go(copy);
    }
    if (!result.ok) result = await go(videoArgs(input, from, to, { hasAudio, threads, maxWidth: Infinity }));
  }
  if (!result.ok) {
    if (result.said.some((l) => /Invalid data found|matches no streams|does not contain any stream|moov atom not found|could not find codec/i.test(l)) || !info) throw new Problem('This file is damaged, or it isn’t what its name says.');
    throw new Problem('This file could not be converted. Another format may work.');
  }

  // A result that is made but wrong is worse than a failure: it is opened again and its length compared.
  const made = await probe(task, part);
  if (!made || (AUDIO[to] ? !made.audio : !made.video && !animated)) throw new Problem('The result could not be opened again, so it was thrown away. Another format may work.');
  if (wanted && made.seconds && made.seconds < wanted * 0.95 - 1) notes.push(`The result is ${clock(made.seconds)} long, the original says ${clock(wanted)}. The original may be damaged.`);
  return { note: notes.join(' ') || undefined };
}

/**
 * When the picture can go into the new file as it is, a film takes seconds instead of an hour and loses nothing. More often than on the
 * website: sound the new file can't hold well is made into AAC by itself, and 10-bit HEVC (every recent phone) is kept. MP4 and MOV must
 * play everywhere, so only H.264 and HEVC are copied into them.
 */
export function copyArgs(input: string, from: string, to: string, info: VideoInfo): string[] | null {
  const apple = to === 'mp4' || to === 'mov';
  if (apple && !['h264', 'hevc'].includes(info.vcodec ?? '')) return null;
  const keepSound = !info.audio || (apple ? info.acodec === 'aac' : canCopyVideo(to, { ...info, channels: 2 }, Infinity));
  const picture = { ...info, ...(info.vcodec === 'hevc' ? { pixFmt: undefined } : {}), ...(to === 'webm' ? {} : { acodec: 'aac', channels: 2 }) };
  if (!canCopyVideo(to, picture, Infinity)) return null;
  return [
    ...videoCopyArgs(input, from, to, info.audio),
    ...(keepSound ? [] : ['-c:a', 'aac', '-b:a', (info.channels ?? 2) > 2 ? '384k' : '192k']),
    // QuickTime opens HEVC only under this name.
    ...(info.vcodec === 'hevc' && apple ? ['-tag:v', 'hvc1'] : []),
  ];
}

function clock(seconds: number): string {
  const s = Math.round(seconds);
  const parts = [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60];
  return (parts[0] ? parts : parts.slice(1)).map((n, i) => (i ? String(n).padStart(2, '0') : String(n))).join(':');
}
