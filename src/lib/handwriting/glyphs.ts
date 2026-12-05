/**
 * Glyph analysis for tracing sheets.
 *
 * A font only describes the *outline* of each letter, but a tracing sheet needs a single
 * line down the middle of each stroke. Each glyph is rasterised to a canvas, thinned to a
 * 1px skeleton (Zhang–Suen), and the skeleton is traced into polylines that can be drawn
 * dashed or dotted. Browser-only: call these from effects / event handlers, not during SSR.
 */

export type Point = [number, number];

export interface Glyph {
  /** Advance width, in em. */
  advance: number;
  /** Centre-line strokes, in em, relative to the text origin (y down, baseline = 0). */
  paths: Point[][];
  /** Isolated marks such as the dot on i / j, in em. */
  dots: Point[];
}

export interface FontMetrics {
  /** Heights in em, measured from the baseline. */
  cap: number;
  xHeight: number;
  ascender: number;
  descender: number;
}

/** Raster size in px. Large enough for clean skeletons, small enough to stay fast. */
const RASTER = 240;

const glyphCache = new Map<string, Glyph>();
const metricCache = new Map<string, FontMetrics>();

function context(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Canvas 2D is not available in this browser.");
  return ctx;
}

/** Quote a font family name as a CSS string, so any characters in it are taken literally. */
export function cssString(name: string): string {
  return `"${name.replace(/["\\]/g, "\\$&").replace(/\n/g, "\\a ")}"`;
}

/** True if `name` resolves to a real font rather than the browser's fallback. */
export function isFontAvailable(name: string): boolean {
  const ctx = context(document.createElement("canvas"));
  const probe = "AaBbGgMmWwIil1@";
  for (const fallback of ["monospace", "serif", "sans-serif"]) {
    ctx.font = `72px ${fallback}`;
    const base = ctx.measureText(probe).width;
    ctx.font = `72px ${cssString(name)}, ${fallback}`;
    if (ctx.measureText(probe).width !== base) return true;
  }
  return false;
}

export function getFontMetrics(family: string): FontMetrics {
  const cached = metricCache.get(family);
  if (cached) return cached;
  const ctx = context(document.createElement("canvas"));
  ctx.font = `${RASTER}px ${cssString(family)}`;
  const asc = (s: string) =>
    Math.max(...[...s].map((ch) => ctx.measureText(ch).actualBoundingBoxAscent));
  const desc = (s: string) =>
    Math.max(...[...s].map((ch) => ctx.measureText(ch).actualBoundingBoxDescent));
  const metrics: FontMetrics = {
    cap: (asc("HEFTIL") || RASTER * 0.7) / RASTER,
    xHeight: (asc("xvwzu") || RASTER * 0.5) / RASTER,
    ascender: asc("bdhklf") / RASTER,
    descender: desc("gjpqy") / RASTER,
  };
  metricCache.set(family, metrics);
  return metrics;
}

export function getGlyph(family: string, ch: string): Glyph {
  const key = `${family}\u0000${ch}`;
  const cached = glyphCache.get(key);
  if (cached) return cached;

  const canvas = document.createElement("canvas");
  let ctx = context(canvas);
  ctx.font = `${RASTER}px ${cssString(family)}`;
  const m = ctx.measureText(ch);
  const glyph: Glyph = { advance: m.width / RASTER, paths: [], dots: [] };
  const L = Math.ceil(m.actualBoundingBoxLeft);
  const R = Math.ceil(m.actualBoundingBoxRight);
  const A = Math.ceil(m.actualBoundingBoxAscent);
  const D = Math.ceil(m.actualBoundingBoxDescent);
  if (/\s/.test(ch) || L + R <= 0 || A + D <= 0) {
    glyphCache.set(key, glyph);
    return glyph;
  }

  const pad = 8;
  const w = L + R + pad * 2;
  const h = A + D + pad * 2;
  canvas.width = w;
  canvas.height = h;
  ctx = context(canvas); // resizing resets the context state
  ctx.font = `${RASTER}px ${cssString(family)}`;
  ctx.fillStyle = "#000";
  ctx.fillText(ch, pad + L, pad + A);

  const data = ctx.getImageData(0, 0, w, h).data;
  const bin = new Uint8Array(w * h);
  let ink = 0;
  for (let i = 0; i < w * h; i++) {
    if (data[i * 4 + 3]! > 110) {
      bin[i] = 1;
      ink++;
    }
  }
  const mask = bin.slice();
  thin(bin, w, h);
  const skeleton = trace(bin, w, h, mask, ink);

  const ox = pad + L;
  const oy = pad + A;
  const toEm = ([x, y]: Point): Point => [(x + 0.5 - ox) / RASTER, (y + 0.5 - oy) / RASTER];
  glyph.paths = skeleton.paths.map((p) => p.map(toEm));
  glyph.dots = skeleton.dots.map(toEm);
  glyphCache.set(key, glyph);
  return glyph;
}

/** Zhang–Suen thinning, in place. `b` holds 1 for ink, 0 for background. */
function thin(b: Uint8Array, w: number, h: number) {
  const del: number[] = [];
  let changed = true;
  while (changed) {
    changed = false;
    for (let step = 0; step < 2; step++) {
      del.length = 0;
      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          const i = y * w + x;
          if (!b[i]) continue;
          const p2 = b[i - w]!, p3 = b[i - w + 1]!, p4 = b[i + 1]!, p5 = b[i + w + 1]!;
          const p6 = b[i + w]!, p7 = b[i + w - 1]!, p8 = b[i - 1]!, p9 = b[i - w - 1]!;
          const B = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
          if (B < 2 || B > 6) continue;
          // number of 0 → 1 transitions walking clockwise around the pixel
          const transitions =
            (p2 < p3 ? 1 : 0) + (p3 < p4 ? 1 : 0) + (p4 < p5 ? 1 : 0) + (p5 < p6 ? 1 : 0) +
            (p6 < p7 ? 1 : 0) + (p7 < p8 ? 1 : 0) + (p8 < p9 ? 1 : 0) + (p9 < p2 ? 1 : 0);
          if (transitions !== 1) continue;
          if (step === 0) {
            if (p2 && p4 && p6) continue;
            if (p4 && p6 && p8) continue;
          } else {
            if (p2 && p4 && p8) continue;
            if (p2 && p6 && p8) continue;
          }
          del.push(i);
        }
      }
      for (const i of del) b[i] = 0;
      if (del.length) changed = true;
    }
  }
}

interface PathEnd {
  pi: number;
  atStart: boolean;
}

/** Turn a 1px skeleton into polylines (in raster px) plus isolated dots. */
function trace(b: Uint8Array, w: number, h: number, mask: Uint8Array, ink: number) {
  const N = w * h;
  // m-adjacency: diagonal links only where no orthogonal path exists (removes staircase triangles)
  const adj = new Map<number, number[]>();
  for (let i = 0; i < N; i++) {
    if (!b[i]) continue;
    const x = i % w;
    const y = (i / w) | 0;
    const list: number[] = [];
    if (x + 1 < w && b[i + 1]) list.push(i + 1);
    if (x > 0 && b[i - 1]) list.push(i - 1);
    if (y + 1 < h && b[i + w]) list.push(i + w);
    if (y > 0 && b[i - w]) list.push(i - w);
    for (const [dx, dy] of [
      [1, 1],
      [1, -1],
      [-1, 1],
      [-1, -1],
    ] as const) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const j = ny * w + nx;
      if (b[j] && !b[y * w + nx] && !b[ny * w + x]) list.push(j);
    }
    adj.set(i, list);
  }
  const degree = (i: number) => adj.get(i)?.length ?? 0;

  const seen = new Set<number>();
  const edgeKey = (a: number, c: number) => (a < c ? a * N + c : c * N + a);
  const walk = (start: number, next: number) => {
    const p = [start, next];
    seen.add(edgeKey(start, next));
    let prev = start;
    let cur = next;
    while (degree(cur) === 2) {
      const [n0, n1] = adj.get(cur)!;
      const n = n0 === prev ? n1! : n0!;
      if (seen.has(edgeKey(cur, n))) break;
      seen.add(edgeKey(cur, n));
      p.push(n);
      prev = cur;
      cur = n;
    }
    return p;
  };

  let paths: number[][] = [];
  const dotPixels: number[] = [];
  for (const [i, list] of adj) {
    if (list.length === 0) {
      dotPixels.push(i);
      continue;
    }
    if (list.length === 2) continue;
    for (const n of list) if (!seen.has(edgeKey(i, n))) paths.push(walk(i, n));
  }
  // whatever is left is made of closed loops (every pixel has two neighbours)
  for (const [i, list] of adj) {
    if (list.length !== 2) continue;
    for (const n of list) if (!seen.has(edgeKey(i, n))) paths.push(walk(i, n));
  }

  const first = (p: number[]) => p[0]!;
  const last = (p: number[]) => p[p.length - 1]!;
  const endMap = () => {
    const m = new Map<number, PathEnd[]>();
    paths.forEach((p, pi) => {
      for (const atStart of [true, false]) {
        const node = atStart ? first(p) : last(p);
        const list = m.get(node) ?? [];
        list.push({ pi, atStart });
        m.set(node, list);
      }
    });
    return m;
  };
  const endCount = (m: Map<number, PathEnd[]>, node: number) => m.get(node)?.length ?? 0;

  // Average stroke thickness = ink area / skeleton length. Thinning leaves artifact
  // branches shorter than about half a stroke width; anything longer is a real tail.
  const strokeW = Math.max(2, ink / Math.max(1, adj.size));
  const spur = Math.max(2, strokeW * 0.45);
  for (let pass = 0; pass < 4; pass++) {
    const m = endMap();
    const drop = new Set<number>();
    paths.forEach((p, pi) => {
      if (p.length >= spur || first(p) === last(p)) return;
      const a = endCount(m, first(p));
      const z = endCount(m, last(p));
      if ((a === 1 && z >= 3) || (z === 1 && a >= 3)) drop.add(pi);
    });
    if (!drop.size) break;
    paths = paths.filter((_, pi) => !drop.has(pi));
  }

  const xy = (i: number): Point => [i % w, (i / w) | 0];
  const dirFrom = (p: number[], atStart: boolean): Point => {
    const k = Math.min(p.length - 1, 10);
    const a = xy(atStart ? first(p) : last(p));
    const c = xy(atStart ? p[k]! : p[p.length - 1 - k]!);
    const dx = c[0] - a[0];
    const dy = c[1] - a[1];
    const l = Math.hypot(dx, dy) || 1;
    return [dx / l, dy / l];
  };
  const join = (e1: PathEnd, e2: PathEnd) => {
    let a = paths[e1.pi]!;
    let c = paths[e2.pi]!;
    if (e1.atStart) a = a.slice().reverse(); // shared node now at the end of a
    if (!e2.atStart) c = c.slice().reverse(); // shared node now at the start of c
    const merged = a.concat(c.slice(1));
    paths = paths.filter((_, k) => k !== e1.pi && k !== e2.pi);
    paths.push(merged);
  };

  // Merge through 2-way nodes, and pair the straightest continuation through junctions,
  // so each dashed stroke runs continuously (e.g. the stem of a t through its crossbar).
  for (let guard = 0; guard < 500; guard++) {
    let did = false;
    for (const [, list] of endMap()) {
      const [e0, e1] = list;
      if (list.length === 2 && e0 && e1 && e0.pi !== e1.pi) {
        join(e0, e1);
        did = true;
        break;
      }
      if (list.length >= 3) {
        let best: [PathEnd, PathEnd] | null = null;
        let bestDot = -0.55;
        for (let a = 0; a < list.length; a++) {
          for (let c = a + 1; c < list.length; c++) {
            const ea = list[a]!;
            const ec = list[c]!;
            if (ea.pi === ec.pi) continue;
            const da = dirFrom(paths[ea.pi]!, ea.atStart);
            const dc = dirFrom(paths[ec.pi]!, ec.atStart);
            const d = da[0] * dc[0] + da[1] * dc[1];
            if (d < bestDot) {
              bestDot = d;
              best = [ea, ec];
            }
          }
        }
        if (best) {
          join(best[0], best[1]);
          did = true;
          break;
        }
      }
    }
    if (!did) break;
  }

  // Thinning stops about half a stroke short of each tip; walk free ends back out
  // along their direction until just inside the edge of the original letter.
  const inside = (x: number, y: number) => {
    const ix = Math.round(x);
    const iy = Math.round(y);
    return ix >= 0 && iy >= 0 && ix < w && iy < h && mask[iy * w + ix] === 1;
  };
  const extend = (pts: Point[], atStart: boolean) => {
    const k = Math.min(pts.length - 1, Math.max(3, Math.round(strokeW * 0.6)));
    const e = atStart ? pts[0]! : pts[pts.length - 1]!;
    const q = atStart ? pts[k]! : pts[pts.length - 1 - k]!;
    let dx = e[0] - q[0];
    let dy = e[1] - q[1];
    const l = Math.hypot(dx, dy);
    if (!l) return;
    dx /= l;
    dy /= l;
    let t = 0;
    while (t < strokeW * 1.5 && inside(e[0] + dx * (t + 1), e[1] + dy * (t + 1))) t += 1;
    t = Math.max(0, t - strokeW * 0.25); // keep the round dash cap inside the letter
    if (t < 1) return;
    const np: Point = [e[0] + dx * t, e[1] + dy * t];
    if (atStart) pts.unshift(np);
    else pts.push(np);
  };

  const dots = dotPixels.map(xy);
  const out: Point[][] = [];
  const ends = endMap();
  for (const p of paths) {
    const pts = p.map(xy);
    const closed = first(p) === last(p);
    // a true stroke end has one skeleton neighbour (not a junction we merged through)
    const freeA = !closed && degree(first(p)) <= 1 && endCount(ends, first(p)) <= 1;
    const freeZ = !closed && degree(last(p)) <= 1 && endCount(ends, last(p)) <= 1;
    if (p.length < strokeW * 1.1 && freeA && freeZ) {
      const cx = pts.reduce((s, q) => s + q[0], 0) / pts.length;
      const cy = pts.reduce((s, q) => s + q[1], 0) / pts.length;
      dots.push([cx, cy]);
      continue;
    }
    const sm = smooth(pts, closed);
    if (freeA) extend(sm, true);
    if (freeZ) extend(sm, false);
    out.push(simplify(sm, 0.6));
  }
  return { paths: out, dots };
}

function smooth(pts: Point[], closed: boolean): Point[] {
  const n = pts.length;
  if (n < 5) return pts.slice();
  const r = 3;
  const res: Point[] = [];
  for (let i = 0; i < n; i++) {
    if (!closed && (i === 0 || i === n - 1)) {
      res.push(pts[i]!);
      continue;
    }
    let sx = 0;
    let sy = 0;
    let c = 0;
    for (let k = -r; k <= r; k++) {
      let j = i + k;
      if (closed) j = (j + (n - 1)) % (n - 1);
      else if (j < 0 || j >= n) continue;
      sx += pts[j]![0];
      sy += pts[j]![1];
      c++;
    }
    res.push([sx / c, sy / c]);
  }
  if (closed) res[n - 1] = res[0]!;
  return res;
}

/** Ramer–Douglas–Peucker simplification. */
function simplify(pts: Point[], eps: number): Point[] {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, z] = stack.pop()!;
    const [x1, y1] = pts[a]!;
    const [x2, y2] = pts[z]!;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    let maxD = 0;
    let idx = -1;
    for (let i = a + 1; i < z; i++) {
      const [px, py] = pts[i]!;
      const d = len
        ? Math.abs(dy * px - dx * py + x2 * y1 - y2 * x1) / len
        : Math.hypot(px - x1, py - y1);
      if (d > maxD) {
        maxD = d;
        idx = i;
      }
    }
    if (maxD > eps && idx > 0) {
      keep[idx] = 1;
      stack.push([a, idx], [idx, z]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}
