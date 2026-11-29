// Fischdex (Wunsch Nutzer 2026-11-29): Album aller Fischarten der App. Eine Art füllt sich mit dem ersten Fang.
// Gezählt wird wie bei den Erfolgen: nur gelandete Fische, mindestens einen Tag im Fangbuch, Art sicher oder
// wahrscheinlich. Rein (ohne React, DB oder Netz). Auf den Server kommen nur Art und Jahr des ersten Fangs.
import { z } from 'zod';
import { MIN_AGE_MS } from './achievements';
import type { Catch } from './schemas';
import { SPECIES, speciesById, type Species } from './species';

/** Alle Arten des Albums (ohne „Andere Art“) */
export const DEX_SPECIES: readonly Species[] = SPECIES.filter((s) => s.id !== 'other');
export const DEX_TOTAL = DEX_SPECIES.length;

export interface DexEntry {
  speciesId: string;
  /** erster Fang (ISO mit Ortszeit-Versatz, wie `Catch.at`) */
  firstAt: string;
  firstCatchId: string;
  /** Anzahl gelandeter Fänge dieser Art (nur sichere/wahrscheinliche) */
  count: number;
  /** größter gemessener oder geschätzter Fisch in cm */
  biggestCm?: number | undefined;
  /** Name des Gewässers des ersten Fangs (nur für die eigene Ansicht) */
  firstWater?: string | undefined;
}

type DexCatch = Pick<
  Catch,
  | 'id'
  | 'outcome'
  | 'deletedAt'
  | 'createdAt'
  | 'at'
  | 'speciesId'
  | 'speciesCertainty'
  | 'lengthCm'
  | 'waterSnapshot'
>;

const waterOf = (c: DexCatch) => c.waterSnapshot?.customName ?? c.waterSnapshot?.name;

/** Einträge aus dem Fangbuch; nur bekannte Arten, je Art der früheste Fang */
export function dexEntries(catches: readonly DexCatch[], nowMs: number): DexEntry[] {
  const known = new Set(DEX_SPECIES.map((s) => s.id));
  const by = new Map<string, DexEntry>();
  const sorted = catches
    .filter(
      (c) =>
        c.outcome === 'caught' &&
        !c.deletedAt &&
        nowMs - Date.parse(c.createdAt) >= MIN_AGE_MS &&
        !!c.speciesId &&
        known.has(c.speciesId) &&
        c.speciesCertainty !== 'guess',
    )
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  for (const c of sorted) {
    const id = c.speciesId as string;
    const e = by.get(id);
    if (!e) {
      by.set(id, {
        speciesId: id,
        firstAt: c.at,
        firstCatchId: c.id,
        count: 1,
        biggestCm: c.lengthCm,
        firstWater: waterOf(c),
      });
    } else {
      e.count += 1;
      if (c.lengthCm !== undefined && (e.biggestCm === undefined || c.lengthCm > e.biggestCm))
        e.biggestCm = c.lengthCm;
    }
  }
  return [...by.values()];
}

export type DexFilter = 'all' | 'caught' | 'missing';
export interface DexCard {
  species: Species;
  entry?: DexEntry | undefined;
  /** erst seit dem letzten Öffnen gefangen */
  isNew: boolean;
}

/** Karten fürs Album: Gefangene zuerst (neueste zuerst), dann die fehlenden nach Name */
export function dexCards(entries: readonly DexEntry[], seen: ReadonlySet<string> | undefined, filter: DexFilter): DexCard[] {
  const have = new Map(entries.map((e) => [e.speciesId, e]));
  const caught = DEX_SPECIES.filter((s) => have.has(s.id))
    .map((s): DexCard => ({ species: s, entry: have.get(s.id), isNew: !!seen && !seen.has(s.id) }))
    .sort((a, b) => Date.parse(b.entry?.firstAt ?? '') - Date.parse(a.entry?.firstAt ?? ''));
  const missing = DEX_SPECIES.filter((s) => !have.has(s.id))
    .map((s): DexCard => ({ species: s, isNew: false }))
    .sort((a, b) => a.species.de.localeCompare(b.species.de, 'de'));
  return filter === 'caught' ? caught : filter === 'missing' ? missing : [...caught, ...missing];
}

/** „Mai 2026“ aus dem Zeitpunkt eines Fangs (Ortszeit der Angabe) */
export function monthYear(iso: string): string {
  const y = iso.slice(0, 4);
  const m = Number(iso.slice(5, 7));
  const names = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
  return m >= 1 && m <= 12 ? `${names[m - 1]} ${y}` : y;
}

/** Was hochgeladen wird: Art und Jahr des ersten Fangs, sonst nichts (der Server prüft dasselbe) */
export function dexUploadEntries(entries: readonly DexEntry[]): { species: string; year: number }[] {
  return entries
    .map((e) => ({ species: e.speciesId, year: Number(e.firstAt.slice(0, 4)) }))
    .filter((e) => Number.isInteger(e.year) && e.year >= 2000)
    .sort((a, b) => a.species.localeCompare(b.species));
}

/** Merker je Konto: welche Arten (mit Jahr) schon oben sind */
export const dexUploadKey = (userId: string, entries: readonly { species: string; year: number }[]) =>
  `${userId}|${entries.map((e) => `${e.species}:${e.year}`).join(',')}`;

export interface RemoteDexEntry {
  speciesId: string;
  year: number;
}
export type RemoteDex = { visible: false } | { visible: true; entries: RemoteDexEntry[] };

const Row = z.object({
  visible: z.boolean(),
  species: z.string().nullable().optional(),
  first_year: z.number().nullable().optional(),
});

/** Antwort von user_dex(author): leer = Konto unbekannt (wie verborgen), visible=false = nicht freigegeben */
export function parseRemoteDex(rows: readonly unknown[] | null | undefined): RemoteDex {
  const parsed = (rows ?? []).map((r) => Row.safeParse(r));
  if (!parsed.length || parsed.some((p) => !p.success || !p.data.visible)) return { visible: false };
  const entries: RemoteDexEntry[] = [];
  for (const p of parsed) {
    if (!p.success) continue;
    const { species, first_year } = p.data;
    if (species && typeof first_year === 'number' && speciesById(species) && species !== 'other')
      entries.push({ speciesId: species, year: first_year });
  }
  return { visible: true, entries: entries.sort((a, b) => b.year - a.year || a.speciesId.localeCompare(b.speciesId)) };
}
