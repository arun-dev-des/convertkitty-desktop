/** The converters as the app runs them, on real files. Needs `npm run tools` and `npm run build` first; skipped without them. */
import { execFileSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Destination, JobUpdate, ScanResult } from '../src/types.ts';

const here = path.join(import.meta.dirname, '..');
process.env.CONVERTKITTY_DESKTOP = here;
process.env.CONVERTKITTY_DIST = path.join(here, 'dist');
const fixtures = path.join(here, '../../fixtures');
const able = existsSync(path.join(here, 'dist/picture-worker.js')) && existsSync(path.join(here, `tools/${process.platform}-${process.arch}/ffmpeg`)) && existsSync(path.join(fixtures, 'generated/tree.zip'));

describe.skipIf(!able)('a batch', () => {
  let dir: string;
  let Queue: typeof import('../src/main/queue.ts').Queue;
  let scan: typeof import('../src/main/scan.ts').scan;
  let tools: typeof import('../src/main/tools.ts').tools;
  const ff = (...args: string[]) => execFileSync(tools.ffmpeg, ['-v', 'error', '-y', ...args]);

  beforeAll(async () => {
    ({ Queue } = await import('../src/main/queue.ts'));
    ({ scan } = await import('../src/main/scan.ts'));
    ({ tools } = await import('../src/main/tools.ts'));
    dir = mkdtempSync(path.join(os.tmpdir(), 'kitty-test-'));
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  const folder = (name: string) => {
    const full = path.join(dir, name);
    mkdirSync(full, { recursive: true });
    return full;
  };
  async function run(found: ScanResult, to: (name: string) => string, destination: Destination = { mode: 'beside' }, passwords: Record<string, string> = {}) {
    const last = new Map<number, JobUpdate>();
    await new Promise<void>((done) => {
      const queue = new Queue({ fallback: path.join(dir, 'Downloads/ConvertKitty'), tell: (u) => last.set(u.id, u), idle: done });
      queue.add(found.items.map((item) => ({ item, to: to(item.name), destination, password: passwords[item.name] })));
    });
    return Object.fromEntries(found.items.map((i) => [i.name, last.get(i.id)!]));
  }
  const listing = (file: string) => execFileSync(tools.sevenzip, ['l', '-slt', '-psecret', file], { encoding: 'utf8' });

  it('converts a dropped folder into another folder, keeping its shape, and leaves the originals alone', async () => {
    const trip = folder('Trip');
    mkdirSync(path.join(trip, 'day 1/.hidden'), { recursive: true });
    cpSync(path.join(fixtures, 'images/sample.heic'), path.join(trip, 'day 1/IMG 1.HEIC'));
    ff('-f', 'lavfi', '-i', 'testsrc=s=320x240:d=1', '-frames:v', '1', path.join(trip, 'day 1/IMG 1.png'));
    writeFileSync(path.join(trip, 'day 1/.hidden/x.png'), 'no');
    writeFileSync(path.join(trip, 'notes.exe'), 'no');
    writeFileSync(path.join(trip, 'code.ts'), 'export const a = 1;');
    const before = statSync(path.join(trip, 'day 1/IMG 1.HEIC'));
    const found = await scan([trip]);
    expect(found.items.map((i) => i.name)).toEqual(['IMG 1.HEIC', 'IMG 1.png']);
    expect(found.skipped).toEqual({ '.exe': 1, '.ts': 1 });
    const out = folder('out');
    const res = await run(found, () => 'jpg', { mode: 'folder', path: out });
    expect(Object.values(res).map((r) => r.state)).toEqual(['done', 'done']);
    // Two originals with the same name become two files.
    expect(readdirSync(path.join(out, 'Trip/day 1')).sort()).toEqual(['IMG 1 (2).jpg', 'IMG 1.jpg']);
    for (const name of readdirSync(path.join(out, 'Trip/day 1'))) expect(readFileSync(path.join(out, 'Trip/day 1', name)).subarray(0, 2).toString('hex')).toBe('ffd8');
    expect(statSync(path.join(trip, 'day 1/IMG 1.HEIC'))).toMatchObject({ size: before.size, mtimeMs: before.mtimeMs });
  }, 60_000);

  it('never overwrites, and one bad file does not stop the others', async () => {
    const d = folder('mixed');
    writeFileSync(path.join(d, 'good.mp3'), 'already here');
    ff('-f', 'lavfi', '-i', 'sine=d=2', path.join(d, 'good.wav'));
    writeFileSync(path.join(d, 'broken.wav'), 'this is not sound');
    writeFileSync(path.join(d, 'broken.png'), 'this is not a picture');
    const found = await scan([path.join(d, 'good.wav'), path.join(d, 'broken.wav'), path.join(d, 'broken.png')]);
    const res = await run(found, (n) => (n.endsWith('.png') ? 'jpg' : 'mp3'));
    expect(res['good.wav']).toMatchObject({ state: 'done', output: path.join(d, 'good (2).mp3') });
    expect(res['broken.wav']!.state).toBe('problem');
    expect(res['broken.png']!.state).toBe('problem');
    expect(readFileSync(path.join(d, 'good.mp3'), 'utf8')).toBe('already here');
    // Nothing half-made is left behind.
    expect(readdirSync(d).sort()).toEqual(['broken.png', 'broken.wav', 'good (2).mp3', 'good.mp3', 'good.wav']);
  }, 60_000);

  it('makes videos at their full size, sound from a video, and an animation', async () => {
    const d = folder('video');
    ff('-f', 'lavfi', '-i', 'testsrc2=s=3840x2160:d=1:r=25', '-f', 'lavfi', '-i', 'sine=d=1', '-c:v', 'mpeg4', '-shortest', path.join(d, 'big.avi'));
    ff('-f', 'lavfi', '-i', 'testsrc2=s=352x288:d=3:r=25', '-f', 'lavfi', '-i', 'sine=d=3', '-c:v', 'mpeg1video', '-c:a', 'mp2', '-ar', '44100', '-f', 'vcd', path.join(d, 'AVSEQ01.DAT'));
    // A film with surround sound: its picture is kept as it is, its sound made into AAC.
    ff('-f', 'lavfi', '-i', 'testsrc2=s=1280x720:d=2:r=25', '-f', 'lavfi', '-i', 'anullsrc=cl=5.1:d=2', '-pix_fmt', 'yuv420p10le', '-c:v', 'libx265', '-x265-params', 'log-level=error', '-c:a', 'ac3', '-t', '2', path.join(d, 'film.mkv'));
    cpSync(path.join(d, 'AVSEQ01.DAT'), path.join(d, 'loop.dat'));
    cpSync(path.join(d, 'AVSEQ01.DAT'), path.join(d, 'song.dat'));
    const res = await run(await scan([d]), (n) => ({ 'loop.dat': 'gif', 'song.dat': 'mp3' })[n] ?? 'mp4');
    expect(Object.values(res).map((r) => r.state)).toEqual(['done', 'done', 'done', 'done', 'done']);
    const inside = (name: string) => execFileSync(tools.ffprobe, ['-v', 'error', '-show_entries', 'stream=codec_name,width,height,channels,codec_tag_string', '-of', 'csv=p=0', path.join(d, name)], { encoding: 'utf8' });
    expect(inside('big.mp4')).toContain('h264,avc1,3840,2160');
    expect(inside('film.mp4')).toMatch(/hevc,hvc1,1280,720[\s\S]*aac,mp4a,6/);
    expect(readFileSync(path.join(d, 'loop.gif')).subarray(0, 3).toString()).toBe('GIF');
  }, 90_000);

  it('repacks and unpacks archives, and refuses harmful ones', async () => {
    const d = folder('archives');
    for (const name of ['tree.tar.gz', 'tree.7z', 'evil-slip.zip', 'evil-symlink.tar', 'corrupt.7z', 'secret.7z', 'secret-entries.zip', 'a.txt.gz']) cpSync(path.join(fixtures, 'generated', name), path.join(d, name));
    cpSync(path.join(fixtures, 'legacy/rar5-solid.rar'), path.join(d, 'old.rar'));
    const found = await scan([d]);
    const to = (n: string) => (n === 'tree.7z' ? 'folder' : n.endsWith('.zip') ? '7z' : 'zip');
    const res = await run(found, to);
    const state = Object.fromEntries(Object.entries(res).map(([n, r]) => [n, r.locked ? 'locked' : r.state]));
    expect(state).toMatchObject({ 'tree.tar.gz': 'done', 'tree.7z': 'done', 'old.rar': 'done', 'a.txt.gz': 'done', 'corrupt.7z': 'problem', 'evil-slip.zip': 'problem', 'secret.7z': 'locked', 'secret-entries.zip': 'locked' });
    const original = listing(path.join(d, 'tree.7z')).match(/^Path = .+/gm)!.length;
    expect(listing(path.join(d, 'tree.zip')).match(/^Path = .+/gm)!.length).toBeGreaterThanOrEqual(original - 1);
    expect(statSync(path.join(d, 'tree')).isDirectory()).toBe(true);
    expect(listing(path.join(d, 'a.txt.zip'))).toContain('Path = a.txt');
    if (state['evil-symlink.tar'] === 'done') expect(listing(path.join(d, 'evil-symlink.zip'))).not.toMatch(/root:|Symbolic Link = ./);

    const locked = { ...found, items: found.items.filter((i) => i.name.startsWith('secret')) };
    const wrong = await run(locked, to, { mode: 'beside' }, { 'secret.7z': 'nope', 'secret-entries.zip': 'nope' });
    expect(Object.values(wrong).every((r) => r.locked && /doesn’t open/.test(r.problem!))).toBe(true);
    const right = await run(locked, to, { mode: 'beside' }, { 'secret.7z': 'S3cret!', 'secret-entries.zip': 'S3cret!' });
    expect(Object.values(right).map((r) => r.state)).toEqual(['done', 'done']);
    expect(readdirSync(d).filter((n) => n.startsWith('.'))).toEqual([]);
  }, 90_000);

  it('saves somewhere else when the originals are on a disc that takes no files', async () => {
    const d = folder('disc');
    ff('-f', 'lavfi', '-i', 'sine=d=1', path.join(d, 'track.wav'));
    chmodSync(d, 0o555);
    try {
      const res = await run(await scan([d]), () => 'mp3');
      expect(res['track.wav']!.state).toBe('done');
      expect(res['track.wav']!.output).toBe(path.join(dir, 'Downloads/ConvertKitty/disc/track.mp3'));
      expect(res['track.wav']!.note).toMatch(/can’t be written to/);
    } finally {
      chmodSync(d, 0o755);
    }
  }, 30_000);

  it('stops at once and leaves nothing half-made', async () => {
    const d = folder('stop');
    ff('-f', 'lavfi', '-i', 'testsrc2=s=1280x720:d=60:r=25', '-c:v', 'mpeg4', path.join(d, 'long.avi'));
    const found = await scan([d]);
    const seen: JobUpdate[] = [];
    let idle = false;
    const queue = new Queue({ fallback: dir, tell: (u) => seen.push(u), idle: () => (idle = true) });
    queue.add(found.items.map((item) => ({ item, to: 'webm', destination: { mode: 'beside' } })));
    await expect.poll(() => seen.some((u) => (u.percent ?? 0) > 1), { timeout: 20_000 }).toBe(true);
    queue.pause(true);
    await new Promise((r) => setTimeout(r, 500));
    const at = seen.length;
    await new Promise((r) => setTimeout(r, 1200));
    expect(seen.length).toBe(at); // paused means paused
    await queue.stop();
    expect(seen.at(-1)!.state).toBe('stopped');
    expect(idle).toBe(true);
    expect(readdirSync(d)).toEqual(['long.avi']);
  }, 60_000);

  it('removes what a killed app left half-made, and only that', async () => {
    const { PART, Unfinished } = await import('../src/main/places.ts');
    const d = folder('killed');
    const part = path.join(d, `${PART}1-1.zip`);
    writeFileSync(part, 'half');
    mkdirSync(`${part}-work/x`, { recursive: true });
    writeFileSync(path.join(d, 'mine.zip'), 'whole');
    const notes = path.join(dir, 'unfinished');
    const before = new Unfinished(notes);
    before.begin(part);
    before.begin(path.join(d, 'mine.zip'));
    await new Unfinished(notes).removeOld();
    expect(readdirSync(d)).toEqual(['mine.zip']);
    expect(existsSync(notes)).toBe(false);
  });
});
