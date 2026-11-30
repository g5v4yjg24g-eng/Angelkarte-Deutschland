import { describe, expect, it } from 'vitest';
import {
  DEX_SPECIES,
  DEX_TOTAL,
  dexCards,
  dexEntries,
  dexUploadEntries,
  monthYear,
  parseRemoteDex,
} from './fischdex';

const NOW = Date.parse('2026-11-30T12:00:00Z');
const c = (id: string, speciesId: string | undefined, over: Record<string, unknown> = {}) => ({
  id,
  outcome: 'caught' as const,
  createdAt: '2026-05-14T10:00:00Z',
  at: '2026-05-14T10:00:00+02:00',
  speciesId,
  speciesCertainty: 'certain' as const,
  ...over,
});

describe('Fischdex (FDX)', () => {
  it('Album: alle Arten außer „Andere Art“', () => {
    expect(DEX_TOTAL).toBe(DEX_SPECIES.length);
    expect(DEX_SPECIES.some((s) => s.id === 'other')).toBe(false);
    expect(DEX_TOTAL).toBeGreaterThan(70);
  });

  it('zählt nur gelandete, sichere Fänge ab einem Tag im Fangbuch', () => {
    const list = dexEntries(
      [
        c('1', 'pike'),
        c('2', 'zander', { outcome: 'missed_bite' }),
        c('3', 'perch', { speciesCertainty: 'guess' }),
        c('4', 'carp', { deletedAt: '2026-06-01T00:00:00Z' }),
        c('5', 'tench', { createdAt: '2026-11-30T11:00:00Z' }),
        c('6', 'other'),
        c('7', 'nicht_da'),
        c('8', undefined),
        c('9', 'roach', { speciesCertainty: 'likely' }),
      ],
      NOW,
    );
    expect(list.map((e) => e.speciesId).sort()).toEqual(['pike', 'roach']);
  });

  it('je Art der erste Fang, Zahl und größter Fisch; Gewässer des ersten Fangs', () => {
    const [e] = dexEntries(
      [
        c('b', 'pike', { at: '2026-07-01T10:00:00+02:00', lengthCm: 82 }),
        c('a', 'pike', {
          at: '2026-05-14T10:00:00+02:00',
          lengthCm: 60,
          waterSnapshot: { name: 'De Wittsee' },
        }),
        c('c', 'pike', { at: '2026-08-01T10:00:00+02:00' }),
      ],
      NOW,
    );
    expect(e).toMatchObject({
      speciesId: 'pike',
      firstCatchId: 'a',
      firstAt: '2026-05-14T10:00:00+02:00',
      count: 3,
      biggestCm: 82,
      firstWater: 'De Wittsee',
    });
  });

  it('Karten: Gefangene zuerst (neueste oben), „neu“ nur bei Arten außerhalb des gemerkten Stands', () => {
    const entries = dexEntries(
      [c('1', 'pike', { at: '2026-05-14T10:00:00+02:00' }), c('2', 'perch', { at: '2026-07-01T10:00:00+02:00' })],
      NOW,
    );
    const all = dexCards(entries, new Set(['pike']), 'all');
    expect(all.slice(0, 2).map((x) => x.species.id)).toEqual(['perch', 'pike']);
    expect(all.slice(0, 2).map((x) => x.isNew)).toEqual([true, false]);
    expect(all).toHaveLength(DEX_TOTAL);
    expect(dexCards(entries, undefined, 'all').every((x) => !x.isNew)).toBe(true);
    expect(dexCards(entries, undefined, 'caught')).toHaveLength(2);
    expect(dexCards(entries, undefined, 'missing')).toHaveLength(DEX_TOTAL - 2);
  });

  it('Monat und Jahr, Upload nur mit Art und Jahr', () => {
    expect(monthYear('2026-05-14T10:00:00+02:00')).toBe('Mai 2026');
    const up = dexUploadEntries(dexEntries([c('1', 'pike'), c('2', 'perch', { at: '2025-06-01T10:00:00+02:00' })], NOW));
    expect(up).toEqual([
      { species: 'perch', year: 2025 },
      { species: 'pike', year: 2026 },
    ]);
  });

  it('Fremde Antwort prüfen: nicht freigegeben, leer, unbekannte Arten fallen weg', () => {
    expect(parseRemoteDex([])).toEqual({ visible: false });
    expect(parseRemoteDex([{ visible: false }])).toEqual({ visible: false });
    expect(parseRemoteDex([{ visible: true }])).toEqual({ visible: true, entries: [] });
    expect(
      parseRemoteDex([
        { visible: true, species: 'pike', first_year: 2025 },
        { visible: true, species: 'perch', first_year: 2026 },
        { visible: true, species: 'hacker', first_year: 2026 },
        { visible: true, species: 'other', first_year: 2026 },
      ]),
    ).toEqual({
      visible: true,
      entries: [
        { speciesId: 'perch', year: 2026 },
        { speciesId: 'pike', year: 2025 },
      ],
    });
  });
});
