// Angelkalender: Beißprognose je Tag aus der Vorhersage (nur die Tage, die sie abdeckt). Rein, ohne DOM.
import { daySummaries, type Forecast } from './forecast';
import { dayOutlook, type Outlook } from './fishingOutlook';
import { localDate } from './trip';
import { DEFAULT_TZ } from './time';

export interface CalendarDay {
  outlook: Outlook;
  sunrise?: number | undefined;
  sunset?: number | undefined;
}

/** Tag (`JJJJ-MM-TT` in `tz`) → Einschätzung und Sonnenzeiten; Tage ohne genug Wetterdaten fehlen. */
export function outlookByDate(f: Forecast, tz: string = DEFAULT_TZ): Map<string, CalendarDay> {
  const out = new Map<string, CalendarDay>();
  for (const s of daySummaries(f)) {
    const outlook = dayOutlook(s);
    if (outlook.level === 'unknown') continue;
    out.set(localDate(s.t, tz), { outlook, sunrise: s.day.sunrise, sunset: s.day.sunset });
  }
  return out;
}
