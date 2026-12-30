// Niederschlagsverlauf der nächsten Stunden (Wunsch Nutzer 2026-12-31, Entwurf H1): Balken je Stunde, Summe und eine
// Zusammenfassung („Regen von 04 bis 09 Uhr“). Rein; Werte sind Modellwerte von Open-Meteo.
import type { Forecast } from './forecast';

export const RAIN_WINDOW_H = 24;
/** ab dieser Menge je Stunde gilt die Stunde als nass (mm) */
export const WET_MM = 0.1;
const HOUR_MS = 3_600_000;

export interface RainHour {
  t: number;
  mm: number;
}

export type RainSummary =
  { kind: 'dry' } | { kind: 'range'; fromT: number; toT: number; endsBeforeEnd: boolean; gaps: boolean };

export interface RainOutlook {
  hours: RainHour[];
  sumMm: number;
  /** höchster Stundenwert (mm) */
  maxMm: number;
  summary: RainSummary;
}

/** Stunden ab der laufenden Stunde, höchstens `count`; Stunden ohne Wert fehlen. Ohne Werte: undefined. */
export function rainOutlook(f: Forecast, nowMs: number, count = RAIN_WINDOW_H): RainOutlook | undefined {
  const start = Math.floor(nowMs / HOUR_MS) * HOUR_MS;
  const hours = f.hours
    .filter((h) => h.t >= start && h.t < start + count * HOUR_MS && h.precipMm !== undefined)
    .map((h) => ({ t: h.t, mm: Math.max(0, h.precipMm ?? 0) }));
  if (hours.length < 3) return undefined;
  const wet = hours.filter((h) => h.mm >= WET_MM);
  const sumMm = Math.round(hours.reduce((a, h) => a + h.mm, 0) * 10) / 10;
  const maxMm = Math.max(...hours.map((h) => h.mm));
  if (!wet.length) return { hours, sumMm, maxMm, summary: { kind: 'dry' } };
  const first = wet[0];
  const last = wet[wet.length - 1];
  if (!first || !last) return { hours, sumMm, maxMm, summary: { kind: 'dry' } };
  const between = hours.filter((h) => h.t >= first.t && h.t <= last.t);
  const gaps = between.some((h) => h.mm < WET_MM);
  const lastHour = hours[hours.length - 1];
  return {
    hours,
    sumMm,
    maxMm,
    summary: {
      kind: 'range',
      fromT: first.t,
      toT: last.t + HOUR_MS,
      endsBeforeEnd: lastHour ? last.t < lastHour.t : false,
      gaps,
    },
  };
}

/** Höhe eines Balkens in Prozent; die Skala reicht mindestens bis 2 mm, damit Nieseln klein bleibt */
export function barHeightPct(mm: number, maxMm: number): number {
  if (mm < WET_MM) return 4;
  const scale = Math.max(2, maxMm);
  return Math.max(8, Math.min(100, Math.round((mm / scale) * 100)));
}
