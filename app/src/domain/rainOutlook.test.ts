import { describe, expect, it } from 'vitest';
import type { Forecast } from './forecast';
import { barHeightPct, rainOutlook } from './rainOutlook';

const H = 3_600_000;
const T0 = Date.UTC(2026, 5, 1, 0, 0);
const fc = (mm: (number | undefined)[]): Forecast => ({
  fetchedAt: 0,
  lat: 0,
  lng: 0,
  days: [],
  hours: mm.map((v, i) => ({ t: T0 + i * H, ...(v === undefined ? {} : { precipMm: v }) })),
});

describe('Niederschlagsverlauf (RAIN-1)', () => {
  it('trocken: keine nasse Stunde', () => {
    const r = rainOutlook(fc(Array(30).fill(0)), T0 + 10 * 60_000);
    expect(r?.summary).toEqual({ kind: 'dry' });
    expect(r?.hours).toHaveLength(24);
    expect(r?.sumMm).toBe(0);
  });
  it('Regen von bis, danach trocken, Summe gerundet', () => {
    const v = Array(30).fill(0);
    v[4] = 1.25;
    v[5] = 2.1;
    v[6] = 0.3;
    const r = rainOutlook(fc(v), T0);
    expect(r?.summary).toEqual({
      kind: 'range',
      fromT: T0 + 4 * H,
      toT: T0 + 7 * H,
      endsBeforeEnd: true,
      gaps: false,
    });
    expect(r?.sumMm).toBe(3.7);
  });
  it('erkennt Pausen zwischen den Schauern', () => {
    const v = Array(30).fill(0);
    v[2] = 1;
    v[8] = 1;
    const r = rainOutlook(fc(v), T0);
    expect(r?.summary).toMatchObject({ kind: 'range', gaps: true });
  });
  it('beginnt bei der laufenden Stunde und ignoriert fehlende Werte', () => {
    const r = rainOutlook(fc([5, 5, 0, 0, 0, undefined, 0]), T0 + 2 * H + 5);
    expect(r?.hours[0]?.t).toBe(T0 + 2 * H);
    expect(r?.hours).toHaveLength(4);
  });
  it('zu wenig Werte: keine Aussage', () => {
    expect(rainOutlook(fc([0, 1]), T0)).toBeUndefined();
  });
  it('Balkenhöhe: Mindestskala 2 mm', () => {
    expect(barHeightPct(0, 1)).toBe(4);
    expect(barHeightPct(1, 1)).toBe(50);
    expect(barHeightPct(6, 6)).toBe(100);
  });
});
