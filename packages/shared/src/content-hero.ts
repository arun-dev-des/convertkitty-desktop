import { inputFormat, outputFormat } from './catalog.ts';
import type { ConverterPage } from './pages.ts';

const label = (id: string) => inputFormat(id)?.label ?? outputFormat(id)?.label ?? id.toUpperCase();

/** "DOCX (Microsoft Word document)", or just "ZIP" where the description only repeats the label. */
export function namedFormat(id: string): string {
  const desc = inputFormat(id)?.description;
  const name = label(id);
  return desc && !desc.toLowerCase().startsWith(name.toLowerCase()) ? `${name} (${desc})` : name;
}

/**
 * The one sentence under a converter page's heading: what the page converts. How, and where it runs, is the page's opening answer
 * (`lead`), which comes below; the two never say the same thing. `noun` is what the output page converts ("archives", "pictures"…).
 * Null for the pages that have no such sentence (the home page and the overviews).
 */
export function pageHero(page: ConverterPage, noun: string): string | null {
  const { from, to } = page;
  const tail = 'online, for free, with nothing to install.';
  if (from && to) return `Convert ${namedFormat(from)} files to ${label(to)} ${tail}`;
  if (from) return `Convert ${namedFormat(from)} files ${tail}`;
  if (to) return `Convert ${noun} to ${label(to)} ${tail}`;
  return null;
}
