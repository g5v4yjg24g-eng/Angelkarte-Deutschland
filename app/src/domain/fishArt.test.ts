import { describe, expect, it } from 'vitest';
import { drawFish, FISH_VIEWBOX, mix } from './fishArt';
import { FISH_SPECS, fishSpecOf } from './fishArtSpecs';
import { DEX_SPECIES } from './fischdex';
import type { FishSpec } from './fishArt';

const spec = (id: string): FishSpec => {
  const s = fishSpecOf(id);
  if (!s) throw new Error(`Keine Merkmale für ${id}`);
  return s;
};

const nums = (d: string) => (d.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);

describe('Fischbilder', () => {
  it('jede Art im Fischdex hat Merkmale, und es gibt keine überzähligen', () => {
    const ids = DEX_SPECIES.map((s) => s.id);
    expect(ids.filter((id) => !fishSpecOf(id))).toEqual([]);
    expect(Object.keys(FISH_SPECS).filter((k) => !ids.includes(k))).toEqual([]);
  });

  it('alle Zeichnungen sind endlich und liegen im Bild', () => {
    for (const s of DEX_SPECIES) {
      const d = drawFish(s.id, spec(s.id));
      const all = [d.bodyPath, ...d.shapes.flatMap((x) => (x.kind === 'path' ? [x.d] : []))].flatMap(nums);
      expect(all.every(Number.isFinite), s.id).toBe(true);
      // Pfade bestehen nur aus absoluten Koordinatenpaaren: x gerade, y ungerade Stellen
      for (const p of [d.bodyPath, ...d.shapes.flatMap((x) => (x.kind === 'path' ? [x.d] : []))]) {
        const n = nums(p);
        for (let i = 0; i + 1 < n.length; i += 2) {
          expect(n[i], `${s.id} x`).toBeGreaterThanOrEqual(-6);
          expect(n[i], `${s.id} x`).toBeLessThanOrEqual(FISH_VIEWBOX.w + 6);
          expect(n[i + 1], `${s.id} y`).toBeGreaterThanOrEqual(-6);
          expect(n[i + 1], `${s.id} y`).toBeLessThanOrEqual(FISH_VIEWBOX.h + 6);
        }
      }
    }
  });

  it('ist deterministisch und die Arten sehen verschieden aus', () => {
    const a = drawFish('perch', spec('perch'));
    expect(drawFish('perch', spec('perch'))).toEqual(a);
    const sigs = new Set(DEX_SPECIES.map((s) => JSON.stringify(drawFish(s.id, spec(s.id)))));
    expect(sigs.size).toBe(DEX_SPECIES.length);
  });

  it('mischt Farben', () => {
    expect(mix('#000000', '#ffffff', 0.5)).toBe('#808080');
  });
});
