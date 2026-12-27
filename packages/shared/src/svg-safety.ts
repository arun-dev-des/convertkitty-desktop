/**
 * Making an SVG safe to hand to Inkscape. An SVG is a program as much as a picture: it can name other files (`<image href="/etc/passwd">`, a
 * stylesheet, `url(file:///…)`), declare XML entities that read files or multiply (`<!ENTITY x SYSTEM "file:///etc/passwd">`, a billion laughs),
 * run scripts and embed web pages. The worker has no network, but it does have its own files and the other visitors' jobs in the shared work
 * folder (named by random ids), and a rendered picture could carry what such a reference reads into the visitor's result. So before Inkscape sees
 * the drawing, everything that points outside it is taken out: only the drawing's own parts (`#id`) and data inside it (`data:`) stay.
 *
 * This works on the text with patterns, not on a parsed tree, so it is deliberately blunt: it would rather drop a harmless part than keep a
 * harmful one. The tests hold the cases that must never come back.
 */
export interface SafeSvg {
  text: string;
  /** What was taken out, for a note to the visitor (empty for an ordinary drawing). */
  removed: string[];
}

/** A reference that stays: to a part of the drawing, or to data inside it. */
const INTERNAL = /^\s*(#|data:)/i;

export function sanitizeSvg(input: string): SafeSvg {
  const removed = new Set<string>();
  /** Replaces what `pattern` finds with `replace(match)`, noting `what` when something was taken out. */
  const pass = (text: string, what: string, pattern: RegExp, replace: (match: string, ...groups: Array<string | undefined>) => string = () => ''): string =>
    text.replace(pattern, (match: string, ...groups: Array<string | undefined>) => {
      const result = replace(match, ...groups);
      if (result !== match) removed.add(what);
      return result;
    });

  let text = input;
  // The document type, with any entity declarations inside it: file reads and entity bombs live here.
  text = pass(text, 'a document type declaration', /<!DOCTYPE[^>[]*(?:\[[\s\S]*?\])?\s*>/gi);
  text = pass(text, 'an entity declaration', /<!ENTITY[\s\S]*?>/gi);
  // Processing instructions (style sheets) other than the XML declaration.
  text = pass(text, 'a style sheet reference', /<\?(?!xml[\s?])[\s\S]*?\?>/gi);
  // Scripts and embedded web pages.
  text = pass(text, 'a script', /<script\b[\s\S]*?(?:<\/script\s*>|\/>)/gi);
  text = pass(text, 'an embedded web page', /<foreignObject\b[\s\S]*?(?:<\/foreignObject\s*>|\/>)/gi);
  // Event handlers: onclick="…", onload='…'.
  text = pass(text, 'an event handler', /\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*')/gi);
  // The base address that relative references are read against.
  text = pass(text, 'a base address', /\sxml:base\s*=\s*(?:"[^"]*"|'[^']*')/gi);
  // References to other files: (xlink:)href and src stay only when they point inside the drawing. Without one the element draws nothing.
  text = pass(text, 'a reference to another file', /\b(?:xlink:)?(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi, (whole, d, s) => (INTERNAL.test(d ?? s ?? '') ? whole : ''));
  // Style: @import, and url(…) that is not inside the drawing.
  text = pass(text, 'an imported style sheet', /@import\b[^;{]*;?/gi);
  text = pass(text, 'a reference to another file', /url\(\s*(?!['"]?\s*(?:#|data:))[^)]*\)/gi, () => 'none');
  return { text, removed: [...removed].sort() };
}

/**
 * The size an SVG asks for, in pixels at 96 per inch: its width and height, or failing those its viewBox. Lengths in inches, centimetres,
 * millimetres, points and picas are converted; a percentage or a missing size gives null.
 */
export function svgPixelSize(svg: string): { width: number; height: number } | null {
  const root = /<svg\b[^>]*>/i.exec(svg)?.[0];
  if (!root) return null;
  const attr = (name: string) => new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(root);
  const length = (name: string): number | null => {
    const m = attr(name);
    const raw = (m?.[1] ?? m?.[2])?.trim();
    const parsed = raw ? /^([+-]?\d*\.?\d+(?:e[+-]?\d+)?)\s*(px|in|cm|mm|pt|pc|em|ex)?$/i.exec(raw) : null;
    if (!parsed) return null;
    const unit = (parsed[2] ?? 'px').toLowerCase();
    const factor: Record<string, number> = { px: 1, in: 96, cm: 96 / 2.54, mm: 96 / 25.4, pt: 96 / 72, pc: 16, em: 16, ex: 8 };
    return Number(parsed[1]) * (factor[unit] ?? 1);
  };
  let width = length('width');
  let height = length('height');
  if (width === null || height === null) {
    const box = attr('viewBox');
    const nums = (box?.[1] ?? box?.[2])?.trim().split(/[\s,]+/).map(Number);
    if (nums && nums.length === 4 && nums.every((n) => Number.isFinite(n))) {
      width ??= nums[2]!;
      height ??= nums[3]!;
    }
  }
  return width !== null && height !== null && width > 0 && height > 0 ? { width, height } : null;
}
