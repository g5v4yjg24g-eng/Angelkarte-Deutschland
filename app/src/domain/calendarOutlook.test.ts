import { describe, expect, it } from 'vitest';
import { outlookByDate } from './calendarOutlook';
import type { Forecast } from './forecast';

const HOUR = 3_600_000;
const day0 = Date.parse('2026-12-30T00:00:00+01:00');

function forecast(withPressure: boolean): Forecast {
  const hours = Array.from({ length: 24 }, (_, i) => ({
    t: day0 + i * HOUR,
    ...(withPressure ? { pressureHpa: 1020 + i * 0.2 } : {}),
    windMs: 3,
    cloudPct: 80,
    precipMm: 0,
  }));
  return {
    fetchedAt: day0,
    hours,
    days: [{ t: day0, sunrise: day0 + 8 * HOUR, sunset: day0 + 16 * HOUR }],
  } as unknown as Forecast;
}

describe('outlookByDate (CAL-4)', () => {
  it('ordnet die Einschätzung dem Berliner Kalendertag zu', () => {
    const m = outlookByDate(forecast(true));
    const d = m.get('2026-12-30');
    expect(d?.outlook.level).not.toBe('unknown');
    expect(d?.sunrise).toBe(day0 + 8 * HOUR);
  });
  it('lässt Tage ohne ausreichende Daten weg', () => {
    expect(outlookByDate(forecast(false)).size).toBe(0);
  });
});
