/**
 * Drawings as Windows metafiles (EMF, WMF) and DXF, made from the SVG that MuPDF writes for a page with text drawn as outlines: paths, reused
 * glyphs (<use>), groups with a transform, clip paths and pictures. On the server Inkscape does this; no browser engine writes these formats.
 */

export type Matrix = [number, number, number, number, number, number];
type Point = [number, number];
/** One closed or open run of a path: a start, then lines and cubic curves. */
export interface Run {
  start: Point;
  parts: Array<{ line: Point } | { curve: [Point, Point, Point] }>;
  closed: boolean;
}
export interface Shape {
  runs: Run[];
  fill: string | null;
  evenOdd: boolean;
  stroke: string | null;
  width: number;
}
export interface Drawing {
  width: number;
  height: number;
  shapes: Shape[];
  /** Pictures in the page, which these writers leave out: the caller says so. */
  pictures: number;
}

const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];
const apply = (m: Matrix, [x, y]: Point): Point => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

function matrixOf(text: string | undefined): Matrix {
  let m: Matrix = [1, 0, 0, 1, 0, 0];
  for (const [, name, args] of (text ?? '').matchAll(/(matrix|translate|scale)\(([^)]*)\)/g)) {
    const n = args!.split(/[\s,]+/).filter(Boolean).map(Number);
    m = multiply(m, name === 'matrix' ? (n as Matrix) : name === 'translate' ? [1, 0, 0, 1, n[0]!, n[1] ?? 0] : [n[0]!, 0, 0, n[1] ?? n[0]!, 0, 0]);
  }
  return m;
}

/** SVG path data with the commands MuPDF writes (M L H V C Z), in absolute or relative form. */
export function parsePath(d: string): Run[] {
  const runs: Run[] = [];
  const tokens = d.match(/[A-Za-z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? [];
  let i = 0;
  let at: Point = [0, 0];
  let run: Run | undefined;
  let command = '';
  const number = () => Number(tokens[i++]);
  while (i < tokens.length) {
    if (/[A-Za-z]/.test(tokens[i]!) && !/^[-+.\d]/.test(tokens[i]!)) command = tokens[i++]!;
    const relative = command === command.toLowerCase();
    const point = (): Point => {
      const x = number();
      const y = number();
      return relative ? [at[0] + x, at[1] + y] : [x, y];
    };
    const open = () => (run ??= (runs.push({ start: at, parts: [], closed: false }), runs.at(-1)!));
    switch (command.toUpperCase()) {
      case 'M':
        at = point();
        run = undefined;
        open();
        command = relative ? 'l' : 'L';
        break;
      case 'L': {
        const to = point();
        open().parts.push({ line: to });
        at = to;
        break;
      }
      case 'H':
      case 'V': {
        const v = number();
        const to: Point = command.toUpperCase() === 'H' ? [relative ? at[0] + v : v, at[1]] : [at[0], relative ? at[1] + v : v];
        open().parts.push({ line: to });
        at = to;
        break;
      }
      case 'C': {
        const curve: [Point, Point, Point] = [point(), point(), point()];
        open().parts.push({ curve });
        at = curve[2];
        break;
      }
      case 'Z':
        if (run) {
          run.closed = true;
          at = run.start;
        }
        run = undefined;
        break;
      default:
        return runs; // not a command MuPDF writes
    }
  }
  return runs.filter((r) => r.parts.length > 0);
}

const attributesOf = (text: string) => Object.fromEntries([...text.matchAll(/([\w:-]+)="([^"]*)"/g)].map((m) => [m[1]!, m[2]!]));

/** A colour mixed with the white of the paper by its opacity: these formats have no transparency. */
function onPaper(color: string | undefined, opacity: number): string | null {
  if (!color || color === 'none') return null;
  const hex = /^#([0-9a-f]{6})$/i.exec(color)?.[1] ?? /^#([0-9a-f]{3})$/i.exec(color)?.[1]?.replace(/./g, '$&$&') ?? (color === 'white' ? 'ffffff' : '000000');
  if (opacity >= 0.999) return `#${hex.toLowerCase()}`;
  return `#${[0, 2, 4].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * opacity + 255 * (1 - opacity)).toString(16).padStart(2, '0')).join('')}`;
}

export function drawingOf(svg: string): Drawing {
  const root = attributesOf(/<svg\b([^>]*)>/.exec(svg)?.[1] ?? '');
  const view = (root.viewBox ?? '').split(/\s+/).map(Number);
  const drawing: Drawing = { width: view[2] || parseFloat(root.width ?? '') || 612, height: view[3] || parseFloat(root.height ?? '') || 792, shapes: [], pictures: 0 };
  const glyphs = new Map<string, Run[]>();
  const stack: Array<{ m: Matrix; opacity: number }> = [{ m: [1, 0, 0, 1, -(view[0] || 0), -(view[1] || 0)], opacity: 1 }];
  let hidden = 0; // inside <defs>, <clipPath>, <mask> and the like: kept for reuse, not drawn
  for (const [, slash, name, text, self] of svg.matchAll(/<(\/?)([A-Za-z]+)\b((?:[^>"]|"[^"]*")*?)(\/?)>/g)) {
    const container = ['defs', 'clipPath', 'mask', 'pattern', 'symbol'].includes(name!);
    if (slash) {
      if (container) hidden--;
      else if (name === 'g') stack.pop();
      continue;
    }
    if (container) {
      if (!self) hidden++;
      continue;
    }
    const a = attributesOf(text!);
    const top = stack.at(-1)!;
    const m = multiply(top.m, matrixOf(a.transform));
    const opacity = top.opacity * Number(a.opacity ?? 1);
    if (name === 'g') {
      if (!self) stack.push({ m, opacity });
    } else if (name === 'image') {
      if (!hidden) drawing.pictures++;
    } else if (name === 'path' || name === 'use') {
      let runs: Run[];
      if (name === 'path') {
        runs = parsePath(a.d ?? '');
        if (a.id) glyphs.set(a.id, runs);
      } else runs = glyphs.get((a['xlink:href'] ?? a.href ?? '').slice(1)) ?? [];
      if (hidden || !runs.length) continue;
      const placed = name === 'use' && (a.x || a.y) ? multiply(m, [1, 0, 0, 1, Number(a.x ?? 0), Number(a.y ?? 0)]) : m;
      const move = (p: Point) => apply(placed, p);
      drawing.shapes.push({
        runs: runs.map((r) => ({ start: move(r.start), closed: r.closed, parts: r.parts.map((p) => ('line' in p ? { line: move(p.line) } : { curve: p.curve.map(move) as [Point, Point, Point] })) })),
        fill: onPaper(a.fill ?? (a.stroke ? undefined : '#000000'), opacity * Number(a['fill-opacity'] ?? 1)),
        evenOdd: a['fill-rule'] === 'evenodd',
        stroke: onPaper(a.stroke, opacity * Number(a['stroke-opacity'] ?? 1)),
        width: Number(a['stroke-width'] ?? 1) * Math.sqrt(Math.abs(placed[0] * placed[3] - placed[1] * placed[2])),
      });
    }
  }
  return drawing;
}

/** Points on a cubic curve, enough for it to look smooth. */
function flatten(run: Run, tolerance: number): Point[] {
  const points: Point[] = [run.start];
  for (const part of run.parts) {
    if ('line' in part) {
      points.push(part.line);
      continue;
    }
    const [x0, y0] = points.at(-1)!;
    const [[x1, y1], [x2, y2], [x3, y3]] = part.curve;
    const bend = Math.max(Math.hypot(x0 - 2 * x1 + x2, y0 - 2 * y1 + y2), Math.hypot(x1 - 2 * x2 + x3, y1 - 2 * y2 + y3));
    const steps = Math.min(64, Math.max(1, Math.ceil(Math.sqrt((0.75 * bend) / tolerance))));
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const u = 1 - t;
      const [a, b, c, d] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
      points.push([a * x0 + b * x1 + c * x2 + d * x3, a * y0 + b * y1 + c * y2 + d * y3]);
    }
  }
  return points;
}

const colorRef = (hex: string) => parseInt(hex.slice(5, 7) + hex.slice(3, 5) + hex.slice(1, 3), 16);

class Records {
  readonly parts: Uint8Array[] = [];
  size = 0;
  count = 0;
  largest = 0;
  add(bytes: Uint8Array) {
    this.parts.push(bytes);
    this.size += bytes.length;
    this.count++;
    this.largest = Math.max(this.largest, bytes.length);
  }
  join(head: Uint8Array): Uint8Array {
    const out = new Uint8Array(head.length + this.size);
    out.set(head);
    let at = head.length;
    for (const p of this.parts) {
      out.set(p, at);
      at += p.length;
    }
    return out;
  }
}

/** Enhanced metafile: 32-bit coordinates (a hundredth of a point), curves kept as curves. */
export function writeEmf(d: Drawing): Uint8Array {
  const UNIT = 100;
  const records = new Records();
  const record = (type: number, ...values: number[]) => {
    const view = new DataView(new ArrayBuffer(8 + values.length * 4));
    view.setUint32(0, type, true);
    view.setUint32(4, view.byteLength, true);
    values.forEach((v, i) => view.setInt32(8 + i * 4, v | 0, true));
    records.add(new Uint8Array(view.buffer));
  };
  const xy = (p: Point) => [Math.round(p[0] * UNIT), Math.round(p[1] * UNIT)];
  const [w, h] = [Math.round(d.width * UNIT), Math.round(d.height * UNIT)];
  // The device is 96 dots an inch; the window maps our units onto the page.
  const [dw, dh] = [Math.round((d.width * 96) / 72), Math.round((d.height * 96) / 72)];
  record(17, 8); // SetMapMode: anisotropic
  record(9, w, h); // SetWindowExtEx
  record(11, dw, dh); // SetViewportExtEx
  record(18, 1); // SetBkMode: transparent
  const NULL_BRUSH = 0x80000005 | 0;
  const NULL_PEN = 0x80000008 | 0;
  let rule = 0;
  for (const s of d.shapes) {
    if (!s.fill && !s.stroke) continue;
    const wanted = s.evenOdd ? 1 : 2;
    if (wanted !== rule) record(19, (rule = wanted)); // SetPolyFillMode
    if (s.fill) record(39, 1, 0, colorRef(s.fill), 0); // CreateBrushIndirect as object 1
    record(37, s.fill ? 1 : NULL_BRUSH);
    if (s.stroke) record(38, 2, 0, Math.max(1, Math.round(s.width * UNIT)), 0, colorRef(s.stroke)); // CreatePen as object 2
    record(37, s.stroke ? 2 : NULL_PEN);
    record(59); // BeginPath
    for (const run of s.runs) {
      record(27, ...xy(run.start)); // MoveToEx
      for (let i = 0; i < run.parts.length; ) {
        const curved = 'curve' in run.parts[i]!;
        const points: number[] = [];
        while (i < run.parts.length && 'curve' in run.parts[i]! === curved) {
          const part = run.parts[i++]!;
          for (const p of 'curve' in part ? part.curve : [part.line]) points.push(...xy(p));
        }
        record(curved ? 5 : 6, 0, 0, w, h, points.length / 2, ...points); // PolyBezierTo, PolylineTo
      }
      if (run.closed) record(61); // CloseFigure
    }
    record(60); // EndPath
    record(s.fill && s.stroke ? 63 : s.fill ? 62 : 64, 0, 0, w, h); // StrokeAndFillPath, FillPath, StrokePath
    record(37, NULL_BRUSH);
    record(37, NULL_PEN);
    if (s.fill) record(40, 1); // DeleteObject
    if (s.stroke) record(40, 2);
  }
  record(14, 0, 16, 20); // EOF
  const head = new DataView(new ArrayBuffer(108));
  const mm = (pt: number) => Math.round((pt * 2540) / 72); // hundredths of a millimetre
  [1, 108, 0, 0, dw, dh, 0, 0, mm(d.width), mm(d.height), 0x464d4520, 0x10000, 108 + records.size, records.count + 1].forEach((v, i) => head.setInt32(i * 4, v, true));
  head.setUint16(56, 3, true); // handles: the reserved one, a brush and a pen
  const [devMmX, devMmY] = [Math.round(mm(1000 * 0.75) / 100), Math.round(mm(1000 * 0.75) / 100)]; // a device of 1000 dots at 96 an inch
  [0, 0, 0, 1000, 1000, devMmX, devMmY, 0, 0, 0, devMmX * 1000, devMmY * 1000].forEach((v, i) => head.setInt32(60 + i * 4, v, true));
  return records.join(new Uint8Array(head.buffer));
}

/** Windows metafile with the placeable header: 16-bit coordinates, so curves become short lines. */
export function writeWmf(d: Drawing): Uint8Array {
  const unit = Math.min(20, 32000 / Math.max(d.width, d.height)); // units a point; 20 (twips) for pages up to 22 inches
  const records = new Records();
  const record = (type: number, words: number[]) => {
    const view = new DataView(new ArrayBuffer(6 + words.length * 2));
    view.setUint32(0, view.byteLength / 2, true);
    view.setUint16(4, type, true);
    words.forEach((v, i) => view.setUint16(6 + i * 2, v & 0xffff, true));
    records.add(new Uint8Array(view.buffer));
  };
  const clamp = (v: number) => Math.max(-32768, Math.min(32767, Math.round(v * unit)));
  const [w, h] = [clamp(d.width), clamp(d.height)];
  record(0x0103, [8]); // SetMapMode
  record(0x020b, [0, 0]); // SetWindowOrg
  record(0x020c, [h, w]); // SetWindowExt
  const color = (hex: string) => [colorRef(hex) & 0xffff, colorRef(hex) >> 16];
  record(0x02fa, [5, 0, 0, 0, 0]); // object 0: no pen
  record(0x02fc, [1, 0, 0, 0]); // object 1: no brush
  for (const s of d.shapes) {
    const lines = s.runs.map((r) => ({ closed: r.closed, points: flatten(r, 0.5 / unit).map(([x, y]) => [clamp(x), clamp(y)]) }));
    if (s.fill) {
      const polygons = lines.map((l) => l.points).filter((p) => p.length > 2 && p.length < 32000);
      if (polygons.length) {
        record(0x0106, [s.evenOdd ? 1 : 2]); // SetPolyFillMode
        record(0x02fc, [0, ...color(s.fill), 0]); // object 2: the brush
        record(0x012d, [2]);
        record(0x012d, [0]);
        record(0x0538, [polygons.length, ...polygons.map((p) => p.length), ...polygons.flat(2)]); // PolyPolygon
        record(0x012d, [1]);
        record(0x01f0, [2]);
      }
    }
    if (s.stroke) {
      record(0x02fa, [0, Math.max(1, Math.round(s.width * unit)), 0, ...color(s.stroke)]); // object 2: the pen
      record(0x012d, [2]);
      for (const l of lines) {
        const points = l.closed ? [...l.points, l.points[0]!] : l.points;
        if (points.length < 32000) record(0x0325, [points.length, ...points.flat()]); // Polyline
      }
      record(0x012d, [0]);
      record(0x01f0, [2]);
    }
  }
  record(0, []);
  const head = new DataView(new ArrayBuffer(40));
  const placeable = [0xcdd7, 0x9ac6, 0, 0, 0, w, h, Math.round(72 * unit), 0, 0];
  placeable.forEach((v, i) => head.setUint16(i * 2, v & 0xffff, true));
  head.setUint16(20, placeable.reduce((x, v) => x ^ (v & 0xffff), 0), true);
  head.setUint16(22, 1, true);
  head.setUint16(24, 9, true);
  head.setUint16(26, 0x300, true);
  head.setUint32(28, (18 + records.size) / 2, true);
  head.setUint16(32, 3, true);
  head.setUint32(34, records.largest / 2, true);
  return records.join(new Uint8Array(head.buffer));
}

/** DXF (R12, which every CAD program opens): every outline as a polyline, in millimetres, with the nearest layer colour left to the program. */
export function writeDxf(d: Drawing): string {
  const mm = 25.4 / 72;
  const n = (v: number) => (Math.round(v * 10000) / 10000).toString();
  const out: string[] = ['0', 'SECTION', '2', 'HEADER', '9', '$ACADVER', '1', 'AC1009', '9', '$EXTMIN', '10', '0', '20', '0', '9', '$EXTMAX', '10', n(d.width * mm), '20', n(d.height * mm), '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES'];
  for (const s of d.shapes) {
    for (const run of s.runs) {
      const points = flatten(run, 0.02);
      if (points.length < 2) continue;
      const closed = run.closed || (s.fill !== null && !s.stroke);
      out.push('0', 'POLYLINE', '8', '0', '66', '1', '70', closed ? '1' : '0');
      for (const [x, y] of points) out.push('0', 'VERTEX', '8', '0', '10', n(x * mm), '20', n((d.height - y) * mm));
      out.push('0', 'SEQEND', '8', '0');
    }
  }
  out.push('0', 'ENDSEC', '0', 'EOF', '');
  return out.join('\r\n');
}
