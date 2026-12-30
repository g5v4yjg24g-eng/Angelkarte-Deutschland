// Niederschlagsverlauf der nächsten 24 Stunden (Wunsch Nutzer 2026-12-31, Entwurf H1): Balken je Stunde, Summe und
// ein Satz („Regen von 04 bis 09 Uhr, danach trocken“). Modellwerte, kein Radar.
import { useMemo } from 'react';
import { de } from '../../i18n/de';
import type { Forecast } from '../../domain/forecast';
import { barHeightPct, rainOutlook, type RainSummary } from '../../domain/rainOutlook';
import { DropIcon } from '../../design/icons';
import styles from './WeatherView.module.css';

const t = de.forecast;
const hh = (ms: number) =>
  new Date(ms).toLocaleTimeString('de-DE', { hour: '2-digit', timeZone: 'Europe/Berlin' }).slice(0, 2);
const mmText = (mm: number) => mm.toLocaleString('de-DE', { maximumFractionDigits: 1 });

function sentence(s: RainSummary): string {
  if (s.kind === 'dry') return t.rain.dry;
  const a = hh(s.fromT);
  const b = hh(s.toT);
  return (s.gaps ? t.rain.between(a, b) : t.rain.from(a, b)) + (s.endsBeforeEnd ? t.rain.thenDry : '');
}

export function RainCard({ f, nowMs }: { f: Forecast; nowMs: number }) {
  const r = useMemo(() => rainOutlook(f, nowMs), [f, nowMs]);
  if (!r) return null;
  const text = sentence(r.summary);
  return (
    <section className={styles.card} aria-labelledby="wx-rain">
      <h2 id="wx-rain" className={styles.cardTitle}>
        <DropIcon size={20} /> {t.rain.title}
        <span className={styles.rainSum}>{t.rain.sum(mmText(r.sumMm))}</span>
      </h2>
      <p className={styles.rainText}>{text}</p>
      <div className={styles.rainBars} role="img" aria-label={t.rain.chart(text)}>
        {r.hours.map((h) => (
          <span key={h.t} className={styles.rainCol} title={`${hh(h.t)} Uhr: ${mmText(h.mm)} mm`}>
            <i
              className={h.mm > 0.05 ? styles.rainBar : `${styles.rainBar} ${styles.rainDry}`}
              style={{ height: `${barHeightPct(h.mm, r.maxMm)}%` }}
            />
          </span>
        ))}
      </div>
      <div className={styles.rainAxis} aria-hidden="true">
        {t.rain.axis.map((a) => (
          <span key={a}>{a}</span>
        ))}
      </div>
    </section>
  );
}
