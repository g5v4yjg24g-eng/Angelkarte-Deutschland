// Farbanpassung für die Fotobearbeitung: reine Rechnung auf Bildpunkten (RGBA), damit Vorschau und Ergebnis
// auf jedem Gerät gleich aussehen – `CanvasRenderingContext2D.filter` fehlt in Safari.

export const FILTER_IDS = ['none', 'clear', 'warm', 'cool', 'bw'] as const;
export type FilterId = (typeof FILTER_IDS)[number];

export interface Adjust {
  /** −100 … 100, 0 = unverändert */
  brightness: number;
  contrast: number;
  saturation: number;
  /** positiv wärmer (mehr Rot, weniger Blau), negativ kühler */
  warmth: number;
}

export const NO_ADJUST: Adjust = { brightness: 0, contrast: 0, saturation: 0, warmth: 0 };

/** Eigenschaften der Filter: Anpassung + ggf. Graustufen; „Stärke“ mischt Filter und Original */
const FILTERS: Record<FilterId, { adjust: Adjust; gray?: boolean }> = {
  none: { adjust: NO_ADJUST },
  clear: { adjust: { brightness: 2, contrast: 24, saturation: 20, warmth: 0 } },
  warm: { adjust: { brightness: 4, contrast: 6, saturation: 14, warmth: 38 } },
  cool: { adjust: { brightness: 0, contrast: 8, saturation: -6, warmth: -38 } },
  bw: { adjust: { brightness: 0, contrast: 16, saturation: -100, warmth: 0 }, gray: true },
};

export const isNoAdjust = (a: Adjust) =>
  a.brightness === 0 && a.contrast === 0 && a.saturation === 0 && a.warmth === 0;

const clamp255 = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);

function apply(r: number, g: number, b: number, a: Adjust, gray: boolean | undefined): [number, number, number] {
  const add = a.brightness * 0.8;
  const f = 1 + a.contrast / 200;
  const sat = 1 + a.saturation / 100;
  const warm = a.warmth * 0.35;
  r = (r + add - 128) * f + 128 + warm;
  g = (g + add - 128) * f + 128;
  b = (b + add - 128) * f + 128 - warm;
  const l = 0.299 * r + 0.587 * g + 0.114 * b;
  if (gray) return [clamp255(l), clamp255(l), clamp255(l)];
  return [clamp255(l + (r - l) * sat), clamp255(l + (g - l) * sat), clamp255(l + (b - l) * sat)];
}

/**
 * Wendet Regler und Filter auf die Bildpunkte an (verändert `data`). `filterStrength` 0–100: 0 = ohne Filter.
 * Ohne Änderungen passiert nichts.
 */
export function adjustPixels(
  data: Uint8ClampedArray,
  adjust: Adjust,
  filter: FilterId = 'none',
  filterStrength = 100,
): void {
  const flt = FILTERS[filter];
  const t = filter === 'none' ? 0 : Math.max(0, Math.min(100, filterStrength)) / 100;
  if (isNoAdjust(adjust) && t === 0) return;
  for (let i = 0; i < data.length; i += 4) {
    const r0 = data[i] ?? 0;
    const g0 = data[i + 1] ?? 0;
    const b0 = data[i + 2] ?? 0;
    // erst die eigenen Regler, dann der Filter (gemischt mit dem Zwischenergebnis)
    let [r, g, b] = isNoAdjust(adjust) ? [r0, g0, b0] : apply(r0, g0, b0, adjust, false);
    if (t > 0) {
      const [fr, fg, fb] = apply(r, g, b, flt.adjust, flt.gray);
      r += (fr - r) * t;
      g += (fg - g) * t;
      b += (fb - b) * t;
    }
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
  }
}
