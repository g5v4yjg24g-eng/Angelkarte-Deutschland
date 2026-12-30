// Beißprognose als Ring (Wunsch Nutzer 2026-12-31, Entwurf H): Punkte der Tageseinschätzung (domain/fishingOutlook.ts)
// in der Mitte, Wort darunter – nie nur Farbe. Der Füllstand zeigt nur die Stufe (günstig voll, mittel halb,
// schwierig wenig), keine zusätzliche Messung. Ohne Einschätzung wird nichts gezeigt.
import { de } from '../../i18n/de';
import type { Outlook } from '../../domain/fishingOutlook';
import styles from './WeatherView.module.css';

const R = 50;
const CIRC = 2 * Math.PI * R;
const FILL = { good: 0.8, medium: 0.5, hard: 0.2 } as const;
const ARC = { good: '', medium: styles.ringArcMedium, hard: styles.ringArcHard } as const;

export function BiteRing({ outlook }: { outlook: Outlook }) {
  if (outlook.level === 'unknown') return null;
  const level = outlook.level;
  const word = de.outlook.levels[level];
  const score = de.outlook.score(outlook.score);
  return (
    <section className={`${styles.card} ${styles.ringCard}`} aria-label={de.forecast.bitePrediction}>
      <svg viewBox="0 0 120 120" className={styles.ringSvg} role="img" aria-label={`${word}, ${score}`}>
        <circle cx="60" cy="60" r={R} fill="none" strokeWidth="10" className={styles.ringTrack} />
        <circle
          cx="60"
          cy="60"
          r={R}
          fill="none"
          strokeWidth="10"
          strokeLinecap="round"
          className={`${styles.ringArc} ${ARC[level]}`}
          strokeDasharray={`${CIRC * FILL[level]} ${CIRC}`}
          transform="rotate(-90 60 60)"
        />
        <text x="60" y="60" textAnchor="middle" className={styles.ringValue}>
          {outlook.score > 0 ? `+${outlook.score}` : outlook.score < 0 ? `−${Math.abs(outlook.score)}` : '0'}
        </text>
        <text x="60" y="80" textAnchor="middle" className={styles.ringWord}>
          {word}
        </text>
      </svg>
      <p className={styles.ringLabel}>{de.forecast.bitePrediction}</p>
    </section>
  );
}
