/**
 * A long text file as a book of small HTML pages, for calibre. calibre makes one page of a text file and then splits that page for EPUB,
 * and the split grows far faster than the text: a 2 MB novel took 30 s, 4 MB 3 minutes, and a 34 MB one ran out the 10-minute limit
 * (ERR-0055). Given the same text as pages of about 150 KB, linked in order from the first, it made the 34 MB novel in 15 seconds.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

/** Text longer than this (in bytes, as UTF-8) goes to calibre as pages; shorter text keeps calibre's own reading of it. */
export const LARGE_TEXT_BYTES = 1024 * 1024;
/** A page ends at the first blank line after this much text… */
export const PAGE_BYTES = 150 * 1024;
/** …or at the end of any line once it has this much (a text without blank lines). */
export const MAX_PAGE_BYTES = 300 * 1024;

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** The text cut into pages, each a list of paragraphs (lines between blank lines), each a list of lines. */
export function textPages(text: string, pageBytes = PAGE_BYTES, maxPageBytes = MAX_PAGE_BYTES): string[][][] {
  const pages: string[][][] = [];
  let page: string[][] = [];
  let para: string[] = [];
  let bytes = 0;
  const endPara = () => {
    if (para.length) page.push(para);
    para = [];
  };
  const endPage = () => {
    endPara();
    if (page.length) pages.push(page);
    page = [];
    bytes = 0;
  };
  for (const line of text.replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n')) {
    if (!line.trim()) {
      endPara();
      if (bytes >= pageBytes) endPage();
      continue;
    }
    para.push(line);
    bytes += Buffer.byteLength(line) + 1;
    if (bytes >= maxPageBytes) endPage();
  }
  endPage();
  return pages;
}

/**
 * Writes the text as index.html (the first page, with links to the others, which calibre follows in order) and page-0001.html…,
 * and returns the index. The links have no text, so the book shows nothing but the text.
 */
export async function writeTextBook(text: string, dir: string, title: string): Promise<string> {
  await mkdir(dir, { recursive: true });
  const pages = textPages(text);
  const html = (body: string) =>
    `<?xml version="1.0" encoding="utf-8"?>\n<html xmlns="http://www.w3.org/1999/xhtml"><head><meta charset="utf-8"/><title>${escape(title)}</title></head><body>\n${body}\n</body></html>\n`;
  const paragraphs = (page: string[][]) => page.map((p) => `<p>${p.map(escape).join('<br/>')}</p>`).join('\n');
  const name = (i: number) => `page-${String(i).padStart(4, '0')}.html`;
  for (let i = 1; i < pages.length; i++) await writeFile(path.join(dir, name(i)), html(paragraphs(pages[i]!)));
  const links = pages.slice(1).map((_, i) => `<a href="${name(i + 1)}"></a>`).join('');
  const index = path.join(dir, 'index.html');
  await writeFile(index, html(`${paragraphs(pages[0] ?? [])}\n<div>${links}</div>`));
  return index;
}
