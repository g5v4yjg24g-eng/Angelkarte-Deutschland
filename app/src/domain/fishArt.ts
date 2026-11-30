// Fischbilder für den Fischdex: aus Körperform, Flossen, Farben und Zeichnung je Art wird ein eigenes
// Seitenbild berechnet (Kopf rechts). Reine Rechnung ohne React; die Anzeige steht in features/fischdex/FishArt.tsx.
// Eigene schematische Zeichnungen nach Bestimmungsmerkmalen – keine Fotos, keine fremden Grafiken.

export interface Fin {
  /** Anfang und Ende am Körper (0 = Schwanzstiel, 1 = Schnauze) */
  a: number;
  b: number;
  /** Höhe in Bildeinheiten */
  h: number;
  /** spiny = Stachelflosse, round = abgerundet/Saum, sonst weich */
  k?: 'spiny' | 'round';
  /** Lage der höchsten Stelle (0 = vorn, 1 = hinten) */
  lean?: number;
}

export type Pattern =
  | { k: 'bars'; n: number; t0?: number; t1?: number; reach?: number; w?: number; color: string; a?: number }
  | {
      k: 'spots';
      n: number;
      r: number;
      color: string;
      a?: number;
      t0?: number;
      t1?: number;
      y0?: number;
      y1?: number;
      stretch?: number;
      halo?: string;
    }
  | { k: 'band'; dyf: number; th: number; color: string; a?: number; t0?: number; t1?: number }
  | { k: 'dot'; t: number; dyf: number; r: number; color: string; a?: number }
  | {
      k: 'ovals';
      rows: number[];
      per: number;
      rx: number;
      ry: number;
      color: string;
      a?: number;
      t0?: number;
      t1?: number;
    }
  | { k: 'lat'; color: string; a?: number };

export interface FishSpec {
  /** Länge und halbe Höhe des Körpers */
  L?: number;
  H?: number;
  /** Lage der größten Höhe, Schwanzstiel, Schnauzenhöhe, Fülle des Kopfes (alles 0–1 bzw. Exponent) */
  m?: number;
  p?: number;
  s?: number;
  q?: number;
  /** Rücken/Bauch gegeneinander gewichten */
  kb?: number;
  kl?: number;
  /** Buckel auf dem Rücken (Bildeinheiten) */
  hump?: number;
  /** Schnauze verlängert (Hornhecht, Stör) */
  ext?: number;
  tail?: { k?: 'fork' | 'round' | 'hetero'; d?: number; tl?: number; ts?: number };
  dorsal?: Fin[];
  anal?: Fin[];
  adipose?: boolean;
  pelvic?: { t?: number; len: number; h: number };
  pectoral?: { len: number; h: number };
  eye?: number;
  eyeIris?: string;
  /** Auge verschieben (Anteil der halben Höhe, negativ = nach oben) */
  eyeY?: number;
  mouth?: { len: number; y?: number; drop?: number };
  barbels?: { n: number; len: number };
  scales?: boolean;
  c: { back: string; flank: string; belly: string; fin: string };
  pat?: Pattern[];
}

export type Shape =
  | { kind: 'path'; d: string; fill?: string; stroke?: string; sw?: number; op?: number; clip?: boolean }
  | { kind: 'ellipse'; cx: number; cy: number; rx: number; ry: number; fill: string; op?: number; clip?: boolean; stroke?: string; sw?: number };

export interface FishDrawing {
  viewBox: string;
  bodyPath: string;
  stops: { at: number; color: string }[];
  scales: boolean;
  shapes: Shape[];
}

export const FISH_VIEWBOX = { w: 200, h: 100 } as const;
const CY = 52;
const XS = 170;

// ---- Hilfen ----
const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
export function mix(a: string, b: string, t: number): string {
  const x = hex(a);
  const y = hex(b);
  return `#${x.map((v, i) => Math.round(v + ((y[i] as number) - v) * t).toString(16).padStart(2, '0')).join('')}`;
}
const n1 = (v: number) => (Math.round(v * 10) / 10).toString();
const pt = (x: number, y: number) => `${n1(x)} ${n1(y)}`;

function rng(seed: string) {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** geschlossener glatter Pfad durch die Punkte (Catmull-Rom → Bézier) */
function smoothClosed(p: [number, number][]): string {
  const n = p.length;
  const g = (i: number) => p[(i + n) % n] as [number, number];
  let d = `M${pt(...g(0))}`;
  for (let i = 0; i < n; i++) {
    const p0 = g(i - 1);
    const p1 = g(i);
    const p2 = g(i + 1);
    const p3 = g(i + 2);
    const c1: [number, number] = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2: [number, number] = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += `C${pt(...c1)} ${pt(...c2)} ${pt(...p2)}`;
  }
  return `${d}Z`;
}

export function drawFish(id: string, spec: FishSpec): FishDrawing {
  const L = spec.L ?? 126;
  const H = spec.H ?? 21;
  const m = spec.m ?? 0.45;
  const p = spec.p ?? 0.2;
  const s = spec.s ?? 0.14;
  const q = spec.q ?? 1.1;
  const kb = spec.kb ?? 1;
  const kl = spec.kl ?? 1;
  const hump = spec.hump ?? 0;
  const ext = spec.ext ?? 0;
  const xt = XS - L;
  const X = (t: number) => xt + L * t;

  const f = (t: number) => {
    if (t <= m) return p + (1 - p) * Math.sin(((t / m) * Math.PI) / 2) ** 1.25;
    return s + (1 - s) * Math.cos((((t - m) / (1 - m)) * Math.PI) / 2) ** q;
  };
  const topY = (t: number) => CY - H * kb * f(t) - hump * Math.sin(Math.PI * Math.min(1, Math.max(0, (t - 0.2) / 0.6))) ** 2;
  const botY = (t: number) => CY + H * kl * f(t);

  // ---- Körper ----
  const N = 22;
  const top: [number, number][] = [];
  const bot: [number, number][] = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    top.push([X(t), topY(t)]);
    bot.push([X(t), botY(t)]);
  }
  const tipX = XS + ext;
  const poly: [number, number][] = [...top, [tipX, CY + (topY(1) + botY(1)) / 2 - CY - 0.3], ...bot.reverse()];
  const bodyPath = smoothClosed(poly);

  const col = spec.c;
  const out = mix(col.back, '#000000', 0.55);
  const finC = col.fin;
  const finEdge = mix(col.fin, '#000000', 0.4);
  const shapes: Shape[] = [];

  // ---- Flossen ----
  const finShape = (fin: Fin, upper: boolean) => {
    const sg = upper ? -1 : 1;
    const edge = upper ? topY : botY;
    const x0 = X(fin.a);
    const x1 = X(fin.b);
    const y0 = edge(fin.a) - sg * 3;
    const y1 = edge(fin.b) - sg * 3;
    const lean = fin.lean ?? 0.25;
    const ta = fin.a + (fin.b - fin.a) * lean;
    const xa = X(ta);
    const ya = edge(ta) + sg * fin.h;
    let d: string;
    if (fin.k === 'round') {
      const cx = (x0 + x1) / 2;
      const cyb = (edge((fin.a + fin.b) / 2) - sg * 3) + sg * fin.h * 2;
      d = `M${pt(x0, y0)}Q${pt(cx, cyb)} ${pt(x1, y1)}Z`;
    } else if (fin.k === 'spiny') {
      const tip: [number, number] = [x1, y1 + sg * fin.h * 0.25];
      d = `M${pt(x0, y0)}L${pt(xa, ya)}Q${pt(xa + (tip[0] - xa) * 0.4, ya + (tip[1] - ya) * 0.75)} ${pt(...tip)}L${pt(x1, y1)}Z`;
    } else {
      const tip: [number, number] = [x1, y1 + sg * fin.h * 0.2];
      d = `M${pt(x0, y0)}C${pt(x0, y0 + sg * fin.h * 0.6)} ${pt(xa - (xa - x0) * 0.2, ya)} ${pt(xa, ya)}Q${pt(xa + (tip[0] - xa) * 0.35, ya + (tip[1] - ya) * 0.7)} ${pt(...tip)}L${pt(x1, y1)}Z`;
    }
    shapes.push({ kind: 'path', d, fill: finC, stroke: finEdge, sw: 0.8, op: 0.95 });
    // Strahlen
    const rays = fin.k === 'round' ? 5 : Math.max(3, Math.round(Math.abs(x1 - x0) / 5));
    let rd = '';
    for (let i = 1; i < rays; i++) {
      const u = i / rays;
      const bx = x0 + (x1 - x0) * u;
      const by = edge(fin.a + (fin.b - fin.a) * u) - sg * 3;
      const apex = fin.k === 'round' ? fin.h * 2 * 4 * u * (1 - u) * 0.5 : fin.h * (u < lean ? 0.5 + (u / lean) * 0.5 : 1 - ((u - lean) / (1 - lean)) * 0.7);
      rd += `M${pt(bx, by)}L${pt(bx + (u < lean ? (xa - bx) * 0.15 : 0), by + sg * apex * 0.92)}`;
    }
    shapes.push({ kind: 'path', d: rd, stroke: finEdge, sw: 0.5, op: 0.45 });
  };

  // Schwanz
  {
    const tl = spec.tail?.tl ?? 24;
    const ts = spec.tail?.ts ?? 19;
    const k = spec.tail?.k ?? 'fork';
    const d0 = spec.tail?.d ?? 0.4;
    const hpT = CY - H * kb * p;
    const hpB = CY + H * kl * p;
    let d: string;
    if (k === 'hetero') {
      const tx = xt - tl * 1.25;
      d = `M${pt(xt + 2, hpT)}C${pt(xt - tl * 0.3, hpT - 1)} ${pt(tx + 6, CY - ts * 1.1)} ${pt(tx, CY - ts * 1.15)}Q${pt(xt - tl * 0.55, CY - ts * 0.2)} ${pt(xt - tl * 0.5, CY + ts * 0.2)}Q${pt(xt - tl * 0.7, CY + ts * 0.6)} ${pt(xt - tl * 0.8, CY + ts * 0.55)}C${pt(xt - tl * 0.35, CY + ts * 0.4)} ${pt(xt - 4, hpB + 2)} ${pt(xt + 2, hpB)}Z`;
    } else if (k === 'round') {
      d = `M${pt(xt + 2, hpT)}C${pt(xt - tl * 0.5, hpT - 1)} ${pt(xt - tl, CY - ts * 0.75)} ${pt(xt - tl, CY)}C${pt(xt - tl, CY + ts * 0.75)} ${pt(xt - tl * 0.5, hpB + 1)} ${pt(xt + 2, hpB)}Z`;
    } else {
      const nx = xt - tl * (1 - d0);
      d = `M${pt(xt + 2, hpT)}C${pt(xt - tl * 0.35, hpT - 1)} ${pt(xt - tl * 0.8, CY - ts * 0.95)} ${pt(xt - tl, CY - ts)}Q${pt(nx - 1, CY - ts * 0.35)} ${pt(nx, CY)}Q${pt(nx - 1, CY + ts * 0.35)} ${pt(xt - tl, CY + ts)}C${pt(xt - tl * 0.8, CY + ts * 0.95)} ${pt(xt - tl * 0.35, hpB + 1)} ${pt(xt + 2, hpB)}Z`;
    }
    shapes.push({ kind: 'path', d, fill: finC, stroke: finEdge, sw: 0.8, op: 0.95 });
    let rd = '';
    const rn = 7;
    for (let i = 0; i <= rn; i++) {
      const u = i / rn;
      const sy = CY + (hpT - CY) * (1 - u) + (hpB - CY) * u;
      const ex = k === 'round' ? xt - tl * 0.93 : xt - tl * (0.9 - Math.abs(u - 0.5) * 2 * 0.0);
      rd += `M${pt(xt, sy)}L${pt(k === 'round' ? ex : xt - tl * (0.55 + 0.4 * Math.abs(u - 0.5) * 2 * (1 - d0 * 0.5)), CY + (u - 0.5) * 2 * ts * 0.85)}`;
    }
    shapes.push({ kind: 'path', d: rd, stroke: finEdge, sw: 0.5, op: 0.4 });
  }

  for (const fin of spec.dorsal ?? []) finShape(fin, true);
  for (const fin of spec.anal ?? []) finShape(fin, false);
  if (spec.adipose) {
    const x0 = X(0.2);
    const x1 = X(0.29);
    const y = topY(0.24) + 2;
    shapes.push({ kind: 'path', d: `M${pt(x0, y)}Q${pt((x0 + x1) / 2, y - 8)} ${pt(x1, y)}Z`, fill: finC, stroke: finEdge, sw: 0.7 });
  }
  if (spec.pelvic) {
    const t = spec.pelvic.t ?? 0.56;
    const bx = X(t);
    const by = botY(t) - 2;
    const { len, h } = spec.pelvic;
    shapes.push({
      kind: 'path',
      d: `M${pt(bx + 4, by)}Q${pt(bx + 2, by + h * 0.8)} ${pt(bx - len, by + h)}Q${pt(bx - len * 0.5, by + 1)} ${pt(bx - 3, by)}Z`,
      fill: finC,
      stroke: finEdge,
      sw: 0.7,
    });
  }

  // ---- Körper ----
  shapes.push({ kind: 'path', d: bodyPath, stroke: out, sw: 1.1 });

  // ---- Zeichnung ----
  const r = rng(id);
  const yAt = (t: number, yf: number) => topY(t) + (botY(t) - topY(t)) * yf;
  for (const pa of spec.pat ?? []) {
    if (pa.k === 'bars') {
      const t0 = pa.t0 ?? 0.22;
      const t1 = pa.t1 ?? 0.78;
      for (let i = 0; i < pa.n; i++) {
        const t = t0 + ((t1 - t0) * (i + 0.5)) / pa.n;
        const w = (pa.w ?? 4) * (0.75 + r() * 0.5);
        const x = X(t);
        const yt = topY(t) - 2;
        const yb = topY(t) + (botY(t) - topY(t)) * (pa.reach ?? 0.55) * (0.88 + r() * 0.2);
        shapes.push({ kind: 'path', d: `M${pt(x - w / 2, yt)}L${pt(x + w / 2, yt)}L${pt(x + w * 0.3, yb)}L${pt(x - w * 0.3, yb)}Z`, fill: pa.color, op: pa.a ?? 0.55, clip: true });
      }
    } else if (pa.k === 'spots') {
      for (let i = 0; i < pa.n; i++) {
        const t = (pa.t0 ?? 0.14) + r() * ((pa.t1 ?? 0.84) - (pa.t0 ?? 0.14));
        const yf = (pa.y0 ?? 0.1) + r() * ((pa.y1 ?? 0.62) - (pa.y0 ?? 0.1));
        const rr = pa.r * (0.7 + r() * 0.6);
        if (pa.halo) shapes.push({ kind: 'ellipse', cx: X(t), cy: yAt(t, yf), rx: rr * (pa.stretch ?? 1) + 1.1, ry: rr + 1.1, fill: pa.halo, op: 0.75, clip: true });
        shapes.push({ kind: 'ellipse', cx: X(t), cy: yAt(t, yf), rx: rr * (pa.stretch ?? 1), ry: rr, fill: pa.color, op: pa.a ?? 0.8, clip: true });
      }
    } else if (pa.k === 'band') {
      const y = CY + pa.dyf * H;
      shapes.push({ kind: 'path', d: `M${pt(X(pa.t0 ?? 0.04), y - pa.th / 2)}L${pt(X(pa.t1 ?? 0.9), y - pa.th / 2)}L${pt(X(pa.t1 ?? 0.9), y + pa.th / 2)}L${pt(X(pa.t0 ?? 0.04), y + pa.th / 2)}Z`, fill: pa.color, op: pa.a ?? 0.6, clip: true });
    } else if (pa.k === 'dot') {
      shapes.push({ kind: 'ellipse', cx: X(pa.t), cy: CY + pa.dyf * H, rx: pa.r, ry: pa.r, fill: pa.color, op: pa.a ?? 0.85, clip: true });
    } else if (pa.k === 'ovals') {
      for (const row of pa.rows) {
        for (let i = 0; i < pa.per; i++) {
          const t = (pa.t0 ?? 0.14) + (((pa.t1 ?? 0.8) - (pa.t0 ?? 0.14)) * (i + 0.5 + (r() - 0.5) * 0.5)) / pa.per;
          shapes.push({ kind: 'ellipse', cx: X(t), cy: CY + row * H + (r() - 0.5) * 1.5, rx: pa.rx * (0.8 + r() * 0.4), ry: pa.ry * (0.8 + r() * 0.4), fill: pa.color, op: pa.a ?? 0.75, clip: true });
        }
      }
    } else {
      shapes.push({
        kind: 'path',
        d: `M${pt(X(0.8), CY - H * 0.18)}Q${pt(X(0.45), CY - H * 0.3)} ${pt(X(0.06), CY - H * 0.04)}`,
        stroke: pa.color,
        sw: 0.9,
        op: pa.a ?? 0.5,
        clip: true,
      });
    }
  }

  // Kiemendeckel
  shapes.push({ kind: 'path', d: `M${pt(X(0.83), topY(0.83) + 1)}Q${pt(X(0.73), CY)} ${pt(X(0.81), botY(0.81) - 1)}`, stroke: out, sw: 1, op: 0.45 });

  // Brustflosse
  if (spec.pectoral) {
    const { len, h } = spec.pectoral;
    const bx = X(0.77);
    const by = CY + H * kl * 0.28;
    shapes.push({
      kind: 'path',
      d: `M${pt(bx, by - h * 0.45)}Q${pt(bx - len * 0.5, by - h * 0.7)} ${pt(bx - len, by + h * 0.25)}Q${pt(bx - len * 0.4, by + h * 0.55)} ${pt(bx, by + h * 0.45)}Z`,
      fill: finC,
      stroke: finEdge,
      sw: 0.7,
      op: 0.92,
    });
  }

  // Maul und Barteln
  const mo = spec.mouth ?? { len: 8 };
  const my = CY + (mo.y ?? 2);
  const mx = tipX - 0.5;
  shapes.push({ kind: 'path', d: `M${pt(mx, my)}Q${pt(mx - mo.len * 0.5, my + (mo.drop ?? 1) + 1)} ${pt(mx - mo.len, my + (mo.drop ?? 1))}`, stroke: out, sw: 1.1, op: 0.75 });
  if (spec.barbels) {
    const { n, len } = spec.barbels;
    const shown = Math.min(n, 4);
    for (let i = 0; i < shown; i++) {
      const long = n >= 6 && i === 0;
      const ang = long ? -0.35 : 0.5 + i * 0.35;
      const l = long ? len * 3 : len * (1 - i * 0.12);
      const sx = mx - mo.len * 0.4;
      const ex = sx - Math.cos(ang) * l;
      const ey = my + Math.sin(ang) * l;
      shapes.push({ kind: 'path', d: `M${pt(sx, my)}Q${pt(sx - l * 0.3, my + (long ? -2 : 3))} ${pt(ex, ey)}`, stroke: mix(col.flank, '#000000', 0.35), sw: 1.4, op: 0.9 });
    }
  }

  // Auge
  const er = spec.eye ?? 3.4;
  const ex = X(0.89);
  const ey = CY - H * kb * f(0.89) * 0.32 + (spec.eyeY ?? 0) * H;
  shapes.push({ kind: 'ellipse', cx: ex, cy: ey, rx: er + 0.9, ry: er + 0.9, fill: '#0b1418', op: 0.55 });
  shapes.push({ kind: 'ellipse', cx: ex, cy: ey, rx: er, ry: er, fill: spec.eyeIris ?? '#e8dcb0' });
  shapes.push({ kind: 'ellipse', cx: ex + 0.2, cy: ey, rx: er * 0.55, ry: er * 0.55, fill: '#0b1418' });
  shapes.push({ kind: 'ellipse', cx: ex - er * 0.25, cy: ey - er * 0.3, rx: er * 0.2, ry: er * 0.2, fill: '#ffffff', op: 0.9 });

  return {
    viewBox: `0 0 ${FISH_VIEWBOX.w} ${FISH_VIEWBOX.h}`,
    bodyPath,
    stops: [
      { at: 0, color: col.back },
      { at: 0.3, color: mix(col.back, col.flank, 0.55) },
      { at: 0.5, color: col.flank },
      { at: 0.78, color: mix(col.flank, col.belly, 0.6) },
      { at: 1, color: col.belly },
    ],
    scales: !!spec.scales,
    shapes,
  };
}
