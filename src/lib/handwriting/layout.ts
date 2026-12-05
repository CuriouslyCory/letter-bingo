import { cssString, getFontMetrics, getGlyph, type Glyph } from "./glyphs";
import { type SheetSettings, type TraceStyle, type ModelStyle } from "./settings";

/** Paper sizes in mm. */
export const PAPER = {
  letter: { width: 215.9, height: 279.4, css: "letter" },
  a4: { width: 210, height: 297, css: "A4" },
} as const;

/** Everything on a page, in mm. Rendered by <SheetPage>. */
export type SheetElement =
  | { kind: "line"; x1: number; y1: number; x2: number; y2: number; stroke: string; width: number; dash?: string }
  | {
      kind: "text";
      x: number;
      y: number;
      text: string;
      size: number;
      family: string;
      fill: string;
      anchor?: "start" | "middle" | "end";
      /** Squeeze the text to this width (mm) when it would otherwise run into something. */
      textLength?: number;
      stroke?: string;
      strokeWidth?: number;
      dash?: string;
    }
  | { kind: "path"; d: string; stroke: string; width: number; dash: string }
  | { kind: "dot"; cx: number; cy: number; r: number; fill: string };

export interface SheetPageLayout {
  width: number;
  height: number;
  elements: SheetElement[];
}

export interface SheetLayout {
  pages: SheetPageLayout[];
  /** Rows that contain letters (excludes blank practice rows). */
  lineCount: number;
  rowsPerPage: number;
}

/**
 * `scale` < 1 shrinks a row whose single word is still too wide for the page.
 * `role` splits a long row into an example-only row followed by a tracing-only row.
 */
type TextRow = { text: string; scale?: number; role?: "model" | "trace" };
type Row = TextRow | { blank: true };

const UI_FONT = "system-ui, -apple-system, 'Segoe UI', sans-serif";
const round = (v: number) => Math.round(v * 100) / 100;

/** Split into user-perceived characters, so accents stay with their base letter. */
const segmenter = typeof Intl !== "undefined" && "Segmenter" in Intl ? new Intl.Segmenter() : null;
function graphemes(text: string): string[] {
  if (segmenter) return Array.from(segmenter.segment(text), (seg) => seg.segment);
  // fallback for browsers without Intl.Segmenter: attach combining marks to the previous character
  const out: string[] = [];
  for (const ch of text) {
    if (out.length && /\p{M}/u.test(ch)) out[out.length - 1] += ch;
    else out.push(ch);
  }
  return out;
}

/** Width in mm of header/footer text at `size` mm; returns a `textLength` only if it overflows. */
let measureCtx: CanvasRenderingContext2D | null = null;
function squeezeTo(text: string, size: number, maxWidth: number): number | undefined {
  measureCtx ??= document.createElement("canvas").getContext("2d");
  if (!measureCtx) return undefined;
  measureCtx.font = `${size * 10}px ${UI_FONT}`;
  const width = measureCtx.measureText(text).width / 10;
  return width > maxWidth ? round(Math.max(maxWidth, 1)) : undefined;
}

/**
 * Rows in sheet order. `fitRow` may split one line of text into several rows that fit the
 * page; any blank practice row goes after the whole group.
 */
export function buildRows(
  s: SheetSettings,
  fitRow: (text: string) => TextRow[] = (text) => [{ text }],
): Row[] {
  const rows: Row[] = [];
  const push = (text: string) => {
    rows.push(...fitRow(text));
    if (s.blankRow) rows.push({ blank: true });
  };
  for (const upper of s.letters) {
    const lower = upper.toLowerCase();
    if (s.caseMode === "pair") push(upper + lower);
    else if (s.caseMode === "upper") push(upper);
    else if (s.caseMode === "lower") push(lower);
    else {
      push(upper);
      push(lower);
    }
  }
  // NFC so a pasted "e + combining accent" becomes one precomposed letter where possible
  for (const line of s.extra.split("\n")) if (line.trim()) push(line.trim().normalize("NFC"));
  return rows;
}

/** Lay out every page of the sheet. Browser-only (measures the font on a canvas). */
export function layoutSheet(s: SheetSettings, family: string): SheetLayout {
  const paper = PAPER[s.paper] ?? PAPER.letter;
  const M = getFontMetrics(family);
  const capH = s.size; // mm, baseline → cap line
  const fontSize = capH / M.cap; // mm
  const xHeight = M.xHeight * fontSize;
  const descLine = Math.max(M.descender * fontSize * 1.05, capH * 0.45);
  const headroom = Math.max((M.ascender - M.cap) * fontSize, 0) + capH * 0.42;
  const pitch = headroom + capH + descLine;

  const marginX = 16;
  const top = 30;
  const bottom = paper.height - 16;
  const usableW = paper.width - marginX * 2;
  const rowsPerPage = Math.max(1, Math.floor((bottom - top) / pitch));
  const tracking = 0.04; // em, added between letters
  const unitGap = capH;
  const hasModel = s.modelStyle !== "trace";
  const maxRowW = usableW - capH * 0.4;
  const textWidth = (text: string, size = fontSize) =>
    graphemes(text).reduce((sum, ch) => sum + (getGlyph(family, ch).advance + tracking) * size, 0) -
    tracking * size;
  // Wrap text that's wider than the page at spaces; shrink a single word that still won't fit.
  const fitRow = (text: string): TextRow[] => {
    const lines: string[] = [];
    let line = "";
    for (const word of text.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (!line || textWidth(next) <= maxRowW) line = next;
      else {
        lines.push(line);
        line = word;
      }
    }
    if (line) lines.push(line);
    return lines.flatMap((t): TextRow[] => {
      const w = textWidth(t);
      const row: TextRow = w > maxRowW ? { text: t, scale: maxRowW / w } : { text: t };
      // only one copy fits: give the example its own row, with a tracing copy underneath
      return hasModel && w * 2 + unitGap > maxRowW
        ? [{ ...row, role: "model" }, { ...row, role: "trace" }]
        : [row];
    });
  };
  const rows = buildRows(s, fitRow);

  const shade = s.shade / 100;
  const gray = (t: number) => {
    const v = Math.round(255 * (1 - t));
    return `rgb(${v},${v},${v})`;
  };
  const lineW = capH * 0.036;

  const pages: SheetPageLayout[] = [];
  // Paginate, keeping an example row on the same page as the tracing row under it.
  const pageRows: Row[][] = [[]];
  for (const row of rows) {
    let current = pageRows[pageRows.length - 1]!;
    const needed = "role" in row && row.role === "model" ? 2 : 1;
    if (current.length > 0 && current.length + needed > rowsPerPage) {
      current = [];
      pageRows.push(current);
    }
    current.push(row);
  }
  const totalPages = pageRows.length;
  for (let pg = 0; pg < totalPages; pg++) {
    const el: SheetElement[] = [];

    // header: Name/Date fields on the right, title squeezed into whatever space is left
    let hx = paper.width - marginX;
    const field = (label: string, width: number) => {
      el.push({ kind: "line", x1: hx - width, y1: 19.6, x2: hx, y2: 19.6, stroke: "#999", width: 0.25 });
      el.push({
        kind: "text",
        x: hx - width - 1.5,
        y: 19,
        text: label,
        size: 3.4,
        family: UI_FONT,
        fill: "#888",
        anchor: "end",
      });
      hx -= width + 14;
    };
    if (s.showDate) field("Date:", 34);
    if (s.showName) field("Name:", 52);
    // the leftmost field's label ends just right of hx, so stop the title a little before it
    const titleEnd = s.showDate || s.showName ? hx - 4 : paper.width - marginX;
    el.push({
      kind: "text",
      x: marginX,
      y: 19,
      text: s.title,
      size: 5,
      family: UI_FONT,
      fill: "#333",
      textLength: squeezeTo(s.title, 5, titleEnd - marginX),
    });
    el.push({ kind: "line", x1: marginX, y1: 24, x2: paper.width - marginX, y2: 24, stroke: "#ccc", width: 0.3 });

    // footer
    const footY = paper.height - 8;
    const showPageNum = s.pageNums && totalPages > 1;
    if (s.footer) {
      // centred, so it may use twice the distance from the centre to the page number
      const halfRoom = paper.width / 2 - marginX - (showPageNum ? 10 : 0);
      el.push({
        kind: "text",
        x: paper.width / 2,
        y: footY,
        text: s.footer,
        size: 3,
        family: UI_FONT,
        fill: "#aaa",
        anchor: "middle",
        textLength: squeezeTo(s.footer, 3, halfRoom * 2),
      });
    }
    if (showPageNum) {
      el.push({
        kind: "text",
        x: paper.width - marginX,
        y: footY,
        text: String(pg + 1),
        size: 3,
        family: UI_FONT,
        fill: "#aaa",
        anchor: "end",
      });
    }

    pageRows[pg]!.forEach((row, r) => {
      const base = top + r * pitch + headroom + capH;
      const x1 = marginX;
      const x2 = paper.width - marginX;
      const guide = (y: number, stroke: string, width: number, dash?: string) =>
        el.push({ kind: "line", x1, y1: round(y), x2, y2: round(y), stroke, width, dash });
      guide(base - capH, "#e2a5a5", 0.25, "1.2 0.9"); // top line
      guide(base - xHeight, "#c4c8cc", 0.25, "0.5 0.8"); // midline at the font's x-height
      guide(base, "#7d93a6", 0.35); // baseline
      guide(base + descLine, "#d3d6da", 0.25, "1.2 0.9"); // descender line
      if (!("text" in row)) return;

      const scale = row.scale ?? 1;
      const rowFont = fontSize * scale;
      const chars = graphemes(row.text);
      const glyphs = chars.map((ch) => getGlyph(family, ch));
      const unitW = textWidth(row.text, rowFont);
      const fit = Math.max(1, Math.floor((maxRowW + unitGap) / (unitW + unitGap)));
      const rowHasModel = hasModel && row.role !== "trace";
      const count = row.role === "model" ? 1 : s.reps > 0 ? Math.min(s.reps, fit) : fit;

      let ux = marginX + capH * 0.2;
      for (let k = 0; k < count; k++) {
        const isModel = k === 0 && rowHasModel;
        const style: ModelStyle | TraceStyle = isModel ? s.modelStyle : s.traceStyle;
        let t = shade;
        const traceN = rowHasModel ? count - 1 : count;
        if (s.fade && traceN >= 2 && !isModel) {
          const traceIdx = rowHasModel ? k - 1 : k;
          t = shade - (shade - 0.14) * (traceIdx / (traceN - 1)) * 0.85;
        }
        const color = isModel && style === "solid" ? "#4a4a4a" : style === "darkdash" ? "#555" : gray(t);
        let x = ux;
        chars.forEach((ch, ci) => {
          const g = glyphs[ci]!;
          drawGlyph(el, {
            ch,
            glyph: g,
            x,
            base,
            fontSize: rowFont,
            capH: capH * scale,
            style,
            color,
            lineW,
            family,
          });
          x += (g.advance + tracking) * rowFont;
        });
        ux += unitW + unitGap;
      }
    });

    pages.push({ width: paper.width, height: paper.height, elements: el });
  }

  return {
    pages,
    lineCount: rows.filter((r) => "text" in r).length,
    rowsPerPage,
  };
}

interface GlyphDraw {
  ch: string;
  glyph: Glyph;
  x: number;
  base: number;
  fontSize: number;
  capH: number;
  style: ModelStyle | TraceStyle;
  color: string;
  lineW: number;
  family: string;
}

function drawGlyph(el: SheetElement[], g: GlyphDraw) {
  const { x, base, fontSize, capH, style, color, lineW } = g;
  if (style === "solid") {
    el.push({ kind: "text", x: round(x), y: round(base), text: g.ch, size: round(fontSize), family: cssString(g.family), fill: color });
    return;
  }
  if (style === "outline") {
    el.push({
      kind: "text",
      x: round(x),
      y: round(base),
      text: g.ch,
      size: round(fontSize),
      family: cssString(g.family),
      fill: "none",
      stroke: color,
      strokeWidth: round(lineW * 0.55),
      dash: `${round(capH * 0.06)} ${round(capH * 0.045)}`,
    });
    return;
  }

  // centre-line styles: dashed, dotted, darkdash
  const width = style === "darkdash" ? lineW * 1.25 : lineW;
  const dotted = style === "dotted";
  const on = dotted ? 0.001 : capH * 0.05;
  const off = dotted ? capH * 0.07 : capH * 0.04;
  const strokeW = dotted ? width * 1.5 : width;

  for (const path of g.glyph.paths) {
    const pts = path.map(([px, py]) => [x + px * fontSize, base + py * fontSize] as const);
    if (pts.length < 2) continue;
    let len = 0;
    for (let i = 1; i < pts.length; i++) {
      len += Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]);
    }
    const a = pts[0]!;
    const z = pts[pts.length - 1]!;
    const closed = Math.hypot(a[0] - z[0], a[1] - z[1]) < 0.01;
    // stretch the pattern slightly so every stroke starts and ends on a dash (or dot)
    const cycles = Math.max(1, Math.round(closed ? len / (on + off) : (len + off) / (on + off)));
    const k = len / (closed ? cycles * (on + off) : cycles * (on + off) - off);
    el.push({
      kind: "path",
      d: "M" + pts.map(([px, py]) => `${round(px)} ${round(py)}`).join("L"),
      stroke: color,
      width: round(strokeW),
      dash: `${(on * k).toFixed(3)} ${(off * k).toFixed(3)}`,
    });
  }
  for (const [px, py] of g.glyph.dots) {
    el.push({
      kind: "dot",
      cx: round(x + px * fontSize),
      cy: round(base + py * fontSize),
      r: round(width * (dotted ? 0.9 : 0.85)),
      fill: color,
    });
  }
}
