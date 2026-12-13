import { describe, expect, it } from 'vitest';
import profiles from '../../data/species/profiles.json';
import { SPECIES } from './species';
import { ProfilesFileSchema, filterSpecies, rangeLabel, seasonOf } from './speciesProfile';

describe('Fischarten-Profile', () => {
  const file = ProfilesFileSchema.parse(profiles);
  it('gehört nur zu bekannten Arten', () => {
    const ids = new Set(SPECIES.map((s) => s.id));
    for (const id of Object.keys(file.items)) expect(ids.has(id), id).toBe(true);
  });
  it('Größen und Zeiten', () => {
    expect(rangeLabel([50, 90], 'cm')).toBe('50–90 cm');
    expect(rangeLabel([0.5, 3], 'kg')).toBe('0,5–3 kg');
    expect(seasonOf(new Date(2026, 3, 1))).toBe('spring');
    expect(seasonOf(new Date(2026, 11, 13))).toBe('winter');
  });
  it('Suche ignoriert Groß-/Kleinschreibung und findet Zweitnamen', () => {
    expect(filterSpecies(SPECIES, 'hecht').map((s) => s.id)).toContain('pike');
    expect(filterSpecies(SPECIES, 'Barsch').map((s) => s.id)).toContain('perch');
    expect(filterSpecies(SPECIES, 'esox').map((s) => s.id)).toContain('pike');
  });
});

import photos from '../../data/species/photos.json';
import { SpeciesPhotosFileSchema } from './speciesProfile';
import { isFreeLicense, thumbUrl } from './waterPhotos';

describe('Fischarten-Fotos', () => {
  const file = SpeciesPhotosFileSchema.parse(photos);
  it('nur bekannte Arten, freie Lizenz, Vorschau auf upload.wikimedia.org', () => {
    const ids = new Set(SPECIES.map((s) => s.id));
    for (const [id, p] of Object.entries(file.items)) {
      expect(ids.has(id), id).toBe(true);
      expect(isFreeLicense(p.l), p.l).toBe(true);
      expect(thumbUrl(p, 500)).toMatch(/^https:\/\/upload\.wikimedia\.org\//);
    }
  });
});
