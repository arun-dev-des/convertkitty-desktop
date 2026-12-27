import { describe, expect, it } from 'vitest';
import { CHOICES, KINDS, canConvert, identify, suggest } from '../src/catalog.ts';
import { folderFor, stem } from '../src/main/places.ts';

describe('what the app offers', () => {
  it('knows files by their names', () => {
    expect(identify('AVSEQ01.DAT')).toEqual({ from: 'dat', kind: 'video' });
    expect(identify('song.ogg')?.kind).toBe('audio');
    expect(identify('IMG.HEIC')?.kind).toBe('picture');
    expect(identify('x.tar.gz')).toEqual({ from: 'tar.gz', kind: 'archive' });
    for (const name of ['a.exe', 'a.xyz', 'README']) expect(identify(name)).toBeNull();
  });
  it('suggests the everyday format, and only something else when every file already is that', () => {
    expect(suggest('video', ['mp4', 'mp4', 'dat'])).toBe('mp4');
    expect(suggest('video', ['mp4', 'm4v'])).toBe('mp3');
    expect(suggest('picture', ['heic', 'jpg'])).toBe('jpg');
    expect(suggest('picture', ['jpg', 'jpeg'])).toBe('png');
    expect(suggest('archive', ['zip'])).toBe('folder');
    expect(suggest('picture', ['heic'], 'webp')).toBe('webp');
    expect(suggest('picture', ['webp'], 'webp')).toBe('jpg');
  });
  it('offers nothing that no file could become', () => {
    const inputs = { video: ['dat'], audio: ['opus'], picture: ['heic', 'png', 'gif'], archive: ['rar'], design: ['svg', 'eps'], pdf: ['pdf', 'xps'], document: ['docx', 'md', 'tex', 'rst'], sheet: ['csv', 'xls', 'ods'], slides: ['key', 'odp', 'pptx'], ebook: ['epub', 'fb2'], font: ['ttf', 'eot'] } as const;
    for (const kind of KINDS) for (const { choices } of CHOICES[kind]) for (const { id } of choices) expect((inputs[kind] as readonly string[]).some((from) => canConvert(kind, from, id)), `${kind} ${id}`).toBe(true);
  });
  it('keeps names whole and folders in shape', () => {
    expect(stem('a.b.HEIC', 'heic')).toBe('a.b');
    expect(stem('trip.tar.gz', 'tar.gz')).toBe('trip');
    const item = { path: '/Users/me/Trip/day 1/a.heic', root: '/Users/me/Trip' };
    expect(folderFor(item, { mode: 'folder', path: '/out' })).toBe('/out/Trip/day 1');
    expect(folderFor(item, { mode: 'beside' })).toBe('/Users/me/Trip/day 1');
    expect(folderFor({ ...item, root: null }, { mode: 'folder', path: '/out' })).toBe('/out');
  });
});
