// Fischarten-Profil (Wunsch Nutzer 2026-12-13): Größe, Standplätze nach Jahreszeit und weitere Fakten je Art, dazu ein
// Foto der Art im Wasser aus Wikimedia Commons. Rein, ohne Netz. Die Angaben sind redaktionelle Faustregeln (Anglerwissen,
// nicht amtlich) und fehlen, wo es keine gibt – nie geraten.
import { z } from 'zod';
import { normalize } from './search';
import { WaterPhotoSchema } from './waterPhotos';
import type { Species } from './species';

export const SCENES = ['lake', 'river', 'sea'] as const;
export type Scene = (typeof SCENES)[number];
export const SEASONS = ['spring', 'summer', 'autumn', 'winter'] as const;
export type Season = (typeof SEASONS)[number];

const Range = z.tuple([z.number().positive(), z.number().positive()]).refine(([a, b]) => a <= b, 'von ≤ bis');
const Frac = z.number().min(0).max(1);

export const SeasonInfoSchema = z.object({
  text: z.string().min(1).max(220),
  spots: z.array(z.string().min(1).max(32)).max(4),
  /** Lage des Fisches im Querschnitt: 0 = Ufer links, 1 = Mitte/tief rechts */
  x: Frac,
  /** 0 = Oberfläche, 1 = Grund */
  y: Frac,
});
export type SeasonInfo = z.infer<typeof SeasonInfoSchema>;

export const ProfileSchema = z.object({
  scene: z.enum(SCENES),
  /** typische Länge in cm (von, bis) */
  typicalCm: Range,
  /** größte bekannte Länge in cm (grobe Obergrenze) */
  maxCm: z.number().positive().optional(),
  /** typisches Gewicht in kg (von, bis) */
  weightKg: Range.optional(),
  /** Standplätze allgemein, kurze Stichworte */
  habitat: z.array(z.string().min(1).max(32)).min(1).max(6),
  food: z.string().min(1).max(120).optional(),
  /** Laichzeit als Text, z. B. „Februar – April“ */
  spawn: z.string().min(1).max(60).optional(),
  baits: z.array(z.string().min(1).max(32)).max(5).optional(),
  seasons: z.object({ spring: SeasonInfoSchema, summer: SeasonInfoSchema, autumn: SeasonInfoSchema, winter: SeasonInfoSchema }).optional(),
});
export type SpeciesProfile = z.infer<typeof ProfileSchema>;

export const ProfilesFileSchema = z.object({
  format: z.literal('fangpunkt-species'),
  formatVersion: z.literal(1),
  /** vom Nutzer gegengeprüft? Solange false, zeigt die App „Faustregeln, ohne Gewähr“ */
  reviewed: z.boolean(),
  items: z.record(z.string(), ProfileSchema),
});
export type ProfilesFile = z.infer<typeof ProfilesFileSchema>;

export const SpeciesPhotosFileSchema = z.object({
  format: z.literal('fangpunkt-species-photos'),
  formatVersion: z.literal(1),
  generatedAt: z.string(),
  items: z.record(z.string(), WaterPhotoSchema),
});
export type SpeciesPhotosFile = z.infer<typeof SpeciesPhotosFileSchema>;

/** „50–90 cm“ bzw. „60 cm“ */
export function rangeLabel([a, b]: readonly [number, number], unit: string): string {
  const f = (n: number) => String(n).replace('.', ',');
  return a === b ? `${f(a)} ${unit}` : `${f(a)}–${f(b)} ${unit}`;
}

/** Jahreszeit eines Datums (meteorologisch: Frühling März–Mai usw.) */
export function seasonOf(date: Date): Season {
  const m = date.getMonth() + 1;
  if (m >= 3 && m <= 5) return 'spring';
  if (m >= 6 && m <= 8) return 'summer';
  if (m >= 9 && m <= 11) return 'autumn';
  return 'winter';
}

/** Suche nach deutschem Namen, wissenschaftlichem Namen und Zweitnamen (ohne Umlaut-/Groß-Unterschiede) */
export function matchesSpecies(sp: Pick<Species, 'de' | 'sci' | 'aliases'>, query: string): boolean {
  const q = normalize(query);
  if (!q) return true;
  return [sp.de, sp.sci ?? '', ...(sp.aliases ?? [])].some((s) => normalize(s).includes(q));
}

export function filterSpecies<T extends Pick<Species, 'de' | 'sci' | 'aliases'>>(list: readonly T[], query: string): T[] {
  return list.filter((s) => matchesSpecies(s, query));
}
