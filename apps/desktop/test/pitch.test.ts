import { allConverterPages, desktopPitch, pageInApp, pageInBrowser } from '@converter/shared';
import { describe, expect, it } from 'vitest';
import { CHOICES, alreadyIs, canConvert, identify } from '../src/catalog.ts';

/** What the app's own list says about a page of the website. */
const reallyDoes = ({ from, to }: { from: string | null; to: string | null }): boolean => {
  const kind = from ? identify(`x.${from}`)?.kind : undefined;
  if (from && !kind) return false;
  if (from && to) return alreadyIs(from, to) || canConvert(kind!, from, to);
  return !to || Object.values(CHOICES).some((groups) => groups.some((g) => g.choices.some((x) => x.id === to)));
};

describe('the website’s banner for the app', () => {
  it('knows what the app does, page by page', () => {
    const wrong = allConverterPages().filter((p) => pageInApp(p) !== reallyDoes(p)).map((p) => `${p.from}>${p.to}`);
    expect(wrong).toEqual([]);
  });
  it('sells no conversion the app can’t do', () => {
    for (const page of allConverterPages()) {
      const pitch = desktopPitch(page);
      expect(pitch.only).toBe(!pageInBrowser(page) && reallyDoes(page));
      expect(pitch.title).not.toMatch(/null|undefined|  /);
    }
    expect(desktopPitch({ from: '7z', to: 'rar' })).toMatchObject({ only: false, title: 'A whole folder to convert?' });
    expect(desktopPitch({ from: 'pages', to: 'pdf' }).title).toBe('Convert PAGES to PDF on your computer');
  });
});
