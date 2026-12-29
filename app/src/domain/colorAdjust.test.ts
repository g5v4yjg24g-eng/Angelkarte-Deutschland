import { describe, expect, it } from 'vitest';
import { adjustPixels, NO_ADJUST } from './colorAdjust';

const px = (r: number, g: number, b: number) => new Uint8ClampedArray([r, g, b, 255]);

describe('colorAdjust', () => {
  it('ohne Änderung bleibt alles gleich', () => {
    const d = px(10, 120, 250);
    adjustPixels(d, NO_ADJUST, 'none');
    expect([...d]).toEqual([10, 120, 250, 255]);
    adjustPixels(d, NO_ADJUST, 'bw', 0);
    expect([...d]).toEqual([10, 120, 250, 255]);
  });

  it('Helligkeit hellt auf bzw. dunkelt ab, Alpha bleibt', () => {
    const up = px(100, 100, 100);
    adjustPixels(up, { ...NO_ADJUST, brightness: 50 }, 'none');
    expect(up[0]).toBeGreaterThan(100);
    expect(up[3]).toBe(255);
    const down = px(100, 100, 100);
    adjustPixels(down, { ...NO_ADJUST, brightness: -50 }, 'none');
    expect(down[0]).toBeLessThan(100);
  });

  it('Sättigung −100 macht grau, Wärme verschiebt Rot/Blau', () => {
    const g = px(200, 80, 40);
    adjustPixels(g, { ...NO_ADJUST, saturation: -100 }, 'none');
    expect(g[0]).toBe(g[1]);
    expect(g[1]).toBe(g[2]);
    const w = px(100, 100, 100);
    adjustPixels(w, { ...NO_ADJUST, warmth: 50 }, 'none');
    expect(w[0]).toBeGreaterThan(w[2] ?? 0);
  });

  it('Filter S/W: grau; Stärke mischt zum Original', () => {
    const full = px(200, 80, 40);
    adjustPixels(full, NO_ADJUST, 'bw', 100);
    expect(full[0]).toBe(full[2]);
    const half = px(200, 80, 40);
    adjustPixels(half, NO_ADJUST, 'bw', 50);
    expect(half[0]).toBeLessThan(200);
    expect(half[0]).toBeGreaterThan(full[0] ?? 0);
  });

  it('Werte bleiben im gültigen Bereich', () => {
    const d = px(250, 5, 250);
    adjustPixels(d, { brightness: 100, contrast: 100, saturation: 100, warmth: 100 }, 'clear', 100);
    for (const v of d) expect(v).toBeGreaterThanOrEqual(0);
  });
});
