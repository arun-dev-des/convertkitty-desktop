/**
 * Text helpers for the document converters, the same in the page and on the server: reading a text file in whatever encoding it
 * was saved in, and showing plain text as HTML.
 */

// This package is compiled without the DOM or Node typings; TextDecoder exists in the page, its workers and Node.
declare const TextDecoder: new (label?: string, options?: { fatal?: boolean }) => { decode(input?: Uint8Array): string };

/**
 * Decodes the bytes of a text file: UTF-8 (with or without a byte order mark), UTF-16 with a mark, otherwise Windows-1252, which
 * is what old text files are in (it also reads every Latin-1 file). `fromUtf8` says whether the text was UTF-8 to begin with.
 */
export function decodeText(bytes: Uint8Array): { text: string; utf8: boolean } {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) return { text: new TextDecoder('utf-16le').decode(bytes.subarray(2)), utf8: false };
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) return { text: new TextDecoder('utf-16be').decode(bytes.subarray(2)), utf8: false };
  const start = bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(start)), utf8: true };
  } catch {
    return { text: new TextDecoder('windows-1252').decode(bytes.subarray(start)), utf8: false };
  }
}

export const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Plain text as HTML paragraphs: a blank line starts a paragraph, a line break stays a line break. */
export function textToParagraphs(text: string, title: string): string {
  const paragraphs = text
    .replace(/\r\n?/g, '\n')
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => `<p>${escapeHtml(block).replace(/\n/g, '<br>\n')}</p>`);
  return `<!DOCTYPE html>\n<html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title></head>\n<body>\n${paragraphs.join('\n')}\n</body></html>\n`;
}

/** Plain text as a web page that keeps every line and space, for printing it (a PDF or pictures). */
export function textToPage(text: string, title: string): string {
  const body = escapeHtml(text.replace(/\r\n?/g, '\n').replace(/\t/g, '    '));
  return `<!DOCTYPE html>\n<html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>\n<style>body{margin:0}pre{font-family:"DejaVu Sans Mono","Liberation Mono",monospace;font-size:10pt;line-height:1.35;white-space:pre-wrap;overflow-wrap:anywhere}</style></head>\n<body><pre>${body}</pre></body></html>\n`;
}

/** Plain text as a simple web page (paragraphs), for converting it to the formats pandoc makes. */
export const textToHtml = textToParagraphs;

/**
 * The character that separates the fields of a CSV file: a comma, semicolon, tab or pipe, whichever splits the first lines into the
 * same number of fields (outside quotes) most reliably. Spreadsheets in many countries write semicolons, because their decimal
 * separator is the comma. A file with none of them is read with commas.
 */
export function csvDelimiter(text: string): string {
  const lines = text.split(/\r\n|\n|\r/).filter((l) => l.trim().length > 0).slice(0, 40);
  let best = ',';
  let bestScore = 0;
  for (const candidate of [',', ';', '\t', '|']) {
    // How many times each line has the candidate outside quotes, and how many lines have each (positive) count.
    const seen = new Map<number, number>();
    for (const line of lines) {
      let quoted = false;
      let n = 0;
      for (const ch of line) {
        if (ch === '"') quoted = !quoted;
        else if (ch === candidate && !quoted) n++;
      }
      if (n > 0) seen.set(n, (seen.get(n) ?? 0) + 1);
    }
    // The most common count wins its lines; a candidate whose lines agree, and which splits into more fields, is the delimiter.
    for (const [fields, agreeing] of seen) {
      const score = agreeing * 1000 + fields;
      if (score > bestScore) {
        best = candidate;
        bestScore = score;
      }
    }
  }
  return best;
}
