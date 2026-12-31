import { describe, expect, it, vi } from 'vitest';

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false } }));

import { capacitorPhotoPicker } from './capacitorPhotoPicker';
import { NO_PHOTO_PICKER } from '../ports/photoPicker';

describe('capacitorPhotoPicker', () => {
  it('im Browser nicht verfügbar, das Dateifeld bleibt', async () => {
    const p = capacitorPhotoPicker();
    expect(p).toBe(NO_PHOTO_PICKER);
    expect(p.available).toBe(false);
    expect(await p.pick()).toEqual([]);
  });
});
