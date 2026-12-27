/**
 * How ffmpeg is told to convert video and sound: one set of tables and arguments for both engines, the server's ffmpeg
 * (apps/server/src/engines/image/tools.ts) and the one that runs in the visitor's browser (apps/web/src/worker/media.worker.ts),
 * so that a file comes out the same wherever it was converted.
 */

/**
 * What ffmpeg writes for each audio output CloudConvert offers (the rest of the audio formats are only read): the encoders it needs, and the
 * arguments (the codec, its quality, the container). WAV, AIFF and FLAC keep every sample; the lossy ones get a quality that is hard to tell from
 * the original: MP3 variable bit rate 2 (about 190 kbit/s), AAC 192 kbit/s, WMA 192 kbit/s.
 */
export const AUDIO: Readonly<Record<string, { encoders: string[]; args: string[] }>> = {
  mp3: { encoders: ['libmp3lame'], args: ['-c:a', 'libmp3lame', '-q:a', '2'] },
  aac: { encoders: ['aac'], args: ['-c:a', 'aac', '-b:a', '192k', '-f', 'adts'] },
  m4a: { encoders: ['aac'], args: ['-c:a', 'aac', '-b:a', '192k', '-f', 'ipod'] },
  flac: { encoders: ['flac'], args: ['-c:a', 'flac'] },
  wav: { encoders: ['pcm_s16le'], args: ['-c:a', 'pcm_s16le', '-f', 'wav'] },
  aiff: { encoders: ['pcm_s16be'], args: ['-c:a', 'pcm_s16be', '-f', 'aiff'] },
  wma: { encoders: ['wmav2'], args: ['-c:a', 'wmav2', '-b:a', '192k', '-f', 'asf'] },
};

/**
 * What ffmpeg writes when it converts a video (not the animations the picture converter turns into video): the encoders it needs, the arguments (codec,
 * quality, container, with a preset made for speed: the worker has two cores and FREE_PLAN.maxRunSeconds), and `rate`, how many seconds of 1080p video at 30 frames
 * a second one job converts in a second with its two threads: three quarters of what was measured on the test bed (2 cores, 60 s of 8 Mbit/s 1080p30:
 * x264 veryfast 26 s, VP9 realtime 6 about 38 s, MPEG-4 13 s, WMV2 16 s, GIF 10 s, WebP 9 s), to leave room for a second job and for harder pictures.
 * The time a job needs is estimated from it before it starts.
 */
export const VIDEO: Readonly<Record<string, { encoders: string[]; args: string[]; rate: number; audio: string[] }>> = {
  mp4: { encoders: ['libx264', 'aac'], rate: 1.7, args: ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-f', 'mp4'], audio: ['-c:a', 'aac', '-b:a', '128k'] },
  mov: { encoders: ['libx264', 'aac'], rate: 1.7, args: ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p', '-f', 'mov'], audio: ['-c:a', 'aac', '-b:a', '128k'] },
  mkv: { encoders: ['libx264', 'aac'], rate: 1.7, args: ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p', '-f', 'matroska'], audio: ['-c:a', 'aac', '-b:a', '128k'] },
  flv: { encoders: ['libx264', 'aac'], rate: 1.7, args: ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p', '-f', 'flv'], audio: ['-c:a', 'aac', '-b:a', '128k'] },
  avi: { encoders: ['mpeg4', 'libmp3lame'], rate: 3.4, args: ['-c:v', 'mpeg4', '-q:v', '5', '-pix_fmt', 'yuv420p', '-f', 'avi'], audio: ['-c:a', 'libmp3lame', '-q:a', '4'] },
  wmv: { encoders: ['wmv2', 'wmav2'], rate: 2.7, args: ['-c:v', 'wmv2', '-b:v', '3M', '-pix_fmt', 'yuv420p', '-f', 'asf'], audio: ['-c:a', 'wmav2', '-b:a', '128k'] },
  webm: { encoders: ['libvpx-vp9', 'libopus'], rate: 1.2, args: ['-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', '33', '-deadline', 'realtime', '-cpu-used', '6', '-row-mt', '1', '-pix_fmt', 'yuv420p', '-f', 'webm'], audio: ['-c:a', 'libopus', '-b:a', '96k'] },
  gif: { encoders: ['gif'], rate: 4, args: ['-f', 'gif', '-loop', '0'], audio: [] },
  webp: { encoders: ['libwebp'], rate: 4.5, args: ['-c:v', 'libwebp', '-loop', '0', '-f', 'webp'], audio: [] },
};
/** How long a GIF or WebP made from a video may run: these hold every frame as a picture. */
export const MAX_ANIMATION_SECONDS = 30;

export interface VideoInfo { seconds: number | null; width: number; height: number; fps: number; video: boolean; audio: boolean; vcodec?: string; acodec?: string; pixFmt?: string; plain?: boolean; channels?: number }

/** The codecs each container can hold as they are, for a stream copy (see canCopyVideo). */
const COPYABLE: Record<string, { video: string[]; audio: string[] }> = {
  mkv: { video: ['h264', 'hevc', 'mpeg4', 'mpeg2video', 'mpeg1video', 'vp8', 'vp9', 'av1', 'msmpeg4v3'], audio: ['aac', 'mp3', 'mp2', 'ac3', 'eac3', 'opus', 'vorbis', 'flac'] },
  mov: { video: ['h264', 'hevc', 'mpeg4', 'mpeg2video'], audio: ['aac', 'mp3', 'mp2', 'ac3'] },
  mp4: { video: ['h264', 'hevc', 'mpeg4'], audio: ['aac', 'mp3', 'ac3'] },
  webm: { video: ['vp8', 'vp9', 'av1'], audio: ['opus', 'vorbis'] },
};

/** The readers ffmpeg may pick by itself when a file's name gives the wrong one: plain audio formats, none that opens other files. */
export const AUDIO_READERS = 'aac,mp3,mov,wav,flac,ogg,asf,aiff,ac3,eac3,amr,au,caf,voc,loas,matroska';

/** The demuxer ffmpeg is told to read each input with, whatever the file looks like: a text file called .mp4 must not become a playlist that names other files. */
export const DEMUXER: Readonly<Record<string, string>> = {
  mp4: 'mov', m4v: 'mov', mov: 'mov', '3gp': 'mov', '3g2': 'mov', '3gpp': 'mov', avi: 'avi', flv: 'flv', mkv: 'matroska', webm: 'matroska', mpg: 'mpeg', mpeg: 'mpeg', mod: 'mpeg', vob: 'mpeg', dat: 'mpeg',
  ts: 'mpegts', mts: 'mpegts', m2ts: 'mpegts', dv: 'dv', mxf: 'mxf', ogv: 'ogg', ogg: 'ogg', rm: 'rm', rmvb: 'rm', swf: 'swf', wmv: 'asf', dvr: 'asf',
  // audio
  mp3: 'mp3', wav: 'wav', flac: 'flac', aac: 'aac', m4a: 'mov', m4b: 'mov', oga: 'ogg', opus: 'ogg', weba: 'matroska', wma: 'asf', aiff: 'aiff', aif: 'aiff', aifc: 'aiff', ac3: 'ac3', amr: 'amr', au: 'au', caf: 'caf', voc: 'voc',
};

/**
 * Whether the first picture stream and sound can go into the target container as they are (no re-encoding, seconds instead of minutes): both codecs are ones
 * the container holds, the picture is already what a re-encode would make (progressive, square pixels, 4:2:0, at most 1920 wide) and the sound is at most stereo.
 */
export function canCopyVideo(to: string, info: VideoInfo, maxWidth = MAX_VIDEO_WIDTH): boolean {
  const ok = COPYABLE[to];
  if (!ok || !info.vcodec || !ok.video.includes(info.vcodec) || !info.plain) return false;
  if (info.width > maxWidth || info.height > maxWidth || info.width % 2 || info.height % 2) return false;
  if (info.pixFmt && !['yuv420p', 'yuvj420p'].includes(info.pixFmt)) return false;
  if (info.audio && (!info.acodec || !ok.audio.includes(info.acodec) || (info.channels ?? 2) > 2)) return false;
  return true;
}

/** The widest video the website makes. The desktop app has no such limit: it passes Infinity, and the picture keeps its size. */
export const MAX_VIDEO_WIDTH = 1920;

const reader = (from: string) => (DEMUXER[from] ? ['-f', DEMUXER[from]!] : []);

/**
 * Re-encodes a video, or makes an animated GIF or WebP of it: the first picture stream and the first sound, nothing else (no subtitles or data), at most
 * 1080p wide, deinterlaced where the picture says it is interlaced. `preset` replaces x264's: one thread in a browser needs a faster one.
 */
export function videoArgs(input: string, from: string, to: string, opts: { hasAudio: boolean; threads: number; preset?: string; maxWidth?: number }): string[] {
  const video = VIDEO[to]!;
  const maxWidth = opts.maxWidth ?? MAX_VIDEO_WIDTH;
  const width = Number.isFinite(maxWidth) ? `min(${maxWidth},iw)` : 'iw';
  const animated = to === 'gif' || to === 'webp';
  const square = 'scale=trunc(iw*sar/2)*2:trunc(ih/2)*2,setsar=1';
  const filter = animated
    ? `yadif=deint=interlaced,${square},fps=10,scale='min(480,iw)':-2:flags=lanczos${to === 'gif' ? ',split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=5' : ''}`
    : `yadif=deint=interlaced,${square},scale='trunc(${width}/2)*2':-2`;
  const codec = video.args.map((arg, i) => (opts.preset && video.args[i - 1] === '-preset' ? opts.preset : arg));
  return [
    ...reader(from),
    '-i', input,
    ...(animated ? ['-t', String(MAX_ANIMATION_SECONDS)] : []),
    '-map', '0:v:0', ...(!animated && opts.hasAudio ? ['-map', '0:a:0', '-ac', '2'] : ['-an']),
    '-sn', '-dn', '-map_metadata', '0',
    '-vf', filter, ...codec, ...(!animated && opts.hasAudio ? video.audio : []),
    '-threads', String(opts.threads),
  ];
}

/** The same streams in a new container (see canCopyVideo). */
export function videoCopyArgs(input: string, from: string, to: string, hasAudio: boolean): string[] {
  return [
    ...reader(from),
    '-i', input,
    '-map', '0:v:0', ...(hasAudio ? ['-map', '0:a:0'] : ['-an']),
    '-sn', '-dn', '-map_metadata', '0', '-c', 'copy',
    ...(to === 'mp4' ? ['-movflags', '+faststart'] : []),
    '-f', to === 'mkv' ? 'matroska' : to === 'mov' ? 'mov' : to,
  ];
}

/** The first sound of a file as an audio file: its tags kept, pictures and video left out. `readers`: how to read it, when not with the demuxer of its format. */
export function audioArgs(input: string, from: string, to: string, opts: { threads: number; readers?: string[] }): string[] {
  return [...(opts.readers ?? reader(from)), '-i', input, '-vn', '-map', '0:a:0', '-map_metadata', '0', ...AUDIO[to]!.args, '-threads', String(opts.threads)];
}

/** What to ask ffprobe for, and what its answer says of a video. */
export const PROBE_ENTRIES = 'format=duration:stream=codec_type,codec_name,pix_fmt,field_order,sample_aspect_ratio,channels,width,height,avg_frame_rate';

export function readVideoProbe(json: string): VideoInfo {
  const info = JSON.parse(json) as { format?: { duration?: string }; streams?: Array<{ codec_type?: string; codec_name?: string; pix_fmt?: string; field_order?: string; sample_aspect_ratio?: string; channels?: number; width?: number; height?: number; avg_frame_rate?: string }> };
  const v = info.streams?.find((s) => s.codec_type === 'video');
  const a = info.streams?.find((s) => s.codec_type === 'audio');
  const [num, den] = (v?.avg_frame_rate ?? '0/1').split('/').map(Number);
  const seconds = Number(info.format?.duration);
  return {
    seconds: Number.isFinite(seconds) && seconds > 0 ? seconds : null,
    width: v?.width ?? 0,
    height: v?.height ?? 0,
    fps: den ? Math.min(num! / den, 120) : 30,
    video: !!v,
    audio: !!a,
    vcodec: v?.codec_name,
    acodec: a?.codec_name,
    pixFmt: v?.pix_fmt,
    plain: !v || ((!v.field_order || ['progressive', 'unknown'].includes(v.field_order)) && (!v.sample_aspect_ratio || ['1:1', '0:1', 'N/A'].includes(v.sample_aspect_ratio))),
    channels: a?.channels,
  };
}
