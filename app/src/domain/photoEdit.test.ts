import { describe, expect, it } from 'vitest';
import {
  centered,
  clampCenter,
  DEFAULT_EDIT,
  frameAspect,
  geometry,
  outputSize,
  panBy,
  parseEdit,
  setFine,
  setZoom,
  toggleFlip,
  turn,
  isUntouched,
} from './photoEdit';

const W = 1600;
const H = 1200;

describe('photoEdit', () => {
  it('Seitenverhältnis: Formate fest, „Original“ folgt dem gedrehten Bild', () => {
    expect(frameAspect({ crop: 'feed', quarter: 0 }, W, H)).toBeCloseTo(0.8);
    expect(frameAspect({ crop: 'square', quarter: 0 }, W, H)).toBe(1);
    expect(frameAspect({ crop: 'original', quarter: 0 }, W, H)).toBeCloseTo(4 / 3);
    expect(frameAspect({ crop: 'original', quarter: 1 }, W, H)).toBeCloseTo(3 / 4);
  });

  it('Ausgabegröße: längste Kante begrenzt, Verhältnis stimmt', () => {
    expect(outputSize(0.8, 1000)).toEqual({ w: 800, h: 1000 });
    expect(outputSize(16 / 9, 1600)).toEqual({ w: 1600, h: 900 });
  });

  it('Rahmen bleibt bedeckt: Mittelpunkt wird eingeschränkt', () => {
    const o = outputSize(0.8, 1000);
    const s = clampCenter({ ...DEFAULT_EDIT, cx: 0, cy: 0 }, W, H, o.w, o.h);
    const g = geometry(s, W, H, o.w, o.h);
    expect(s.cx).toBeGreaterThanOrEqual(0.5 - g.slackX / g.sw - 1e-9);
    expect(s.cx).toBeLessThanOrEqual(0.5);
    // Querformat in 4:5: seitlich viel Spielraum, senkrecht keiner
    expect(s.cy).toBeCloseTo(0.5);
    expect(s.cx).toBeLessThan(0.5);
  });

  it('Verschieben: Finger nach rechts bewegt den Ausschnitt nach links im Bild', () => {
    const o = outputSize(1, 1000);
    const a = panBy(DEFAULT_EDIT, 100, 0, W, H, o.w, o.h);
    expect(a.cx).toBeGreaterThan(0.5 - 1); // gültig
    expect(a.cx).toBeLessThan(0.5);
    const b = panBy(a, -400, 0, W, H, o.w, o.h);
    expect(b.cx).toBeGreaterThan(0.5);
  });

  it('Zoom: begrenzt, Mittelpunkt bleibt gültig; Zentrieren setzt die Mitte', () => {
    const o = outputSize(1, 1000);
    const z = setZoom({ ...DEFAULT_EDIT, zoom: 2, cx: 0.2 }, 99, W, H, o.w, o.h);
    expect(z.zoom).toBe(4);
    expect(centered(z)).toMatchObject({ cx: 0.5, cy: 0.5, zoom: 4 });
    expect(setZoom(DEFAULT_EDIT, 0.2, W, H, o.w, o.h).zoom).toBe(1);
  });

  it('Feindrehung vergrößert den nötigen Maßstab (keine leeren Ecken)', () => {
    const o = outputSize(1, 1000);
    const flat = geometry(DEFAULT_EDIT, W, H, o.w, o.h).scale;
    const tilted = geometry(setFine(DEFAULT_EDIT, 10, W, H, o.w, o.h), W, H, o.w, o.h).scale;
    expect(tilted).toBeGreaterThan(flat);
    expect(setFine(DEFAULT_EDIT, 99, W, H, o.w, o.h).fine).toBe(45);
  });

  it('Drehen und Spiegeln', () => {
    expect(turn(DEFAULT_EDIT, 1).quarter).toBe(1);
    expect(turn(DEFAULT_EDIT, -1).quarter).toBe(3);
    expect(toggleFlip({ ...DEFAULT_EDIT, cx: 0.3 })).toMatchObject({ flip: true, cx: 0.7 });
  });

  it('unberührt nur ohne jede Änderung', () => {
    expect(isUntouched({ ...DEFAULT_EDIT, crop: 'original' })).toBe(true);
    expect(isUntouched(DEFAULT_EDIT)).toBe(false);
    expect(isUntouched({ ...DEFAULT_EDIT, crop: 'original', fine: 1 })).toBe(false);
  });

  it('parseEdit: Unsinn wird auf gültige Werte gebracht', () => {
    expect(parseEdit(undefined)).toEqual(DEFAULT_EDIT);
    const p = parseEdit({ crop: 'x', zoom: 99, fine: -80, flip: 'ja', filter: 'bw', adjust: { brightness: 500 } });
    expect(p).toMatchObject({ crop: 'feed', zoom: 4, fine: -45, flip: false, filter: 'bw' });
    expect(p.adjust.brightness).toBe(100);
  });
});
