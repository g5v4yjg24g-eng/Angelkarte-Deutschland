// Sterne-Auswahl 1–5 als Knopfgruppe: erneut antippen nimmt die Bewertung zurück (domain/feedback.ts toggleStars).
import { de } from '../../i18n/de';
import { toggleStars, type Stars } from '../../domain/feedback';
import styles from './Feedback.module.css';

const VALUES: readonly Stars[] = [1, 2, 3, 4, 5];

export function StarRating({
  label,
  value,
  onChange,
  small = false,
}: {
  label: string;
  value: Stars | undefined;
  onChange: (v: Stars | undefined) => void;
  small?: boolean;
}) {
  return (
    <div className={[styles.stars, small ? styles.starsSmall : ''].join(' ')} role="group" aria-label={label}>
      {VALUES.map((n) => (
        <button
          key={n}
          type="button"
          className={value !== undefined && n <= value ? styles.starOn : styles.starOff}
          aria-pressed={value === n}
          aria-label={de.feedback.stars(n)}
          onClick={() => onChange(toggleStars(value, n))}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path
              d="M12 3.2l2.7 5.6 6.1.8-4.5 4.2 1.1 6-5.4-2.9-5.4 2.9 1.1-6-4.5-4.2 6.1-.8z"
              strokeWidth="1.8"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      ))}
    </div>
  );
}
